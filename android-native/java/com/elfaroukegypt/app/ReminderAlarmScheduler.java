package com.elfaroukegypt.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

public final class ReminderAlarmScheduler {
    public static final String PREFS_NAME = "elfarouk_native_prefs";
    public static final String KEY_SCHEDULED_ALARMS = "scheduled_alarms_json";
    public static final String ACTION_REMINDER_ALARM = "com.elfaroukegypt.app.ACTION_REMINDER_ALARM";

    private ReminderAlarmScheduler() {}

    public static synchronized void syncAlarms(Context ctx, String alarmsJson) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String oldRaw = prefs.getString(KEY_SCHEDULED_ALARMS, "[]");
        cancelAlarmsFromJson(ctx, oldRaw);

        String safeNew = (alarmsJson == null || alarmsJson.trim().isEmpty()) ? "[]" : alarmsJson;
        prefs.edit().putString(KEY_SCHEDULED_ALARMS, safeNew).apply();
        scheduleAlarmsFromJson(ctx, safeNew);
    }

    public static synchronized void rescheduleSavedAlarms(Context ctx) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_SCHEDULED_ALARMS, "[]");
        scheduleAlarmsFromJson(ctx, raw);
    }

    private static void cancelAlarmsFromJson(Context ctx, String raw) {
        if (raw == null || raw.trim().isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray arr = new JSONArray(raw);
            int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                int notifId = obj.optInt("notifId", 0);
                if (notifId <= 0) continue;
                Intent intent = new Intent(ctx, ReminderAlarmReceiver.class);
                intent.setAction(ACTION_REMINDER_ALARM);
                PendingIntent pi = PendingIntent.getBroadcast(ctx, notifId, intent, flags);
                if (pi != null) {
                    am.cancel(pi);
                    pi.cancel();
                }
            }
        } catch (Exception ex) {
            Log.w("ElfaroukAlarm", "Error cancelling prior scheduled alarm", ex);
        }
    }

    private static void scheduleAlarmsFromJson(Context ctx, String raw) {
        if (raw == null || raw.trim().isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long now = System.currentTimeMillis();
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                int notifId = obj.optInt("notifId", 0);
                long atMs = obj.optLong("atMs", 0L);
                if (notifId <= 0 || atMs <= now - 15000L) continue;

                long triggerAt = Math.max(atMs, now + 500L);
                boolean strictDaily = obj.optBoolean("strictDailyFollowUp", false);
                Intent intent = new Intent(ctx, ReminderAlarmReceiver.class);
                intent.setAction(ACTION_REMINDER_ALARM);
                intent.putExtra("notifId", notifId);
                intent.putExtra("reminderId", obj.optString("id", ""));
                intent.putExtra("title", obj.optString("title", "تذكير عميل — الفاروق إيجيبت"));
                intent.putExtra("body", obj.optString("body", "لديك موعد متابعة"));
                intent.putExtra("clientId", obj.optString("clientId", ""));
                intent.putExtra("logId", obj.optString("logId", ""));
                intent.putExtra("strictDailyFollowUp", strictDaily);
                intent.putExtra("launchAlarmScreen", true);

                PendingIntent pi = PendingIntent.getBroadcast(ctx, notifId, intent, piFlags);
                boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();

                if (canExact) {
                    try {
                        Intent showIntent = new Intent(ctx, MainActivity.class);
                        showIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                        showIntent.putExtra("reminderClientId", obj.optString("clientId", ""));
                        showIntent.putExtra("reminderLogId", obj.optString("logId", ""));
                        showIntent.putExtra("reminderId", obj.optString("id", ""));
                        showIntent.putExtra("strictDailyFollowUp", strictDaily);
                        showIntent.putExtra("launchAlarmScreen", true);
                        PendingIntent showPi = PendingIntent.getActivity(ctx, notifId + 50000, showIntent, piFlags);
                        am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAt, showPi), pi);
                        continue;
                    } catch (SecurityException se) {
                        Log.w("ElfaroukAlarm", "Exact alarm security exception, falling back", se);
                    } catch (Exception ex) {
                        Log.w("ElfaroukAlarm", "AlarmClock schedule failed, falling back", ex);
                    }
                }

                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                    } else {
                        am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                    }
                } catch (Exception ex) {
                    Log.e("ElfaroukAlarm", "Fallback alarm schedule failed", ex);
                }
            }
        } catch (Exception ex) {
            Log.e("ElfaroukAlarm", "Failed parsing scheduled alarms JSON", ex);
        }
    }
}
