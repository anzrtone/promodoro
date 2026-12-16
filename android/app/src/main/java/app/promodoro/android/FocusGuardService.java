package app.promodoro.android;

import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Pauses chosen apps while a focus timer runs. It runs only between the app's start() and stop()
 * (and stops itself at `until`, so a countdown that ends while the app sleeps never leaves a block on).
 *
 * It asks Usage access which app came to the front, about every 0.7 s, and shows {@link FocusGuardActivity}
 * over a paused one. No Accessibility service: that needs "Allow restricted settings" on sideloaded apps
 * and can read the screen, which is far more than this needs.
 */
public class FocusGuardService extends Service {
    static final String CHANNEL = "focus_guard";
    static final int NOTIF_ID = 2;
    static final String PREFS = "focus_guard";
    private static final long POLL_MS = 700;
    /** Don't open the guard twice while the first one is still coming up. */
    private static final long RESHOW_MS = 1500;
    private static final int MAX_EVENTS = 200;

    /* The current block. Static so the guard screen can read it; the service is the only writer. */
    static volatile Set<String> apps = Collections.emptySet();
    static volatile boolean firm;
    static volatile String message = "";
    static volatile long until;
    static volatile int graceMin = 5;
    static volatile boolean running;
    /** "Open anyway": package → epoch ms until which it is let through. Cleared when a block ends. */
    static final Map<String, Long> allowedUntil = new ConcurrentHashMap<>();

    private Handler handler;
    private String front;
    private long frontAt;
    private long queriedTo;
    private long shownAt;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            try {
                poll();
            } catch (RuntimeException ignored) {
                // A bad Usage access answer on one phone shouldn't take the service down.
            }
            if (running) handler.postDelayed(this, POLL_MS);
        }
    };

    static Intent startIntent(Context ctx, String[] pkgs, boolean firm, String message, long until, int graceMin) {
        return new Intent(ctx, FocusGuardService.class)
                .putExtra("apps", pkgs)
                .putExtra("firm", firm)
                .putExtra("message", message)
                .putExtra("until", until)
                .putExtra("grace", graceMin);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        handler = new Handler(Looper.getMainLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String[] pkgs = intent.getStringArrayExtra("apps");
        Set<String> next = new HashSet<>(pkgs == null ? Collections.emptyList() : Arrays.asList(pkgs));
        next.remove(getPackageName());
        apps = Collections.unmodifiableSet(next);
        firm = intent.getBooleanExtra("firm", false);
        message = intent.getStringExtra("message") == null ? "" : intent.getStringExtra("message");
        until = intent.getLongExtra("until", 0);
        graceMin = Math.max(1, intent.getIntExtra("grace", 5));
        if (firm) allowedUntil.clear();

        try {
            ServiceCompat.startForeground(this, NOTIF_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } catch (RuntimeException e) {
            // Android refused a foreground service (started from the background on 12+): nothing to guard with.
            stopSelf();
            return START_NOT_STICKY;
        }
        if (apps.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!running) {
            running = true;
            queriedTo = 0;
            handler.post(tick);
        }
        // Redelivered if Android kills the service, so it comes back with the same block (or notices `until` passed).
        return START_REDELIVER_INTENT;
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(tick);
        allowedUntil.clear();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** ACTIVITY_RESUMED from Android 10; before that the same value went by MOVE_TO_FOREGROUND. */
    @SuppressWarnings("deprecation")
    private static final int RESUMED = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? UsageEvents.Event.ACTIVITY_RESUMED
            : UsageEvents.Event.MOVE_TO_FOREGROUND;
    /** Allowance for clock skew between usage stamps and the wall clock. */
    private static final long CLOCK_SLACK_MS = 5_000;

    private void poll() {
        long now = System.currentTimeMillis();
        if (until > 0 && now >= until) {
            stopSelf();
            return;
        }
        PowerManager pm = getSystemService(PowerManager.class);
        KeyguardManager km = getSystemService(KeyguardManager.class);
        if (pm != null && !pm.isInteractive()) return;
        if (km != null && km.isKeyguardLocked()) return;

        UsageStatsManager usm = getSystemService(UsageStatsManager.class);
        if (usm == null) return;
        // First look: the last minute, so an app that was already open when focus began is noticed too.
        long from = queriedTo == 0 ? now - 60_000 : queriedTo - 2_000;
        // Ask a little past now: on some phones a usage bucket dated in the future makes a query that
        // ends exactly at now come back empty. Then keep only events stamped at or before now + slack.
        UsageEvents events = usm.queryEvents(from, now + CLOCK_SLACK_MS);
        queriedTo = now;
        UsageEvents.Event e = new UsageEvents.Event();
        while (events.hasNextEvent()) {
            events.getNextEvent(e);
            if (e.getEventType() != RESUMED) continue;
            long ts = e.getTimeStamp();
            if (ts > now + CLOCK_SLACK_MS || ts < frontAt) continue;
            front = e.getPackageName();
            frontAt = ts;
        }

        String pkg = front;
        if (pkg == null || !apps.contains(pkg)) return;
        Long ok = allowedUntil.get(pkg);
        if (ok != null && ok > now) return;
        if (now - shownAt < RESHOW_MS) return;
        shownAt = now;
        try {
            startActivity(FocusGuardActivity.intent(this, pkg));
        } catch (RuntimeException ignored) {
            // No "Display over other apps": Android won't let a background service open a screen. Settings says so.
        }
    }

    private android.app.Notification notification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Pausing apps during focus", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("Shown while Promodoro is pausing the apps you chose. Android needs it to keep watching.");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 10, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        int n = apps.size();
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_pomo)
                .setColor(0xFFEE6B6E)
                .setContentTitle(n == 1 ? "Pausing 1 app while you focus" : "Pausing " + n + " apps while you focus")
                .setContentText(firm ? "Firm mode: they open again when focus ends." : "Pomo asks before they open.")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(pi)
                .build();
    }

    /** What happened at the guard, kept until the app takes it into its event log. */
    static synchronized void record(Context ctx, String pkg, String label, String choice) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, MODE_PRIVATE);
        try {
            JSONArray list = new JSONArray(prefs.getString("events", "[]"));
            JSONObject o = new JSONObject();
            o.put("ts", System.currentTimeMillis());
            o.put("app", pkg);
            o.put("label", label);
            o.put("choice", choice);
            list.put(o);
            while (list.length() > MAX_EVENTS) list.remove(0);
            prefs.edit().putString("events", list.toString()).apply();
        } catch (org.json.JSONException ignored) {
            prefs.edit().remove("events").apply();
        }
        FocusGuardPlugin.notifyDetour();
    }

    static synchronized JSONArray takeEvents(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, MODE_PRIVATE);
        JSONArray list;
        try {
            list = new JSONArray(prefs.getString("events", "[]"));
        } catch (org.json.JSONException e) {
            list = new JSONArray();
        }
        prefs.edit().remove("events").apply();
        return list;
    }
}
