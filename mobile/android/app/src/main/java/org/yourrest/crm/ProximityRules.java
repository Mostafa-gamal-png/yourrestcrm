package org.yourrest.crm;

import java.util.*;

/** Pure policy. Only fresh authorized targets and actual live fixes may become reminders.
 * A reminder is armed again only after a certain exit: a fix whose accuracy-adjusted distance is at least EXIT_METRES.
 * Every new entry after such an exit may remind again (15 s debounce, 30 s between any two reminders, no daily cap since 1.4.8);
 * staying inside, or moving between ENTER_METRES and EXIT_METRES, never repeats a reminder.
 * 1.4.8 (owner's decision 2026-11-10): every eligible project inside at the same fix is reminded together in one notification, so a
 * cluster of nearby projects is no longer reduced to the closest one. */
final class ProximityRules {
    static final double ENTER_METRES=1000,EXIT_METRES=1300,MAX_ACCURACY=75;
    /** Yourrest (YR-020, owner 2026-12-17 «موافق على الكل ابدأ»): the server lists the representative's own customers with no visit for 60
     *  days; the app reminds within 1 km, a certain exit is 1.3 km, and each customer reminds once a Riyadh day: a certain exit re-arms
     *  nothing (the old Yourrest app's NearbyRules). */
    static final boolean ONCE_A_DAY=true;
    static final long DEBOUNCE_MS=15000,MAX_PAIR_GAP_MS=90000,MAX_FIX_AGE_MS=60000;
    static final long MAX_CATALOG_MS=600000,REFRESH_MS=300000,GLOBAL_COOLDOWN_MS=30000;
    static final int MAX_TARGETS=2000;
    /** 1.4.10: reminders the app keeps showing at once; Android itself stops posting a package's notifications at about fifty. */
    static final int MAX_VISIBLE_REMINDERS=24;
    /** 1.4.10 (owner 2026-12-02): ten minutes without a precise fix in the working window warn once; a later warning needs a precise fix
     *  in between and two hours since the previous one. The 75 m rule itself is unchanged (owner: «لا»). */
    static final long NO_FIX_WARN_MS=600000,NO_FIX_REPEAT_MS=7200000;
    static final int MAX_GROUP=100;
    static final String NO_FIX_TITLE="تنبيهات العملاء القريبين متوقفة مؤقتًا";
    static final String NO_FIX_TEXT="لم يصل موقع دقيق للجهاز منذ 10 دقائق، فلا تظهر تنبيهات العملاء القريبين الآن. تأكد أن موقع الجهاز مفعّل بدقة عالية، وأن التطبيق مسموح له بالعمل في الخلفية، ويفضل وضع الهاتف في مكان مكشوف أثناء القيادة.";
    /** True once per no-fix episode: inside the window, watching for at least NO_FIX_WARN_MS since the later of the watch start and the
     *  last precise fix, not yet warned in this episode, and at least NO_FIX_REPEAT_MS after the previous warning (a future one is ignored). */
    static boolean warnNoFix(long nowElapsed,long sinceElapsed,boolean warnedEpisode,long now,long lastWarnedAt){
        return ContinuousPolicy.inWindow(now)&&!warnedEpisode&&sinceElapsed>0&&nowElapsed-sinceElapsed>=NO_FIX_WARN_MS
            &&(lastWarnedAt<=0||lastWarnedAt>now||now-lastWarnedAt>=NO_FIX_REPEAT_MS);
    }
    /** A grouped reminder's intent payload: a valid member, 2..MAX_GROUP valid distinct ids, and as many distances (0..10 km) and flags. */
    static boolean groupPayload(String member,String[] ids,long[] metres,boolean[] due){
        if(!RouteRules.identifier(member)||ids==null||metres==null||due==null||ids.length<2||ids.length>MAX_GROUP||metres.length!=ids.length||due.length!=ids.length)return false;
        Set<String> seen=new HashSet<>();
        for(int i=0;i<ids.length;i++)if(!RouteRules.identifier(ids[i])||!seen.add(ids[i])||metres[i]<0||metres[i]>10000)return false;
        return true;
    }
    /** The tags to remove so that at most `keep` reminders remain: the oldest first (post time, then tag for a stable order). */
    static List<String> oldestBeyond(Map<String,Long> shown,int keep){
        if(shown==null||shown.size()<=Math.max(0,keep))return Collections.emptyList();
        List<String> tags=new ArrayList<>(shown.keySet());
        tags.sort((a,b)->{int byTime=Long.compare(shown.get(a),shown.get(b));return byTime!=0?byTime:a.compareTo(b);});
        return new ArrayList<>(tags.subList(0,tags.size()-Math.max(0,keep)));
    }
    static final String TITLE="عميل قريب منك بحاجة إلى زيارة";
    /** Appended to the reminder text when the catalog row says the representative has a follow-up due today on the project. */
    static final String FOLLOWUP_SUFFIX=" ولديه متابعة اليوم";
    /** Title and lines of the grouped reminder (1.4.8): how many projects, then each one with its distance, the closest first. */
    static String groupTitle(int count){return count==2?"عميلان قريبان منك بحاجة إلى زيارة":count>=3&&count<=10?count+" عملاء قريبون منك بحاجة إلى زيارة":count+" عميلًا قريبًا منك بحاجة إلى زيارة";}
    static String groupMessage(List<Target> projects,List<Double> metres){
        if(projects==null||metres==null||projects.size()<2||projects.size()!=metres.size())throw new IllegalArgumentException("Invalid group");
        StringBuilder text=new StringBuilder();
        for(int i=0;i<projects.size();i++){Target target=projects.get(i);double distance=metres.get(i);if(!Double.isFinite(distance))throw new IllegalArgumentException("Invalid distance");
            if(i>0)text.append('\n');text.append("• ").append(target.name).append(" — ").append(Math.max(0L,Math.round(distance))).append(" م");if(target.followupDue)text.append(" (متابعة اليوم)");}
        return text.toString();
    }
    static final class Target {
        final String id,name;final double latitude,longitude;final boolean followupDue;
        Target(String id,String name,double latitude,double longitude){this(id,name,latitude,longitude,false);}
        Target(String id,String name,double latitude,double longitude,boolean followupDue){
            if(!RouteRules.identifier(id)||name==null||name.trim().isEmpty()||name.length()>500||!coordinates(latitude,longitude))throw new IllegalArgumentException("Invalid project");
            this.id=id;this.name=name;this.latitude=latitude;this.longitude=longitude;this.followupDue=followupDue;
        }
    }
    /** The catalog's optional `followupDue`: only a JSON boolean true counts; absent, null, strings, numbers and objects are false. */
    static boolean followupDue(Object value){return Boolean.TRUE.equals(value);}
    private static final class Entry {long first,last;boolean inside;}
    private final Map<String,Entry> entries=new HashMap<>();
    private final Map<String,String> notified=new HashMap<>();
    private String countDay="";private int dayCount;private long lastNotice,lastCaptured,lastElapsed;private boolean changed;
    static boolean coordinates(double lat,double lon){return Double.isFinite(lat)&&Double.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&!(lat==0&&lon==0);}
    static boolean fresh(double latitude,double longitude,float accuracy,long captured,long now,long elapsed,long nowElapsed){
        return coordinates(latitude,longitude)&&Float.isFinite(accuracy)&&accuracy>0&&accuracy<=MAX_ACCURACY
            &&captured>0&&captured<=now&&now-captured<=MAX_FIX_AGE_MS&&elapsed>0&&elapsed<=nowElapsed&&nowElapsed-elapsed<=MAX_FIX_AGE_MS
            &&ContinuousPolicy.inWindow(now)&&ContinuousPolicy.inWindow(captured)&&ContinuousPolicy.date(now).equals(ContinuousPolicy.date(captured));
    }
    static double distance(double a,double b,double c,double d){double x=Math.toRadians(c-a),y=Math.toRadians(d-b);double h=Math.sin(x/2)*Math.sin(x/2)+Math.cos(Math.toRadians(a))*Math.cos(Math.toRadians(c))*Math.sin(y/2)*Math.sin(y/2);return 6371000*2*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));}
    static boolean validLease(int schema,String owner,String role,String scope,String expectedOwner,String expectedScope,long server,long expires,long now){
        return schema==1&&RouteRules.identifier(expectedOwner)&&expectedOwner.equals(owner)&&"rep".equals(role)&&expectedScope!=null&&expectedScope.equals(scope)&&server>0&&ContinuousPolicy.inWindow(server)&&Math.abs(server-now)<=120000&&expires>server&&expires-server<=MAX_CATALOG_MS;
    }
    static boolean freshLease(long expiresElapsed,long receivedElapsed,long serverAt,long nowElapsed,long now){return expiresElapsed>nowElapsed&&nowElapsed>=receivedElapsed&&ContinuousPolicy.inWindow(now)&&ContinuousPolicy.inWindow(serverAt+nowElapsed-receivedElapsed)&&Math.abs(now-(serverAt+nowElapsed-receivedElapsed))<=120000;}
    /** Reminder text for the notification: the rounded distance in metres and the project name. */
    static String message(String name,double metres){return message(name,metres,false);}
    static String message(String name,double metres,boolean followupDue){
        if(name==null||name.trim().isEmpty()||!Double.isFinite(metres))throw new IllegalArgumentException("Invalid reminder");
        return "أنت على بعد "+Math.max(0L,Math.round(metres))+" م من العميل "+name+(followupDue?FOLLOWUP_SUFFIX:"");
    }
    static String projectUrl(String id){return RouteRules.identifier(id)?RouteRules.ORIGIN+"/?proximity_project="+id:null;}
    void restore(String day,int count,long last,Map<String,String> seen){countDay=day;dayCount=Math.max(0,count);lastNotice=Math.max(0,last);notified.clear();notified.putAll(seen);}
    String day(){return countDay;}int count(){return dayCount;}long lastNotice(){return lastNotice;}
    /** True once after a certain exit disarmed a project, so the caller can persist the changed marker set. */
    boolean takeChanged(){boolean value=changed;changed=false;return value;}
    Map<String,String> notices(){return new HashMap<>(notified);}
    void retain(Collection<Target> targets){Set<String> ids=new HashSet<>();for(Target target:targets)ids.add(target.id);entries.keySet().retainAll(ids);}
    void resetEvidence(){entries.clear();lastCaptured=0;lastElapsed=0;}
    boolean confirmed(String id,long captured){Entry entry=entries.get(id);return entry!=null&&entry.inside&&entry.first>0&&entry.last==captured&&captured-entry.first>=DEBOUNCE_MS;}
    boolean canNotify(String id,long now){String day=ContinuousPolicy.date(now);return ContinuousPolicy.inWindow(now)&&!day.equals(notified.get(id))&&(lastNotice==0||now>=lastNotice&&now-lastNotice>=GLOBAL_COOLDOWN_MS);}
    void notified(String id,long now){String day=ContinuousPolicy.date(now);if(!day.equals(countDay)){countDay=day;dayCount=0;notified.entrySet().removeIf(e->!day.equals(e.getValue()));}notified.put(id,day);dayCount++;lastNotice=now;}
    /** The closest eligible target, or null (kept for callers that need one). */
    Target fix(Collection<Target> targets,double latitude,double longitude,float accuracy,long captured,long now,long elapsed,long nowElapsed){List<Target> all=fixAll(targets,latitude,longitude,accuracy,captured,now,elapsed,nowElapsed);return all.isEmpty()?null:all.get(0);}
    /** Every eligible target inside at this fix, the closest first. Calling this does not claim a notification was delivered. */
    List<Target> fixAll(Collection<Target> targets,double latitude,double longitude,float accuracy,long captured,long now,long elapsed,long nowElapsed){
        if(!fresh(latitude,longitude,accuracy,captured,now,elapsed,nowElapsed)||captured<=lastCaptured||elapsed<=lastElapsed)return Collections.emptyList();
        lastCaptured=captured;lastElapsed=elapsed;final Map<Target,Double> eligible=new HashMap<>();
        for(Target target:targets){double metres=distance(latitude,longitude,target.latitude,target.longitude);Entry entry=entries.computeIfAbsent(target.id,key->new Entry());
            if(entry.last>0&&(captured-entry.last>MAX_PAIR_GAP_MS||!ContinuousPolicy.date(captured).equals(ContinuousPolicy.date(entry.last)))){entry.first=0;entry.inside=false;}
            if(metres-accuracy>=EXIT_METRES){entry.first=0;entry.last=captured;entry.inside=false;if(!ONCE_A_DAY&&notified.remove(target.id)!=null)changed=true;continue;}
            if(metres+accuracy>ENTER_METRES){entry.first=0;entry.last=captured;continue;}
            if(entry.first==0)entry.first=captured;
            entry.last=captured;
            if(captured-entry.first>=DEBOUNCE_MS){entry.inside=true;if(canNotify(target.id,now))eligible.put(target,metres);}
        }List<Target> ordered=new ArrayList<>(eligible.keySet());ordered.sort(Comparator.comparingDouble(eligible::get));return ordered;
    }
    ProximityRules(){}
}
