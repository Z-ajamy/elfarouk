package com.elfaroukegypt.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;

public class ReminderAlarmReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "elfarouk_note_alarms_v2";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;

        int notifId = intent.getIntExtra("notifId", (int) (System.currentTimeMillis() & 0x7fffffff));
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String clientId = intent.getStringExtra("clientId");
        String logId = intent.getStringExtra("logId");
        String reminderId = intent.getStringExtra("reminderId");
        boolean strictDailyFollowUp = intent.getBooleanExtra("strictDailyFollowUp", false);
        boolean launchAlarmScreen = intent.getBooleanExtra("launchAlarmScreen", true);

        if (title == null || title.trim().isEmpty()) title = "تذكير عميل — الفاروق إيجيبت";
        if (body == null || body.trim().isEmpty()) body = "لديك موعد متابعة مسجل";

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (soundUri == null) soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "منبهات وتنبيهات العملاء",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("تنبيهات ومواعيد ملاحظات العملاء");
                ch.enableLights(true);
                ch.enableVibration(true);
                ch.setVibrationPattern(new long[]{0L, 450L, 250L, 450L, 250L, 600L});
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                if (soundUri != null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                    ch.setSound(soundUri, attrs);
                }
                nm.createNotificationChannel(ch);
            }
        }

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        tapIntent.putExtra("reminderClientId", clientId != null ? clientId : "");
        tapIntent.putExtra("reminderLogId", logId != null ? logId : "");
        tapIntent.putExtra("reminderId", reminderId != null ? reminderId : "");
        tapIntent.putExtra("strictDailyFollowUp", strictDailyFollowUp);
        tapIntent.putExtra("launchAlarmScreen", launchAlarmScreen);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent tapPi = PendingIntent.getActivity(context, notifId, tapIntent, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_LIGHTS | NotificationCompat.DEFAULT_VIBRATE)
            .setVibrate(new long[]{0L, 450L, 250L, 450L, 250L, 600L})
            .setFullScreenIntent(tapPi, true)
            .setAutoCancel(true)
            .setContentIntent(tapPi);

        if (soundUri != null) {
            builder.setSound(soundUri);
        }

        try {
            nm.notify(notifId, builder.build());
        } catch (SecurityException se) {
            Log.w("ElfaroukAlarm", "Notification permission missing when displaying alarm", se);
        } catch (Exception ex) {
            Log.e("ElfaroukAlarm", "Failed to show alarm notification", ex);
        }
    }
}
