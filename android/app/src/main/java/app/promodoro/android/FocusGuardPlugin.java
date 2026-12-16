package app.promodoro.android;

import android.app.AppOpsManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * JS side: src/platform/focusGuard.ts. Lists launcher apps to choose from, reports and opens the two
 * permissions the guard needs (Usage access, Display over other apps), starts and stops
 * {@link FocusGuardService}, and hands over what happened at the guard screen.
 */
@CapacitorPlugin(name = "FocusGuard")
public class FocusGuardPlugin extends Plugin {
    private static FocusGuardPlugin live;

    @Override
    public void load() {
        live = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (live == this) live = null;
        super.handleOnDestroy();
    }

    /** Tell JS there is something to take (if it's running); otherwise it takes it on its next resume. */
    static void notifyDetour() {
        FocusGuardPlugin p = live;
        if (p != null) p.notifyListeners("detour", new JSObject());
    }

    static boolean hasUsageAccess(Context ctx) {
        AppOpsManager ops = ctx.getSystemService(AppOpsManager.class);
        if (ops == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            mode = ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.getPackageName());
        } else {
            mode = legacyCheckOp(ops, ctx);
        }
        if (mode == AppOpsManager.MODE_DEFAULT) {
            return ctx.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED;
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    @SuppressWarnings("deprecation")
    private static int legacyCheckOp(AppOpsManager ops, Context ctx) {
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.getPackageName());
    }

    @PluginMethod
    public void permissions(PluginCall call) {
        JSObject r = new JSObject();
        r.put("usage", hasUsageAccess(getContext()));
        r.put("overlay", Settings.canDrawOverlays(getContext()));
        call.resolve(r);
    }

    /** which: "usage", "overlay" or "appinfo" (where "Allow restricted settings" lives, if Android asks). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String which = call.getString("which", "usage");
        Context ctx = getContext();
        Uri pkg = Uri.parse("package:" + ctx.getPackageName());
        Intent i;
        if ("overlay".equals(which)) i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg);
        else if ("appinfo".equals(which)) i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg);
        else i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, pkg);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(i);
        } catch (ActivityNotFoundException e) {
            // Some phones only open the full list, without the app pre-selected.
            try {
                ctx.startActivity(new Intent(i.getAction()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException e2) {
                call.reject("This phone has no such settings page");
                return;
            }
        }
        call.resolve();
    }

    /** Apps on the home screen / app drawer, without Promodoro. Icons as small PNG data URLs. */
    @PluginMethod
    public void listApps(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> found = pm.queryIntentActivities(launcher, 0);
        Set<String> seen = new HashSet<>();
        seen.add(ctx.getPackageName());
        List<JSObject> out = new ArrayList<>();
        int px = Math.round(40 * ctx.getResources().getDisplayMetrics().density);
        for (ResolveInfo ri : found) {
            String id = ri.activityInfo.packageName;
            if (!seen.add(id)) continue;
            JSObject o = new JSObject();
            o.put("id", id);
            o.put("label", ri.loadLabel(pm).toString());
            String icon = iconData(ri.loadIcon(pm), px);
            if (icon != null) o.put("icon", icon);
            out.add(o);
        }
        out.sort((a, b) -> a.getString("label", "").compareToIgnoreCase(b.getString("label", "")));
        JSObject r = new JSObject();
        r.put("apps", new JSArray(out));
        call.resolve(r);
    }

    private static String iconData(Drawable d, int px) {
        try {
            Bitmap bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(bmp);
            d.setBounds(0, 0, px, px);
            d.draw(c);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 100, bytes);
            bmp.recycle();
            return "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** apps: package names; firm; message: shown under the title; until: epoch ms to stop on its own (0 = when told); grace: minutes for "Open anyway". */
    @PluginMethod
    public void start(PluginCall call) {
        JSObject d = call.getData();
        JSONArray arr = d.optJSONArray("apps");
        List<String> pkgs = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String p = arr.optString(i, null);
                if (p != null && !p.isEmpty()) pkgs.add(p);
            }
        }
        if (pkgs.isEmpty()) {
            stopService();
            call.resolve();
            return;
        }
        Intent i = FocusGuardService.startIntent(getContext(), pkgs.toArray(new String[0]), d.optBoolean("firm", false),
                d.optString("message", ""), d.optLong("until", 0), d.optInt("grace", 5));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Android didn't let the app pausing start", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopService();
        call.resolve();
    }

    private void stopService() {
        getContext().stopService(new Intent(getContext(), FocusGuardService.class));
    }

    @PluginMethod
    public void takeEvents(PluginCall call) {
        JSONArray list = FocusGuardService.takeEvents(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            try {
                out.put(JSObject.fromJSONObject(o));
            } catch (JSONException ignored) {
                /* skip a broken record */
            }
        }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }
}
