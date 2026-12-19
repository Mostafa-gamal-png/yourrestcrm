package org.yourrest.crm;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Consent-bound boot/update or a single scheduled boundary; Android restart restrictions apply. */
public final class RouteResumeReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context,Intent intent){
        String action=intent==null?null:intent.getAction();
        if(!ResumeRules.handled(action))return;
        ContinuousRouteTracker tracker=ContinuousRouteTracker.get(context);
        switch(ResumeRules.decide(action,tracker.canResume(),RouteLocationService.current!=null)){
            case CANCEL:RouteSchedule.cancel(context);RouteUploadJob.cancel(context);return;
            case APPLY_SCHEDULE:RouteUploadJob.schedule(context);RouteLocationService.current.applySchedule();return;
            case BOUNDARY_WITHOUT_START:
                // An inexact alarm is not an exemption for starting a background foreground service.
                // Retain the next workday boundary, and keep upload-only recovery independent.
                RouteUploadJob.schedule(context);RouteSchedule.next(context);tracker.backgroundStartDenied();return;
            case START_SERVICE:
                RouteUploadJob.schedule(context);RouteSchedule.next(context);
                try{context.startForegroundService(new Intent(context,RouteLocationService.class).setAction(RouteLocationService.CONTINUOUS));}
                catch(RuntimeException denied){tracker.backgroundStartDenied();}
                return;
            default:return;
        }
    }
}
