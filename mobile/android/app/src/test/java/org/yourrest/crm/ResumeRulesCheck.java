package org.yourrest.crm;

import java.util.Arrays;
import java.util.List;

/** Executes the production resume decision table; Android alarms, services and boot are not emulated. */
public final class ResumeRulesCheck {
    private static int checks;
    private static void check(boolean result,String label){checks++;if(!result)throw new AssertionError("Resume check "+checks+": "+label);}
    private static void expect(String action,boolean canResume,boolean running,ResumeRules.Decision expected){
        check(ResumeRules.decide(action,canResume,running)==expected,action+" canResume="+canResume+" running="+running+" -> "+expected);
    }
    public static void main(String[] args){
        List<String> system=Arrays.asList(ResumeRules.BOOT,ResumeRules.REPLACED,ResumeRules.TIME,ResumeRules.TIMEZONE);
        check(ResumeRules.BOUNDARY.equals("org.yourrest.crm.TRACKING_BOUNDARY"),"Boundary action is the app's own namespaced action");
        check(ResumeRules.BOOT.equals("android.intent.action.BOOT_COMPLETED"),"Boot action literal");
        check(ResumeRules.REPLACED.equals("android.intent.action.MY_PACKAGE_REPLACED"),"Package replaced literal");
        check(ResumeRules.TIME.equals("android.intent.action.TIME_SET"),"Time changed literal is the framework value of Intent.ACTION_TIME_CHANGED");
        check(ResumeRules.TIMEZONE.equals("android.intent.action.TIMEZONE_CHANGED"),"Timezone changed literal");
        // Only the five expected actions are handled; anything else is ignored before touching the tracker.
        for(String action:system)check(ResumeRules.handled(action),"System action handled: "+action);
        check(ResumeRules.handled(ResumeRules.BOUNDARY),"Own boundary handled");
        for(String foreign:new String[]{null,"","android.intent.action.SCREEN_ON","android.intent.action.USER_PRESENT","android.intent.action.ACTION_POWER_CONNECTED","org.yourrest.crm.tracking_boundary","org.yourrest.crm.TRACKING_BOUNDARY ","android.intent.action.PACKAGE_REPLACED","android.intent.action.LOCKED_BOOT_COMPLETED","android.intent.action.TIME_CHANGED","android.intent.action.TIME_TICK"}){
            check(!ResumeRules.handled(foreign),"Foreign action ignored: "+foreign);
            for(boolean resume:new boolean[]{true,false})for(boolean running:new boolean[]{true,false})expect(foreign,resume,running,ResumeRules.Decision.IGNORE);
        }
        // Lost consent, permission or policy cancels alarm and job for every handled action, running or not.
        for(String action:system){expect(action,false,false,ResumeRules.Decision.CANCEL);expect(action,false,true,ResumeRules.Decision.CANCEL);}
        expect(ResumeRules.BOUNDARY,false,false,ResumeRules.Decision.CANCEL);expect(ResumeRules.BOUNDARY,false,true,ResumeRules.Decision.CANCEL);
        // A running service only re-applies its schedule; nothing is restarted.
        for(String action:system)expect(action,true,true,ResumeRules.Decision.APPLY_SCHEDULE);
        expect(ResumeRules.BOUNDARY,true,true,ResumeRules.Decision.APPLY_SCHEDULE);
        // Boot, package update and clock changes may start the foreground service (Android may still refuse).
        for(String action:system)expect(action,true,false,ResumeRules.Decision.START_SERVICE);
        // The inexact boundary alarm never starts a background foreground service on its own.
        expect(ResumeRules.BOUNDARY,true,false,ResumeRules.Decision.BOUNDARY_WITHOUT_START);
        // Decision table is total: every handled combination yields a non-IGNORE decision.
        for(String action:system)for(boolean resume:new boolean[]{true,false})for(boolean running:new boolean[]{true,false})check(ResumeRules.decide(action,resume,running)!=ResumeRules.Decision.IGNORE,"Handled action decided");
        System.out.println("Native resume decisions after boot, update, clock change and boundary alarms: "+checks+" checks passed (Android alarms, services and boot not emulated)");
    }
}
