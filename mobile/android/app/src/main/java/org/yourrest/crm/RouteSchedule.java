package org.yourrest.crm;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

/** One visible-policy boundary wake, never an exact-alarm or repeated restart loop. */
final class RouteSchedule {
    static final String BOUNDARY=ResumeRules.BOUNDARY;
    private static PendingIntent pending(Context context){return PendingIntent.getBroadcast(context,42,new Intent(context,RouteResumeReceiver.class).setAction(BOUNDARY),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);}
    static void next(Context context){
        long at=ContinuousPolicy.nextBoundary(System.currentTimeMillis());
        // Inexact delivery is subject to Android power restrictions. No extra permission is requested.
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,at,pending(context));
    }
    static void cancel(Context context){context.getSystemService(AlarmManager.class).cancel(pending(context));}
    private RouteSchedule(){ }
}
