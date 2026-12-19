package org.yourrest.crm;

import java.util.*;

/** Real JVM policy checks, not Android GPS/notification lifecycle emulation. */
public final class ProximityRulesCheck {
    private static int checks;
    /** The place rule this build carries: the core's 500 m entry and 800 m certain exit, after which a new entry reminds again the same day;
     *  Yourrest's build has 1000 m, 1300 m and one reminder per customer a Riyadh day (YR-020, companies/yourrest-crm/identity.json). */
    private static final double ENTER=1000,EXIT=1300;private static final boolean ONCE_A_DAY=true;
    /** What a new entry after a certain exit gives the same day: the place again, or nothing when it reminds once a day. */
    private static ProximityRules.Target again(ProximityRules.Target target){return ONCE_A_DAY?null:target;}
    private static final long NOW=RouteRules.millis("2026-10-06T07:00:00.000Z"),ELAPSED=1000000;
    private static final ProximityRules.Target A=new ProximityRules.Target("project-a","عميل أ",24.7136,46.6753);
    private static void check(boolean value){checks++;if(!value)throw new AssertionError("Check "+checks+" failed");}
    private static ProximityRules.Target fix(ProximityRules rules,List<ProximityRules.Target> targets,long delta,double lat,double lon,float accuracy){return rules.fix(targets,lat,lon,accuracy,NOW+delta,NOW+delta,ELAPSED+delta,ELAPSED+delta);}
    private static List<ProximityRules.Target> all(ProximityRules rules,List<ProximityRules.Target> targets,long delta,double lat,double lon){return rules.fixAll(targets,lat,lon,10,NOW+delta,NOW+delta,ELAPSED+delta,ELAPSED+delta);}
    private static ProximityRules.Target near(ProximityRules rules,long delta){return fix(rules,Collections.singletonList(A),delta,A.latitude,A.longitude,10);}
    /** A latitude exactly this many metres north of project A (distance() uses the same sphere radius). */
    private static double north(double metres){return A.latitude+Math.toDegrees(metres/6371000.0);}
    private static ProximityRules.Target at(ProximityRules rules,long delta,double metres,float accuracy){return fix(rules,Collections.singletonList(A),delta,north(metres),A.longitude,accuracy);}
    private static void invalid(Runnable action){boolean rejected=false;try{action.run();}catch(IllegalArgumentException expected){rejected=true;}check(rejected);}
    public static void main(String[] args){
        check(ProximityRules.ENTER_METRES==ENTER);check(ProximityRules.EXIT_METRES==EXIT);check(ProximityRules.MAX_TARGETS==2000);check(ProximityRules.MAX_ACCURACY==75);
        check(ProximityRules.DEBOUNCE_MS==15000);check(ProximityRules.GLOBAL_COOLDOWN_MS==30000);check(ProximityRules.MAX_PAIR_GAP_MS==90000);check(ProximityRules.MAX_FIX_AGE_MS==60000);
        for(double metres:new double[]{1,300,420,499,500,800,1000})check(Math.abs(ProximityRules.distance(north(metres),A.longitude,A.latitude,A.longitude)-metres)<0.01);
        check(ProximityRules.distance(24,46,24,46)==0);check(ProximityRules.distance(0,0,0,1)>111000);check(ProximityRules.distance(0,0,0,1)<112000);
        check(ProximityRules.distance(0,0,0,180)>20000000);check(Double.isFinite(ProximityRules.distance(-90,-180,90,180)));
        check(ProximityRules.coordinates(24,46));check(!ProximityRules.coordinates(0,0));check(!ProximityRules.coordinates(Double.NaN,46));check(!ProximityRules.coordinates(91,46));check(!ProximityRules.coordinates(24,181));
        invalid(()->new ProximityRules.Target("../x","test",24,46));invalid(()->new ProximityRules.Target("project-a","",24,46));invalid(()->new ProximityRules.Target("project-a","test",0,0));
        check(ProximityRules.projectUrl("project-a").equals(RouteRules.ORIGIN+"/?proximity_project=project-a"));check(ProximityRules.projectUrl("../other")==null);check(ProximityRules.projectUrl(null)==null);check(ProximityRules.projectUrl("a&proximity_member=b")==null);
        check(ProximityRules.fresh(24,46,10,NOW,NOW,ELAPSED,ELAPSED));
        for(float accuracy:new float[]{0,-1,76,Float.NaN,Float.POSITIVE_INFINITY})check(!ProximityRules.fresh(24,46,accuracy,NOW,NOW,ELAPSED,ELAPSED));
        check(ProximityRules.fresh(24,46,75,NOW,NOW,ELAPSED,ELAPSED));
        check(!ProximityRules.fresh(24,46,10,NOW-60001,NOW,ELAPSED-60001,ELAPSED));check(!ProximityRules.fresh(24,46,10,NOW+1,NOW,ELAPSED,ELAPSED));
        check(!ProximityRules.fresh(24,46,10,NOW,NOW,ELAPSED+1,ELAPSED));check(!ProximityRules.fresh(24,46,10,NOW,NOW,0,ELAPSED));
        check(!ProximityRules.fresh(24,46,10,NOW,NOW,ELAPSED-60001,ELAPSED));check(!ProximityRules.fresh(0,0,10,NOW,NOW,ELAPSED,ELAPSED));
        long friday=RouteRules.millis("2026-10-09T07:00:00Z"),before=RouteRules.millis("2026-10-06T02:59:59Z"),end=RouteRules.millis("2026-10-06T15:00:00Z");
        for(long time:new long[]{friday,before,end})check(!ProximityRules.fresh(24,46,10,time,time,ELAPSED,ELAPSED));
        ProximityRules rules=new ProximityRules();check(near(rules,0)==null);check(!rules.confirmed(A.id,NOW));check(near(rules,14999)==null);check(near(rules,15000)==A);check(rules.confirmed(A.id,NOW+15000));check(!rules.confirmed(A.id,NOW+15001));
        rules.notified(A.id,NOW+15000);check(near(rules,30000)==null);check(!rules.canNotify(A.id,NOW+30000));check(rules.count()==1);check(rules.day().equals("2026-10-06"));
        
        // Staying inside, or drifting through the band between ENTER and EXIT, is not an exit: the same entry never reminds twice.
        check(at(rules,45000,(ENTER+EXIT)/2,10)==null);check(!rules.confirmed(A.id,NOW+45000));check(!rules.takeChanged());check(rules.notices().containsKey(A.id));
        check(near(rules,60000)==null);check(near(rules,75000)==null);check(rules.confirmed(A.id,NOW+75000));check(rules.count()==1);
        // A certain exit (accuracy-adjusted distance of at least EXIT) re-arms the project and the next entry reminds again,
        // once the 15 s debounce and the 30 s gap since the previous reminder (1.4.8; it was 120 s) have both passed.
        // Once a day (Yourrest): the exit re-arms nothing; the place reminds again on the next Riyadh day only.
        check(at(rules,90000,EXIT+100,10)==null);check(rules.takeChanged()!=ONCE_A_DAY);check(!rules.takeChanged());check(rules.notices().isEmpty()!=ONCE_A_DAY);check(!rules.confirmed(A.id,NOW+90000));
        check(near(rules,105000)==null);check(near(rules,120000)==again(A));check(near(rules,135000)==again(A));check(rules.confirmed(A.id,NOW+135000));
        if(!ONCE_A_DAY)rules.notified(A.id,NOW+135000);check(rules.count()==(ONCE_A_DAY?1:2));check(near(rules,150000)==null);check(near(rules,165000)==null);
        // A process restart while still inside never repeats the reminder; a restart after the exit keeps the project armed.
        ProximityRules restarted=new ProximityRules();restarted.restore(rules.day(),rules.count(),rules.lastNotice(),rules.notices());check(near(restarted,210000)==null);check(near(restarted,225000)==null);check(restarted.count()==(ONCE_A_DAY?1:2));
        check(at(rules,240000,EXIT+100,10)==null);check(rules.takeChanged()!=ONCE_A_DAY);
        ProximityRules afterExit=new ProximityRules();afterExit.restore(rules.day(),rules.count(),rules.lastNotice(),rules.notices());check(near(afterExit,300000)==null);check(near(afterExit,315000)==again(A));
        // Entering 80 m inside the edge counts (420 m in the core), the ENTER edge is accuracy-aware and the reminder names the distance.
        rules=new ProximityRules();check(at(rules,0,ENTER-80,10)==null);check(at(rules,15000,ENTER-80,10)==A);
        rules=new ProximityRules();check(at(rules,0,ENTER-15,10)==null);check(at(rules,15000,ENTER-15,10)==A);
        rules=new ProximityRules();check(at(rules,0,ENTER-5,10)==null);check(at(rules,15000,ENTER-5,10)==null);check(at(rules,30000,ENTER-5,10)==null);check(!rules.confirmed(A.id,NOW+30000));
        rules=new ProximityRules();check(at(rules,0,300,10)==null);check(at(rules,15000,300,10)==A);
        // A poor-accuracy fix near EXIT is not a certain exit; a GPS gap is not an exit either: neither re-arms the project.
        rules=new ProximityRules();check(at(rules,0,100,10)==null);check(at(rules,15000,100,10)==A);rules.notified(A.id,NOW+15000);
        check(at(rules,30000,EXIT+50,100)==null);check(!rules.takeChanged());check(rules.notices().containsKey(A.id));
        check(at(rules,45000,EXIT+11,10)==null);check(rules.takeChanged()!=ONCE_A_DAY);check(rules.notices().isEmpty()!=ONCE_A_DAY);
        rules=new ProximityRules();check(at(rules,0,100,10)==null);check(at(rules,15000,100,10)==A);rules.notified(A.id,NOW+15000);
        check(at(rules,15000+200000,100,10)==null);check(at(rules,15000+215000,100,10)==null);check(at(rules,15000+230000,100,10)==null);check(rules.notices().containsKey(A.id));
        // Several visits in one day: one reminder per entry (once a day: the first only), none while inside, none for unconfirmed passes.
        rules=new ProximityRules();int reminders=0;
        for(int visit=0;visit<3;visit++){long base=visit*300000L;
            for(int i=0;i<4;i++){ProximityRules.Target hit=at(rules,base+i*15000L,200,10);if(hit!=null){reminders++;rules.notified(hit.id,NOW+base+i*15000L);}}
            check(at(rules,base+60000,EXIT+100,10)==null);check(at(rules,base+75000,EXIT+100,10)==null);}
        check(reminders==(ONCE_A_DAY?1:3));check(rules.count()==(ONCE_A_DAY?1:3));
        rules=new ProximityRules();reminders=0;
        for(int i=0;i<60;i++){ProximityRules.Target hit=at(rules,i*15000L,100,10);if(hit!=null){reminders++;rules.notified(hit.id,NOW+i*15000L);}}
        check(reminders==1);check(rules.count()==1);
        // 1.4.8: two projects inside together are reminded together, the closest first (no longer the closest alone).
        ProximityRules.Target other=new ProximityRules.Target("project-c","عميل ج",A.latitude+.002,A.longitude);
        rules=new ProximityRules();check(all(rules,List.of(A,other),0,A.latitude,A.longitude).isEmpty());check(all(rules,List.of(other,A),15000,A.latitude,A.longitude).equals(List.of(A,other)));
        rules.notified(A.id,NOW+15000);rules.notified(other.id,NOW+15000);check(all(rules,List.of(A,other),30000,A.latitude,A.longitude).isEmpty());check(all(rules,List.of(A,other),120000,A.latitude,A.longitude).isEmpty());
        // The cooldown (30 s) still spaces two reminders; one delayed by it fires while still inside.
        rules=new ProximityRules();check(fix(rules,List.of(A),0,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(A),15000,A.latitude,A.longitude,10)==A);rules.notified(A.id,NOW+15000);
        check(all(rules,List.of(A,other),20000,A.latitude,A.longitude).isEmpty());check(all(rules,List.of(A,other),35000,A.latitude,A.longitude).isEmpty());check(all(rules,List.of(A,other),45000,A.latitude,A.longitude).equals(List.of(other)));
        // The grouped text: a count title, then each project with its rounded distance and a follow-up mark, closest first.
        ProximityRules.Target dueOther=new ProximityRules.Target("project-d","عميل د",A.latitude,A.longitude,true);
        check(ProximityRules.groupTitle(3).equals("3 عملاء قريبون منك بحاجة إلى زيارة"));check(ProximityRules.groupTitle(2).equals("عميلان قريبان منك بحاجة إلى زيارة"));check(ProximityRules.groupTitle(10).equals("10 عملاء قريبون منك بحاجة إلى زيارة"));check(ProximityRules.groupTitle(12).equals("12 عميلًا قريبًا منك بحاجة إلى زيارة"));
        check(ProximityRules.groupMessage(List.of(A,dueOther),List.of(120.4,310.6)).equals("• "+A.name+" — 120 م\n• عميل د — 311 م (متابعة اليوم)"));
        boolean refused=false;try{ProximityRules.groupMessage(List.of(A),List.of(1.0));}catch(IllegalArgumentException expected){refused=true;}check(refused);
        // Notification text: fixed title, rounded metres, project name.
        check(ProximityRules.TITLE.equals("عميل قريب منك بحاجة إلى زيارة"));
        check(ProximityRules.message("فيلا النخيل",420).equals("أنت على بعد 420 م من العميل فيلا النخيل"));
        check(ProximityRules.message("x",419.49).equals("أنت على بعد 419 م من العميل x"));check(ProximityRules.message("x",419.5).equals("أنت على بعد 420 م من العميل x"));
        check(ProximityRules.message("x",0.2).equals("أنت على بعد 0 م من العميل x"));check(ProximityRules.message("x",-3).equals("أنت على بعد 0 م من العميل x"));
        check(ProximityRules.message(A.name,ProximityRules.distance(north(420),A.longitude,A.latitude,A.longitude)).equals("أنت على بعد 420 م من العميل عميل أ"));
        invalid(()->ProximityRules.message(null,10));invalid(()->ProximityRules.message("  ",10));invalid(()->ProximityRules.message("x",Double.NaN));invalid(()->ProximityRules.message("x",Double.POSITIVE_INFINITY));
        // followupDue: only a JSON boolean true appends " ولديه متابعة اليوم"; the title and the distance text are unchanged.
        check(ProximityRules.FOLLOWUP_SUFFIX.equals(" ولديه متابعة اليوم"));check(ProximityRules.FOLLOWUP_SUFFIX.startsWith(" ")&&!ProximityRules.FOLLOWUP_SUFFIX.endsWith(" "));
        check(ProximityRules.message("فيلا النخيل",420,true).equals("أنت على بعد 420 م من العميل فيلا النخيل ولديه متابعة اليوم"));
        check(ProximityRules.message("فيلا النخيل",420,false).equals("أنت على بعد 420 م من العميل فيلا النخيل")&&ProximityRules.message("فيلا النخيل",420,false).equals(ProximityRules.message("فيلا النخيل",420)));
        check(ProximityRules.message("x",419.5,true).equals("أنت على بعد 420 م من العميل x ولديه متابعة اليوم")&&ProximityRules.message("x",0.2,true).equals("أنت على بعد 0 م من العميل x ولديه متابعة اليوم")&&ProximityRules.message("x",-3,true).equals("أنت على بعد 0 م من العميل x ولديه متابعة اليوم"));
        check(ProximityRules.message("x",420,true).startsWith(ProximityRules.message("x",420,false))&&ProximityRules.message("x",420,true).length()==ProximityRules.message("x",420,false).length()+ProximityRules.FOLLOWUP_SUFFIX.length());
        invalid(()->ProximityRules.message(null,10,true));invalid(()->ProximityRules.message("  ",10,true));invalid(()->ProximityRules.message("x",Double.NaN,true));invalid(()->ProximityRules.message("x",Double.NEGATIVE_INFINITY,true));
        check(ProximityRules.followupDue(Boolean.TRUE)&&!ProximityRules.followupDue(Boolean.FALSE)&&!ProximityRules.followupDue(null));
        for(Object nonBoolean:new Object[]{"true","TRUE","yes","1","",1,0,1L,1.0,Double.NaN,new Object(),new int[]{1},List.of(true),Map.of("v",true),Character.valueOf('t')})check(!ProximityRules.followupDue(nonBoolean));
        check(!A.followupDue&&!new ProximityRules.Target("project-a","عميل أ",24.7136,46.6753,false).followupDue&&new ProximityRules.Target("project-a","عميل أ",24.7136,46.6753,true).followupDue);
        ProximityRules.Target due=new ProximityRules.Target("project-d","عميل د",A.latitude+.0015,A.longitude,true);invalid(()->new ProximityRules.Target("../x","test",24,46,true));invalid(()->new ProximityRules.Target("project-a","  ",24,46,true));invalid(()->new ProximityRules.Target("project-a","test",0,0,true));
        // The flag is reminder text only: it never changes which project is a candidate, the ENTER entry, the EXIT exit, the cooldown or the cap.
        rules=new ProximityRules();check(fix(rules,List.of(due),0,due.latitude,due.longitude,10)==null);check(fix(rules,List.of(due),15000,due.latitude,due.longitude,10)==due);
        rules=new ProximityRules();check(fix(rules,List.of(A),0,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(A),15000,A.latitude,A.longitude,10)==A);
        ProximityRules.Target dueSameSpot=new ProximityRules.Target(A.id,A.name,A.latitude,A.longitude,true);rules=new ProximityRules();
        check(fix(rules,List.of(dueSameSpot),0,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(dueSameSpot),15000,A.latitude,A.longitude,10)==dueSameSpot);rules.notified(A.id,NOW+15000);
        check(fix(rules,List.of(dueSameSpot),30000,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(dueSameSpot),60000,north(EXIT+100),A.longitude,10)==null);check(rules.takeChanged()!=ONCE_A_DAY);
        check(fix(rules,List.of(dueSameSpot),180000,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(dueSameSpot),195000,A.latitude,A.longitude,10)==again(dueSameSpot)); // re-entry after a certain exit reminds again (not once a day), flag or not.
        
        // The next Riyadh day reminds again after an exit, once a day or not; the same day only the core's rule does.
        rules=new ProximityRules();check(near(rules,0)==null);check(near(rules,15000)==A);rules.notified(A.id,NOW+15000);check(at(rules,30000,EXIT+100,10)==null);
        check(rules.notices().containsKey(A.id)==ONCE_A_DAY);check(near(rules,45000)==null);check(near(rules,60000)==again(A));
        rules=new ProximityRules();check(near(rules,0)==null);check(near(rules,15000)==A);rules.notified(A.id,NOW+15000);check(at(rules,30000,EXIT+100,10)==null);
        check(near(rules,86400000)==null);check(near(rules,86415000)==A);rules.notified(A.id,NOW+86415000);check(rules.count()==1);check(rules.day().equals("2026-10-07"));
        rules=new ProximityRules();check(near(rules,0)==null);check(near(rules,90001)==null);check(near(rules,105001)==A); // long gap resets evidence.
        rules=new ProximityRules();check(near(rules,0)==null);check(near(rules,0)==null);check(near(rules,-1)==null);check(near(rules,15000)==A);
        rules=new ProximityRules();check(near(rules,0)==null);check(at(rules,15000,ENTER-30,50)==null);check(near(rules,30000)==null);check(near(rules,45000)==A); // uncertain edge interrupts.
        rules=new ProximityRules();check(near(rules,0)==null);check(near(rules,15000)==A);rules.retain(Collections.emptyList());check(!rules.confirmed(A.id,NOW+15000));check(near(rules,30000)==null);check(near(rules,45000)==A);
        rules.resetEvidence();check(!rules.confirmed(A.id,NOW+45000));check(near(rules,60000)==null);check(near(rules,75000)==A);
        ProximityRules.Target farther=new ProximityRules.Target("project-b","عميل ب",A.latitude+.001,A.longitude);
        rules=new ProximityRules();check(fix(rules,List.of(farther,A),0,A.latitude,A.longitude,10)==null);check(fix(rules,List.of(farther,A),15000,A.latitude,A.longitude,10)==A);
        rules.notified(A.id,NOW+15000);check(!rules.canNotify(farther.id,NOW+44999));check(rules.canNotify(farther.id,NOW+45000));check(!rules.canNotify(farther.id,NOW));
        // 1.4.8 (owner's decision): no daily cap; sixty reminders in a day are all allowed.
        for(int i=0;i<60;i++){check(rules.canNotify("project-"+i,NOW+45000+i*30000L));rules.notified("project-"+i,NOW+45000+i*30000L);}check(rules.count()==61);check(rules.canNotify("project-last",NOW+45000+60*30000L));
        long next=NOW+86400000;check(rules.canNotify(A.id,next));rules.notified(A.id,next);check(rules.count()==1);check(rules.notices().size()==1);check(!rules.canNotify(A.id,next));
        rules=new ProximityRules();rules.restore("2026-10-06",100,NOW,Collections.emptyMap());check(rules.count()==100);check(!rules.canNotify(A.id,NOW+29999));check(rules.canNotify(A.id,NOW+30000));
        rules.restore("2026-10-06",-1,0,Collections.emptyMap());check(rules.count()==0);check(rules.canNotify(A.id,NOW));
        check(ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW+600000,NOW));
        check(!ProximityRules.validLease(2,"rep-a","rep","all","rep-a","all",NOW,NOW+600000,NOW));
        check(!ProximityRules.validLease(1,"rep-b","rep","all","rep-a","all",NOW,NOW+600000,NOW));
        check(!ProximityRules.validLease(1,"rep-a","manager","all","rep-a","all",NOW,NOW+600000,NOW));
        check(!ProximityRules.validLease(1,"rep-a","rep","other","rep-a","all",NOW,NOW+600000,NOW));
        check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW+600001,NOW));
        check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW,NOW));
        check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW-1,NOW));
        check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW+600000,NOW+120001));
        check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",NOW,NOW+600000,NOW-120001));
        check(ProximityRules.freshLease(ELAPSED+600000,ELAPSED,NOW,ELAPSED+1,NOW+1));
        check(!ProximityRules.freshLease(ELAPSED+600000,ELAPSED,NOW,ELAPSED+600000,NOW+600000));
        check(!ProximityRules.freshLease(ELAPSED+600000,ELAPSED,NOW,ELAPSED-1,NOW));
        check(!ProximityRules.freshLease(ELAPSED+600000,ELAPSED,NOW,ELAPSED+1,NOW+120002));
        check(!ProximityRules.freshLease(ELAPSED+600000,ELAPSED,NOW,ELAPSED+1,NOW-120000));
        for(long invalidServer:new long[]{friday,before,end})check(!ProximityRules.validLease(1,"rep-a","rep","all","rep-a","all",invalidServer,invalidServer+600000,invalidServer));
        check(!ProximityRules.freshLease(ELAPSED+600000,ELAPSED,end-1000,ELAPSED+1001,end-500));
        // Reconstituting only the member's limits survives a permission/logout invalidation of all evidence.
        ProximityRules original=new ProximityRules();original.notified(A.id,NOW);ProximityRules resumed=new ProximityRules();resumed.restore(original.day(),original.count(),original.lastNotice(),original.notices());
        check(!resumed.confirmed(A.id,NOW));check(!resumed.canNotify(A.id,NOW+180000));check(resumed.canNotify("different-project",NOW+180000));
        // 1.4.10 (owner 2026-12-02): the 75 m rule is unchanged («لا» to 150 m); the no-fix warning, the group payload and the visible cap.
        check(ProximityRules.MAX_ACCURACY==75);check(!ProximityRules.fresh(24,46,100,NOW,NOW,ELAPSED,ELAPSED));check(!ProximityRules.fresh(24,46,150,NOW,NOW,ELAPSED,ELAPSED));
        check(ProximityRules.NO_FIX_WARN_MS==600000);check(ProximityRules.NO_FIX_REPEAT_MS==7200000);check(ProximityRules.MAX_VISIBLE_REMINDERS==24);
        long since=ELAPSED;
        check(!ProximityRules.warnNoFix(since+599999,since,false,NOW,0));check(ProximityRules.warnNoFix(since+600000,since,false,NOW,0));
        check(!ProximityRules.warnNoFix(since+600000,since,true,NOW,0));check(!ProximityRules.warnNoFix(since+600000,0,false,NOW,0));
        check(!ProximityRules.warnNoFix(since+600000,since,false,NOW,NOW-7199999));check(ProximityRules.warnNoFix(since+600000,since,false,NOW,NOW-7200000));
        check(ProximityRules.warnNoFix(since+600000,since,false,NOW,NOW+60000));
        for(long time:new long[]{friday,before,end})check(!ProximityRules.warnNoFix(since+600000,since,false,time,0));
        check(!ProximityRules.warnNoFix(since+600000,since,false,RouteRules.millis("2026-10-06T15:00:00Z"),0));check(ProximityRules.warnNoFix(since+600000,since,false,RouteRules.millis("2026-10-06T14:59:59Z"),0));
        check(ProximityRules.groupPayload("rep-a",new String[]{"p1","p2"},new long[]{0,10000},new boolean[]{true,false}));
        check(!ProximityRules.groupPayload("rep-a",new String[]{"p1"},new long[]{1},new boolean[]{false}));check(!ProximityRules.groupPayload("../a",new String[]{"p1","p2"},new long[]{1,2},new boolean[2]));
        check(!ProximityRules.groupPayload("rep-a",new String[]{"p1","p1"},new long[]{1,2},new boolean[2]));check(!ProximityRules.groupPayload("rep-a",new String[]{"p1","p2"},new long[]{1},new boolean[2]));
        check(!ProximityRules.groupPayload("rep-a",new String[]{"p1","p2"},new long[]{1,-1},new boolean[2]));check(!ProximityRules.groupPayload("rep-a",new String[]{"p1","p2"},new long[]{1,10001},new boolean[2]));
        check(!ProximityRules.groupPayload("rep-a",null,new long[0],new boolean[0]));check(!ProximityRules.groupPayload("rep-a",new String[]{"p1","a&b"},new long[]{1,2},new boolean[2]));
        String[] many=new String[101];for(int i=0;i<many.length;i++)many[i]="p"+i;check(!ProximityRules.groupPayload("rep-a",many,new long[101],new boolean[101]));
        check(ProximityRules.groupPayload("rep-a",Arrays.copyOf(many,100),new long[100],new boolean[100]));
        Map<String,Long> shown=new HashMap<>();for(int i=0;i<5;i++)shown.put("t"+i,(long)(10-i));
        check(ProximityRules.oldestBeyond(shown,5).isEmpty());check(ProximityRules.oldestBeyond(shown,3).equals(List.of("t4","t3")));check(ProximityRules.oldestBeyond(shown,0).size()==5);check(ProximityRules.oldestBeyond(null,3).isEmpty());
        shown.put("t5",6L);check(ProximityRules.oldestBeyond(shown,4).equals(List.of("t4","t5")));
        check(ProximityRules.NO_FIX_TITLE.contains("العملاء القريبين")&&ProximityRules.NO_FIX_TEXT.contains("10 دقائق"));
        System.out.println("Native proximity rules: "+checks+" checks passed (no Android notification/GPS hardware verification)");
    }
}
