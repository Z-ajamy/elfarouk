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
        super.onNewIntent(intent);
        setIntent(intent);
        applyAlarmWakeFlagsIfNeeded(intent);
        ElfaroukNativePlugin.captureReminderTapFromIntent(intent);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ElfaroukNativePlugin.class);
        super.onCreate(savedInstanceState);
        applyAlarmWakeFlagsIfNeeded(getIntent());
        ElfaroukNativePlugin.captureReminderTapFromIntent(getIntent());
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

    private void applyAlarmWakeFlagsIfNeeded(Intent intent) {
        if (intent == null) return;
        boolean wake = intent.getBooleanExtra("launchAlarmScreen", false)
            || intent.getBooleanExtra("strictDailyFollowUp", false);
        if (!wake) return;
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
