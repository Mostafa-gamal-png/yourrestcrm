package org.yourrest.crm;

/** Pure rules of the background alert check (owner 2026-11-15, Android 1.4.9): every fifteen minutes (the shortest period Android's
 * job scheduler allows), even when continuous route tracking is off, so managers, supervisors and customer service get the
 * service-request, supervisor-note and complaint alerts, and every member his own notices (PhoneNotices), with the app closed. It runs only while a member is signed in (an alert feed
 * of the account was read) and asks the server only inside the work window; each feed keeps its own ten-minute cadence, so a check
 * right after the app or the tracking service asked costs nothing. No Android types, so the JVM check runs exactly this. */
final class AlertJobRules {
    static final int JOB_ID=44;
    static final long PERIOD_MS=15L*60*1000;
    /** The per-account stores of the four alert kinds; each holds the signed-in member once its feed was read, and is cleared on sign-out. */
    static final String[] STORES={"service-alerts-v1","review-alerts-v1","complaint-alerts-v1","phone-notices-v1"};
    /** Signed in: at least one alert kind remembers a member. */
    static boolean signedIn(String... members){for(String member:members)if(member!=null&&RouteRules.identifier(member))return true;return false;}
    /** Ask the server only inside the work window (Saudi time, not Friday); outside it the check ends at once. */
    static boolean shouldPoll(long now){return ContinuousPolicy.inWindow(now);}
    private AlertJobRules(){ }
}
