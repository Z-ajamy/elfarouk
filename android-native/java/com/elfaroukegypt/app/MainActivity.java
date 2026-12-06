package com.elfaroukegypt.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onNewIntent(Intent intent) {
        applyAlarmWakeFlagsIfNeeded(intent);
        setIntent(intent);
        super.onNewIntent(intent);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        final boolean shouldWake = shouldWakeForAlarm(getIntent());
        registerPlugin(ElfaroukNativePlugin.class);
        super.onCreate(savedInstanceState);
        if (shouldWake) {
            enableLockscreenWakeFlags();
        }
        try {
            if (getBridge() != null) {
                WebView webView = getBridge().getWebView();
                if (webView != null) {
                    WebSettings settings = webView.getSettings();
                    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                    settings.setMediaPlaybackRequiresUserGesture(false);
                    settings.setAllowFileAccess(true);
                }
            }
        } catch (Exception e) {
            Log.w("ElfaroukMain", "WebView settings init failed", e);
        }
    }

    private static boolean shouldWakeForAlarm(Intent intent) {
        return intent != null && (
            intent.getBooleanExtra("launchAlarmScreen", false)
            || intent.getBooleanExtra("strictDailyFollowUp", false)
        );
    }

    private void applyAlarmWakeFlagsIfNeeded(Intent intent) {
        if (shouldWakeForAlarm(intent)) {
            enableLockscreenWakeFlags();
        }
    }

    private void enableLockscreenWakeFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            );
        }
    }
}
