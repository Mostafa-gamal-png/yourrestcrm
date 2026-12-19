package org.yourrest.crm;

/** Pure decision for RouteResumeReceiver: which system or scheduled wake does what. No Android types. */
final class ResumeRules {
    static final String BOOT="android.intent.action.BOOT_COMPLETED",REPLACED="android.intent.action.MY_PACKAGE_REPLACED",
        TIME="android.intent.action.TIME_SET",TIMEZONE="android.intent.action.TIMEZONE_CHANGED";
    // The framework constants these literals replace (the receiver used Intent.ACTION_*): Intent.ACTION_TIME_CHANGED is
    // "android.intent.action.TIME_SET", the action the manifest filter registers; "TIME_CHANGED" is not a broadcast.
    /** The app's own inexact boundary alarm action; RouteSchedule re-exports it. */
    static final String BOUNDARY="org.yourrest.crm.TRACKING_BOUNDARY";
    enum Decision {
        /** Unknown or missing action: do nothing, never start or cancel anything. */ IGNORE,
        /** Consent, permission or policy no longer allow tracking: cancel the boundary alarm and the upload job. */ CANCEL,
        /** The service already runs: keep the upload job and let the service re-apply its schedule. */ APPLY_SCHEDULE,
        /** Inexact boundary alarm with no running service: keep the next boundary, record the denial, do not start a service. */ BOUNDARY_WITHOUT_START,
        /** Boot, package update or clock change: keep the next boundary and start the foreground service. */ START_SERVICE
    }
    static boolean handled(String action){
        return action!=null&&(BOOT.equals(action)||REPLACED.equals(action)||TIME.equals(action)||TIMEZONE.equals(action)||BOUNDARY.equals(action));
    }
    static Decision decide(String action,boolean canResume,boolean serviceRunning){
        if(!handled(action))return Decision.IGNORE;
        if(!canResume)return Decision.CANCEL;
        if(serviceRunning)return Decision.APPLY_SCHEDULE;
        return BOUNDARY.equals(action)?Decision.BOUNDARY_WITHOUT_START:Decision.START_SERVICE;
    }
    private ResumeRules(){ }
}
