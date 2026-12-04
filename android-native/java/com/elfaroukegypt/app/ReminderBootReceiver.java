package com.elfaroukegypt.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ReminderBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        ReminderAlarmScheduler.rescheduleSavedAlarms(context);
    }
}
