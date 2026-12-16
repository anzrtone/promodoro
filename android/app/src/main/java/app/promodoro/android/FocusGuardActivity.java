package app.promodoro.android;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

/**
 * Pomo's pause screen over an app the person chose to pause during focus. Gentle by default:
 * "Back to focus" or "Open anyway" for a few minutes. In firm mode only the first. Each visit is
 * recorded once (back / anyway / left) for the app's event log, with no judging attached.
 */
public class FocusGuardActivity extends AppCompatActivity {
    private String pkg;
    private String label;
    private boolean recorded;

    static Intent intent(Context ctx, String pkg) {
        return new Intent(ctx, FocusGuardActivity.class)
                .putExtra("pkg", pkg)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
    }

    static String labelFor(Context ctx, String pkg) {
        PackageManager pm = ctx.getPackageManager();
        try {
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            return pm.getApplicationLabel(ai).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_focus_guard);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                backToFocus();
            }
        });
        bind(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bind(intent);
    }

    private void bind(Intent intent) {
        String next = intent.getStringExtra("pkg");
        if (next == null) {
            finish();
            return;
        }
        if (pkg != null && !pkg.equals(next) && !recorded) record("left");
        pkg = next;
        label = labelFor(this, pkg);
        recorded = false;

        ((TextView) findViewById(R.id.guard_title)).setText(label + " can wait a little");
        String msg = FocusGuardService.message;
        ((TextView) findViewById(R.id.guard_message)).setText(msg.isEmpty() ? "You're in a focus session." : msg);

        findViewById(R.id.guard_back).setOnClickListener(v -> backToFocus());
        Button anyway = findViewById(R.id.guard_anyway);
        TextView firmNote = findViewById(R.id.guard_firm);
        if (FocusGuardService.firm) {
            anyway.setVisibility(View.GONE);
            firmNote.setVisibility(View.VISIBLE);
        } else {
            int min = FocusGuardService.graceMin;
            anyway.setText("Open " + label + " anyway · " + min + " min");
            anyway.setVisibility(View.VISIBLE);
            firmNote.setVisibility(View.GONE);
            anyway.setOnClickListener(v -> {
                FocusGuardService.allowedUntil.put(pkg, System.currentTimeMillis() + min * 60_000L);
                record("anyway");
                Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
                if (launch != null) {
                    try {
                        startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (RuntimeException ignored) {
                        /* finishing still uncovers it */
                    }
                }
                finish();
            });
        }
    }

    private void backToFocus() {
        record("back");
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }

    private void record(String choice) {
        if (recorded || pkg == null) return;
        recorded = true;
        FocusGuardService.record(this, pkg, label, choice);
    }

    @Override
    protected void onStop() {
        super.onStop();
        // Home, recents, or the screen went off: they left without choosing. Don't linger on top later.
        if (!isChangingConfigurations()) {
            record("left");
            finish();
        }
    }
}
