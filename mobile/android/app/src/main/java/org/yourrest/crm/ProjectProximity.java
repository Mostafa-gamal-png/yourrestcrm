package org.yourrest.crm;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.Location;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;

/** Reuses the consented route service. Never starts GPS, grants permissions, or writes CRM records.
 *  1.4.10 (owner 2026-12-02): reminders post on a new high-importance channel (sound and a banner); a posted reminder stays until the
 *  representative opens or dismisses it, and is removed by the app only at sign-out or when another account signs in (or, to keep new
 *  reminders arriving, the oldest beyond MAX_VISIBLE_REMINDERS); a grouped reminder opens the list of exactly its projects; ten minutes
 *  without a precise fix in the working window warn once. */
final class ProjectProximity {
    static final String ACTION="org.yourrest.crm.OPEN_NEARBY_PROJECT",GROUP_ACTION="org.yourrest.crm.OPEN_NEARBY_PROJECTS",PROJECT="proximityProject",MEMBER="proximityMember";
    static final String GROUP_PROJECTS="proximityProjects",GROUP_METRES="proximityMetres",GROUP_DUE="proximityDue",GROUP_AT="proximityAt";
    /** 1.4.10: the high-importance channel. Android never raises an existing channel's importance, so the 1.4.9 channel is deleted. */
    static final String CHANNEL="nearby-alerts",OLD_CHANNEL="nearby-projects";
    private static final String TAG="gsco-nearby:",GROUP_TAG="gsco-nearby:group",NO_FIX_TAG="gsco-nearby-nofix";
    private static final String SHOWN_KEY="meta:shownMember",WARNED_KEY="meta:noFixWarnedAt";
    private static ProjectProximity instance;
    static synchronized ProjectProximity get(Context context){if(instance==null)instance=new ProjectProximity(context.getApplicationContext());return instance;}
    private final Context context;private final NotificationManager notifications;private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();private final ProximityApi api=new ProximityApi();
    private final android.os.Handler retryHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private ProximityRules rules=new ProximityRules();private List<ProximityRules.Target> targets=Collections.emptyList();
    private String member="",scope="";private long generation,expiresElapsed,refreshElapsed,serverAt,receivedElapsed,lastAttempt;
    private boolean fetching;private Location latest;private int catalogSize;
    /** The no-precise-fix watch: elapsed time it started (0 = not watching), of the last precise fix, and whether this episode warned. */
    private long watchSinceElapsed,lastPreciseElapsed;private boolean warnedEpisode;private final LinkedHashSet<String> pendingCandidates=new LinkedHashSet<>();private Runnable candidateRetry;
    private ProjectProximity(Context context){this.context=context;notifications=context.getSystemService(NotificationManager.class);prefs=context.getSharedPreferences("projectProximity",0);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"تنبيهات العملاء القريبين",NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("تنبيه بصوت وشريط ظاهر عند الاقتراب لمسافة كيلومتر من أحد عملائك ممن لم تُسجَّل لهم زيارة منذ 60 يومًا أو أكثر، مرة واحدة في اليوم لكل عميل، من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);channel.enableVibration(true);notifications.createNotificationChannel(channel);
        try{notifications.deleteNotificationChannel(OLD_CHANNEL);}catch(RuntimeException unavailable){/* The old channel may never have existed. */}
        // 1.4.10: a process restart no longer removes displayed reminders; opening one re-checks the project with the server.
    }
    private boolean granted(){return RouteLocationService.current!=null&&context.getSharedPreferences("native",0).getBoolean("continuousConsentV1",false)&&context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED&&ContinuousRouteTracker.backgroundGranted(context)&&(Build.VERSION.SDK_INT<33||context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED);}
    synchronized void authorize(String owner,String regionScope,java.util.function.BooleanSupplier stillAuthorized){
        if(stillAuthorized.getAsBoolean()&&granted())authorize(owner,regionScope);
    }
    synchronized void authorize(String owner,String regionScope){
        if(!RouteRules.identifier(owner)){clear();return;}
        if(!owner.equals(member)||!regionScope.equals(scope)){
            // Another account's reminders go at once, also when the account changed while the process was gone (SHOWN_KEY).
            String shown=prefs.getString(SHOWN_KEY,"");
            if((!member.isEmpty()&&!owner.equals(member))||(!shown.isEmpty()&&!shown.equals(rateKey(owner)))){cancelNotifications();prefs.edit().remove(SHOWN_KEY).apply();}
            if(!owner.equals(member)){watchSinceElapsed=0;lastPreciseElapsed=0;warnedEpisode=false;catalogSize=0;}
            generation++;dropPendingCandidate();targets=Collections.emptyList();latest=null;expiresElapsed=0;refreshElapsed=0;fetching=false;member=owner;scope=regionScope;rules=new ProximityRules();
            try{JSONObject record=new JSONObject(prefs.getString(rateKey(owner),"{}")),json=record.optJSONObject("notices");Map<String,String> saved=new HashMap<>();if(json!=null){Iterator<String> keys=json.keys();while(keys.hasNext()&&saved.size()<ProximityRules.MAX_TARGETS){String key=keys.next();if(RouteRules.identifier(key))saved.put(key,json.getString(key));}}rules.restore(record.optString("day",""),record.optInt("count",0),record.optLong("last",0),saved);}catch(Exception invalid){/* Invalid local rate metadata never grants project access. */}

        }
        refresh(false,null);
    }
    synchronized void tick(){
        if(!granted()){clear();return;}
        if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){dropPendingCandidate();targets=Collections.emptyList();latest=null;expiresElapsed=0;rules.resetEvidence();watchSinceElapsed=0;return;}
        if(!catalogFresh()){dropPendingCandidate();targets=Collections.emptyList();rules.resetEvidence();}
        watchPreciseFixes(System.currentTimeMillis(),SystemClock.elapsedRealtime());
        refresh(false,null);
    }
    /** Drops the authorization and evidence, never the reminders already shown (1.4.10). */
    synchronized void clear(){generation++;dropPendingCandidate();member="";scope="";targets=Collections.emptyList();latest=null;expiresElapsed=0;refreshElapsed=0;fetching=false;rules=new ProximityRules();watchSinceElapsed=0;catalogSize=0;}
    /** Sign-out or another account: the only cases that remove the reminders still showing. */
    synchronized void signOut(){clear();lastPreciseElapsed=0;warnedEpisode=false;cancelNotifications();prefs.edit().remove(SHOWN_KEY).apply();}
    synchronized void suspend(){dropPendingCandidate();targets=Collections.emptyList();latest=null;expiresElapsed=0;refreshElapsed=0;generation++;fetching=false;rules.resetEvidence();watchSinceElapsed=0;}
    /** 1.4.10 (owner 2026-12-02): ten minutes in the working window without a fix precise enough for reminders warn the representative
     *  once; the next warning needs a precise fix first and NO_FIX_REPEAT_MS since the last one (kept across process restarts). */
    private void watchPreciseFixes(long now,long elapsed){
        if(member.isEmpty()||catalogSize==0)return;
        if(watchSinceElapsed==0){watchSinceElapsed=elapsed;return;}
        long last;try{last=Long.parseLong(prefs.getString(WARNED_KEY,"0"));}catch(NumberFormatException invalid){last=0;}
        if(!ProximityRules.warnNoFix(elapsed,Math.max(watchSinceElapsed,lastPreciseElapsed),warnedEpisode,now,last))return;
        warnedEpisode=true;prefs.edit().putString(WARNED_KEY,Long.toString(now)).apply();
        if(!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        PendingIntent open=PendingIntent.getActivity(context,2,new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification notice=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(ProximityRules.NO_FIX_TITLE).setContentText(ProximityRules.NO_FIX_TEXT).setStyle(new Notification.BigTextStyle().bigText(ProximityRules.NO_FIX_TEXT)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE).build();
        notifications.notify(NO_FIX_TAG,1,notice);
    }
    private boolean catalogFresh(){long elapsed=SystemClock.elapsedRealtime();return ProximityRules.freshLease(expiresElapsed,receivedElapsed,serverAt,elapsed,System.currentTimeMillis());}
    synchronized void onFix(Location location){
        if(!granted()||!ContinuousPolicy.inWindow(System.currentTimeMillis())){suspend();return;}
        long now=System.currentTimeMillis(),elapsed=SystemClock.elapsedRealtime(),capturedElapsed=location.getElapsedRealtimeNanos()/1000000;
        if(location.isFromMockProvider()||!location.hasAccuracy()||!ProximityRules.fresh(location.getLatitude(),location.getLongitude(),location.getAccuracy(),location.getTime(),now,capturedElapsed,elapsed))return;
        if(latest!=null&&capturedElapsed<=latest.getElapsedRealtimeNanos()/1000000)return;
        latest=new Location(location);
        // A precise fix ends the no-fix episode; its warning goes, it is not a project reminder.
        lastPreciseElapsed=Math.max(lastPreciseElapsed,capturedElapsed);if(warnedEpisode){warnedEpisode=false;notifications.cancel(NO_FIX_TAG,1);}
        if(!catalogFresh()){dropPendingCandidate();targets=Collections.emptyList();rules.resetEvidence();refresh(false,null);return;}
        List<ProximityRules.Target> candidates=rules.fixAll(targets,location.getLatitude(),location.getLongitude(),location.getAccuracy(),location.getTime(),now,capturedElapsed,elapsed);
        // A certain exit re-arms the project for its next entry; keep that state across process restarts.
        if(rules.takeChanged()&&!member.isEmpty())saveLimits(now,false);
        // Recheck the projects and identity against the server immediately before each reminder.
        if(!candidates.isEmpty()){List<String> ids=new ArrayList<>();for(ProximityRules.Target target:candidates)ids.add(target.id);refresh(true,ids);}else refresh(false,null);
    }
    private void dropPendingCandidate(){pendingCandidates.clear();if(candidateRetry!=null){retryHandler.removeCallbacks(candidateRetry);candidateRetry=null;}}
    private void retryPendingCandidate(long delay){
        if(candidateRetry!=null)return;
        final long expected=generation;
        candidateRetry=new Runnable(){public void run(){synchronized(ProjectProximity.this){
            if(candidateRetry!=this)return;candidateRetry=null;
            if(expected!=generation){dropPendingCandidate();return;}
            refresh(true,null);
        }}};
        retryHandler.postDelayed(candidateRetry,Math.max(1,delay));
    }
    private synchronized void refresh(boolean force,Collection<String> candidates){
        long elapsed=SystemClock.elapsedRealtime();
        if(member.isEmpty()||!granted()||!ContinuousPolicy.inWindow(System.currentTimeMillis())){dropPendingCandidate();return;}
        if(candidates!=null)pendingCandidates.addAll(candidates);
        if(fetching)return;
        final long checkedAt=System.currentTimeMillis();pendingCandidates.removeIf(id->currentCandidate(id,checkedAt,elapsed)==null);
        if(pendingCandidates.isEmpty())dropPendingCandidate();
        if(force&&pendingCandidates.isEmpty())return;
        if(!pendingCandidates.isEmpty())force=true;
        if(!force&&elapsed<refreshElapsed)return;
        if(elapsed-lastAttempt<15000){if(!pendingCandidates.isEmpty())retryPendingCandidate(15000-(elapsed-lastAttempt));return;}
        final List<String> requestedCandidates=new ArrayList<>(pendingCandidates);dropPendingCandidate();
        fetching=true;lastAttempt=elapsed;final long expected=generation;final String owner=member,region=scope;final long requestedElapsed=elapsed;
        worker.execute(()->{try{JSONObject response=api.catalog();synchronized(ProjectProximity.this){if(expected!=generation||!owner.equals(member)||!region.equals(scope))return;accept(response,owner,region,requestedElapsed);if(!requestedCandidates.isEmpty()){
                // Projects confirmed while this request ran join the same reminder instead of waiting out the cooldown.
                List<String> all=new ArrayList<>(requestedCandidates);for(String id:pendingCandidates)if(!all.contains(id))all.add(id);dropPendingCandidate();notifyCandidates(all);}}}
            catch(Exception failure){synchronized(ProjectProximity.this){if(expected==generation){dropPendingCandidate();targets=Collections.emptyList();expiresElapsed=0;rules.resetEvidence();refreshElapsed=SystemClock.elapsedRealtime()+30000;if(failure instanceof RouteApi.Failure&&(((RouteApi.Failure)failure).status==401||((RouteApi.Failure)failure).status==403))clear();}}}
            finally{synchronized(ProjectProximity.this){if(expected==generation){fetching=false;
                // A candidate confirmed during this request needs its own subsequent server recheck.
                if(!pendingCandidates.isEmpty())refresh(true,null);
            }}}});
    }
    private void accept(JSONObject json,String owner,String region,long requestedElapsed)throws Exception{
        long now=System.currentTimeMillis(),elapsed=SystemClock.elapsedRealtime(),server=RouteRules.millis(json.getString("serverTime")),expires=RouteRules.millis(json.getString("expiresAt"));
        if(!ProximityRules.validLease(json.getInt("schemaVersion"),json.getString("memberId"),json.getString("memberRole"),json.getString("regionScope"),owner,region,server,expires,now))throw new IllegalArgumentException("Invalid catalog identity or lease");
        JSONArray rows=json.getJSONArray("projects");if(rows.length()>ProximityRules.MAX_TARGETS||json.optBoolean("truncated",false))throw new IllegalArgumentException("Incomplete catalog");
        List<ProximityRules.Target> parsed=new ArrayList<>();Set<String> ids=new HashSet<>();
        for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);if(!(row.get("latitude") instanceof Number)||!(row.get("longitude") instanceof Number))throw new IllegalArgumentException("Invalid coordinate");ProximityRules.Target target=new ProximityRules.Target(row.getString("id"),row.getString("name"),row.getDouble("latitude"),row.getDouble("longitude"),ProximityRules.followupDue(row.opt("followupDue")));if(!ids.add(target.id))throw new IllegalArgumentException("Duplicate target");parsed.add(target);}
        // 1.4.10: a project leaving the catalog keeps its displayed reminder; opening it re-checks the project with the server.
        for(ProximityRules.Target prior:targets){for(ProximityRules.Target current:parsed)if(prior.id.equals(current.id)&&(prior.latitude!=current.latitude||prior.longitude!=current.longitude))rules.resetEvidence();}
        targets=parsed;catalogSize=parsed.size();rules.retain(targets);serverAt=server;receivedElapsed=requestedElapsed;expiresElapsed=requestedElapsed+(expires-server);refreshElapsed=requestedElapsed+ProximityRules.REFRESH_MS;
    }
    private ProximityRules.Target currentCandidate(String id,long now,long elapsed){
        if(!catalogFresh()||!granted()||latest==null||!rules.canNotify(id,now))return null;
        if(!ProximityRules.fresh(latest.getLatitude(),latest.getLongitude(),latest.getAccuracy(),latest.getTime(),now,latest.getElapsedRealtimeNanos()/1000000,elapsed))return null;
        ProximityRules.Target target=null;for(ProximityRules.Target value:targets)if(value.id.equals(id)){target=value;break;}
        return target!=null&&rules.confirmed(id,latest.getTime())&&ProximityRules.distance(latest.getLatitude(),latest.getLongitude(),target.latitude,target.longitude)+latest.getAccuracy()<=ProximityRules.ENTER_METRES?target:null;
    }
    /** 1.4.8: one project is reminded as before; two or more confirmed at the same time share one notification.
     *  1.4.10: the shared notification opens the list of exactly its projects (ids, distances and follow-up flags travel in the intent). */
    private void notifyCandidates(List<String> ids){
        long now=System.currentTimeMillis(),elapsed=SystemClock.elapsedRealtime();
        List<ProximityRules.Target> found=new ArrayList<>();
        for(String id:ids){ProximityRules.Target target=currentCandidate(id,now,elapsed);if(target!=null&&!found.contains(target))found.add(target);}
        if(found.isEmpty()||!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        NotificationChannel channel=notifications.getNotificationChannel(CHANNEL);if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        final Location at=latest;
        found.sort(Comparator.comparingDouble(t->ProximityRules.distance(at.getLatitude(),at.getLongitude(),t.latitude,t.longitude)));
        List<Double> metres=new ArrayList<>();for(ProximityRules.Target target:found)metres.add(ProximityRules.distance(at.getLatitude(),at.getLongitude(),target.latitude,target.longitude));
        final boolean group=found.size()>1;
        String[] groupIds=new String[found.size()];long[] groupMetres=new long[found.size()];boolean[] groupDue=new boolean[found.size()];
        for(int i=0;i<found.size();i++){groupIds[i]=found.get(i).id;groupMetres[i]=Math.max(0L,Math.round(metres.get(i)));groupDue[i]=found.get(i).followupDue;}
        Intent intent=group
            ?new Intent(context,MainActivity.class).setAction(GROUP_ACTION).setData(Uri.parse("gsco://nearby-group/"+member+"/"+now)).putExtra(MEMBER,member).putExtra(GROUP_PROJECTS,groupIds).putExtra(GROUP_METRES,groupMetres).putExtra(GROUP_DUE,groupDue).putExtra(GROUP_AT,now).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP)
            :new Intent(context,MainActivity.class).setAction(ACTION).setData(Uri.parse("gsco://nearby/"+found.get(0).id+"/"+member)).putExtra(PROJECT,found.get(0).id).putExtra(MEMBER,member).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,group?1:0,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        final String title=group?ProximityRules.groupTitle(found.size()):ProximityRules.TITLE;
        final String reminder=group?ProximityRules.groupMessage(found,metres):ProximityRules.message(found.get(0).name,metres.get(0),found.get(0).followupDue);
        final String summary=group?"أقربهم: "+found.get(0).name+" — "+Math.max(0L,Math.round(metres.get(0)))+" م":reminder;
        Notification hidden=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle("يورست").setContentText(group?"تذكير بعملاء قريبين":"تذكير بعميل قريب").build();
        Notification notice=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(title).setContentText(summary).setStyle(new Notification.BigTextStyle().bigText(reminder)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(false).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden).setWhen(now).setShowWhen(true).build();
        // Commit the rate-limit before posting; a process crash cannot create repeated alerts.
        for(ProximityRules.Target target:found)rules.notified(target.id,now);
        if(!saveLimits(now,true))return;
        prefs.edit().putString(SHOWN_KEY,rateKey(member)).apply();
        // A new entry always alerts: replace any reminder of the same projects that is still showing.
        for(ProximityRules.Target target:found)notifications.cancel(TAG+target.id,1);
        makeRoom();
        // Each group keeps its own tag, so a later group never removes an earlier one the representative has not read yet.
        if(group)notifications.notify(GROUP_TAG+":"+now,1,notice);else notifications.notify(TAG+found.get(0).id,1,notice);
    }
    /** Bounded account-scoped IDs/counters only; no coordinates/names/session material survives logout.
     *  `durable` waits for the disk before returning (used before posting a reminder); the exit marker is saved asynchronously off the location callback. */
    private boolean saveLimits(long now,boolean durable){
        try{JSONObject record=new JSONObject().put("notices",new JSONObject(rules.notices())).put("day",rules.day()).put("count",rules.count()).put("last",rules.lastNotice());
            SharedPreferences.Editor edit=prefs.edit();String key=rateKey(member);int retained=0;
            for(Map.Entry<String,?> entry:prefs.getAll().entrySet()){
                if(entry.getKey().startsWith("meta:"))continue;
                if(!entry.getKey().startsWith("limits:")){edit.remove(entry.getKey());continue;}
                try{JSONObject prior=new JSONObject(String.valueOf(entry.getValue()));if(now-prior.optLong("last",0)>172800000||++retained>63&&!entry.getKey().equals(key))edit.remove(entry.getKey());}catch(Exception invalid){edit.remove(entry.getKey());}
            }
            edit.putString(key,record.toString());if(durable)return edit.commit();edit.apply();return true;
        }catch(Exception storageFailure){return false;}
    }
    private static String rateKey(String owner){try{byte[] bytes=java.security.MessageDigest.getInstance("SHA-256").digest(owner.getBytes(java.nio.charset.StandardCharsets.UTF_8));StringBuilder value=new StringBuilder("limits:");for(byte b:bytes)value.append(String.format(java.util.Locale.ROOT,"%02x",b&255));return value.toString();}catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}}
    /** Sign-out or another account only (and the no-fix warning with them). */
    private void cancelNotifications(){for(StatusBarNotification notice:notifications.getActiveNotifications())if(notice.getTag()!=null&&notice.getTag().startsWith(TAG))notifications.cancel(notice.getTag(),notice.getId());notifications.cancel(NO_FIX_TAG,1);}
    /** Android drops a package's new notifications beyond about fifty; the oldest nearby reminders give way to a new one. */
    private void makeRoom(){
        Map<String,Long> shown=new HashMap<>();Map<String,Integer> ids=new HashMap<>();
        for(StatusBarNotification notice:notifications.getActiveNotifications())if(notice.getTag()!=null&&notice.getTag().startsWith(TAG)){shown.put(notice.getTag(),notice.getPostTime());ids.put(notice.getTag(),notice.getId());}
        for(String tag:ProximityRules.oldestBeyond(shown,ProximityRules.MAX_VISIBLE_REMINDERS-1))notifications.cancel(tag,ids.get(tag));
    }
    /** A 1.4.8/1.4.9 grouped reminder (no project list in it) still opens the project map. */
    static String groupUrl(Intent intent){if(intent==null||!GROUP_ACTION.equals(intent.getAction())||intent.getStringArrayExtra(GROUP_PROJECTS)!=null)return null;String owner=intent.getStringExtra(MEMBER);return RouteRules.identifier(owner)?RouteRules.ORIGIN+"/#map":null;}
    /** 1.4.10: the page's detail for a tapped grouped reminder: the member, when it was posted, and its projects in order. Null if malformed. */
    static JSONObject groupDetail(Intent intent){
        if(intent==null||!GROUP_ACTION.equals(intent.getAction()))return null;
        String owner=intent.getStringExtra(MEMBER);String[] ids=intent.getStringArrayExtra(GROUP_PROJECTS);long[] metres=intent.getLongArrayExtra(GROUP_METRES);boolean[] due=intent.getBooleanArrayExtra(GROUP_DUE);
        if(!ProximityRules.groupPayload(owner,ids,metres,due))return null;
        try{JSONArray projects=new JSONArray();for(int i=0;i<ids.length;i++)projects.put(new JSONObject().put("id",ids[i]).put("metres",metres[i]).put("followupDue",due[i]));
            return new JSONObject().put("memberId",owner).put("at",Math.max(0L,intent.getLongExtra(GROUP_AT,0L))).put("projects",projects);}
        catch(Exception invalid){return null;}
    }
    static String intentUrl(Intent intent){if(intent==null||!ACTION.equals(intent.getAction()))return null;String id=intent.getStringExtra(PROJECT),owner=intent.getStringExtra(MEMBER);return RouteRules.identifier(id)&&RouteRules.identifier(owner)?ProximityRules.projectUrl(id)+"&proximity_member="+owner:null;}
}
