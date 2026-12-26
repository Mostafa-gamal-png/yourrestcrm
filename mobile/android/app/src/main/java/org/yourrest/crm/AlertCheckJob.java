package org.yourrest.crm;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.util.concurrent.atomic.AtomicInteger;

/** 1.4.9 (owner 2026-11-15): the background alert check. A periodic, persisted JobScheduler job (the platform's own scheduler; the app
 * carries no WorkManager) with a network constraint, so Android batches it under Doze and app-standby limits. It never opens GPS or
 * starts a service: it asks the four alert feeds once each (inside the work window, each at most every ten minutes) and ends. It
 * cancels itself when no member is signed in; signing out from the app cancels it; opening the app schedules it again. */
public final class AlertCheckJob extends JobService {
    private JobParameters active;

    static void schedule(Context context){
        JobScheduler jobs=context.getSystemService(JobScheduler.class);
        if(jobs==null||jobs.getPendingJob(AlertJobRules.JOB_ID)!=null)return;
        try{
            jobs.schedule(new JobInfo.Builder(AlertJobRules.JOB_ID,new ComponentName(context,AlertCheckJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(AlertJobRules.PERIOD_MS)
                    .setPersisted(true)
                    .build());
        }catch(RuntimeException refused){
            // A scheduler that refuses (job quota, restricted profile) leaves the alerts to the app and the tracking service.
        }
    }
    static void cancel(Context context){
        JobScheduler jobs=context.getSystemService(JobScheduler.class);
        if(jobs!=null)jobs.cancel(AlertJobRules.JOB_ID);
    }
    static boolean signedIn(Context context){
        String[] members=new String[AlertJobRules.STORES.length];
        for(int i=0;i<members.length;i++)members[i]=context.getSharedPreferences(AlertJobRules.STORES[i],Context.MODE_PRIVATE).getString("member","");
        return AlertJobRules.signedIn(members);
    }

    @Override public boolean onStartJob(JobParameters parameters){
        if(!signedIn(this)){cancel(this);return false;}
        long now=System.currentTimeMillis();
        if(!AlertJobRules.shouldPoll(now))return false;
        active=parameters;
        AtomicInteger left=new AtomicInteger(4);
        Runnable done=()->{if(left.decrementAndGet()==0&&active==parameters){active=null;jobFinished(parameters,false);}};
        ServiceAlerts.get(this).pollInBackground(now,done);
        ReviewAlerts.get(this).pollInBackground(now,done);
        ComplaintAlerts.get(this).pollInBackground(now,done);
        PhoneNotices.get(this).pollInBackground(now,done);
        return true;
    }

    @Override public boolean onStopJob(JobParameters parameters){
        // Each feed request is bounded by its own timeouts; a stopped check simply waits for the next period.
        if(active==parameters)active=null;
        return false;
    }
}
