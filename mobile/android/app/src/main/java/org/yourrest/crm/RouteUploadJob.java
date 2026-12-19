package org.yourrest.crm;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.util.concurrent.atomic.AtomicBoolean;

/** Upload-only recovery: Android schedules it with network; it never opens GPS or starts a service. */
public final class RouteUploadJob extends JobService {
    private static final int ID = 43;
    private JobParameters active;
    private AtomicBoolean running;

    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || jobs.getPendingJob(ID) != null) return;
        jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, RouteUploadJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L)
                .setPersisted(true)
                .setBackoffCriteria(30 * 1000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .build());
    }

    static void cancel(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null) jobs.cancel(ID);
    }

    @Override public boolean onStartJob(JobParameters parameters) {
        ContinuousRouteTracker tracker = ContinuousRouteTracker.get(this);
        // A system/user stop or revoked consent must never become an upload/restart loophole.
        if (!tracker.canResume()) { cancel(this); return false; }
        active = parameters;
        running = new AtomicBoolean(true);
        tracker.flushInBackground(running, (state, error) -> {
            if (active != parameters) return;
            active = null;
            running = null;
            jobFinished(parameters, error != null && tracker.canResume());
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters parameters) {
        if (active == parameters) { if (running != null) running.set(false); running = null; active = null; }
        // Any in-flight HTTPS call is bounded by RouteApi's timeouts. Acknowledged IDs remain
        // idempotent if Android interrupts execution; the next job drains the same private outbox.
        return ContinuousRouteTracker.get(this).canResume();
    }
}
