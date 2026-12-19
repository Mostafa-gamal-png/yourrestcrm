package org.yourrest.crm;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Phone alerts for customer complaints waiting for the signed-in member (owner 2026-11-15, Android 1.4.9): the review by the
 * customer-service manager, the assignment by the sales manager, the delegation by the supervisor, the contact and the resolution by
 * the holder, the closure by the registrar. Polls the authenticated feed when the app opens, every ten minutes from the tracking
 * service and from the background check (AlertCheckJob), always inside the work window for the background. One notification per
 * complaint, the high ones prefixed «أهمية عالية»; renewed when its step starts again, removed when the holder opens it or it no
 * longer waits for the member. Tapping it opens the complaint. Stores only complaint ids and stamps per account, never the texts. */
final class ComplaintAlerts {
    interface Fetcher { JSONObject fetch() throws Exception; }
    static final String CHANNEL="complaints",TAG="gsco-complaint:",ACTION="org.yourrest.crm.OPEN_COMPLAINT",COMPLAINT="complaint",PREFS="complaint-alerts-v1";
    private static final int NOTIFICATION_ID=4;
    private static ComplaintAlerts instance;
    static synchronized ComplaintAlerts get(Context context){if(instance==null)instance=new ComplaintAlerts(context.getApplicationContext(),new ComplaintAlertsApi());return instance;}
    private final Context context;private final Fetcher fetcher;private final NotificationManager notifications;private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(runnable->{Thread thread=new Thread(runnable,"gsco-complaint-alerts");thread.setDaemon(true);return thread;});private final Handler main=new Handler(Looper.getMainLooper());
    private final AtomicBoolean polling=new AtomicBoolean();
    /** Bumped by a sign-out: a poll that started before it never applies its answer afterwards. */
    private final AtomicInteger generation=new AtomicInteger();
    private volatile long lastPoll;
    ComplaintAlerts(Context context,Fetcher fetcher){
        this.context=context;this.fetcher=fetcher;notifications=context.getSystemService(NotificationManager.class);prefs=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"شكاوى العملاء",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("تنبيه بشكوى عميل تنتظر إجراءك: مراجعة أو تكليف أو تفويض أو تواصل مع العميل أو تسجيل الحل أو تأكيد الإغلاق");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notifications.createNotificationChannel(channel);
    }
    /** Opening or returning to the app always asks once (the server decides what the account may see). */
    void pollNow(){start(null);}
    /** Background cadence from the tracking service: only inside the work window and only every ten minutes. */
    void pollIfDue(long now){if(ContinuousPolicy.inWindow(now)&&ComplaintAlertRules.due(now,lastPoll))start(null);}
    /** The background check: the same cadence; `done` runs on the main thread once the answer (or nothing) has been applied. */
    void pollInBackground(long now,Runnable done){if(ContinuousPolicy.inWindow(now)&&ComplaintAlertRules.due(now,lastPoll))start(done);else main.post(done);}
    private void start(Runnable done){
        if(!polling.compareAndSet(false,true)){if(done!=null)main.post(done);return;}
        final int started=generation.get();
        worker.execute(()->{
            try{
                ComplaintAlertRules.Feed feed=ComplaintAlertFeed.parse(fetcher.fetch());
                main.post(()->{if(started==generation.get())apply(feed);});
            }catch(RouteApi.Failure denied){
                // 401/403: no session or no access; anything shown belongs to a session that no longer applies.
                if(denied.status==401||denied.status==403)main.post(()->{if(started==generation.get())clearAll();});
                // 404: the complaints are hidden from this account; take the notifications down but keep what was shown.
                else if(denied.status==404)main.post(()->{if(started==generation.get())cancelShown();});
            }catch(Exception ignored){
                // Network or shape failure: keep what is shown, try again at the next cadence.
            }finally{lastPoll=System.currentTimeMillis();polling.set(false);if(done!=null)main.post(done);}
        });
    }
    /** Runs on the main thread. */
    private void apply(ComplaintAlertRules.Feed feed){
        String owner=prefs.getString("member","");
        Map<String,String> remembered=owner.equals(feed.memberId)?load():Collections.emptyMap();
        if(!owner.isEmpty()&&!owner.equals(feed.memberId))for(String id:load().keySet())notifications.cancel(TAG+id,NOTIFICATION_ID);
        ComplaintAlertRules.Decision decision=ComplaintAlertRules.decide(remembered,feed.alerts);
        for(String id:decision.cancel)notifications.cancel(TAG+id,NOTIFICATION_ID);
        save(feed.memberId,decision.remembered);
        for(ComplaintAlertRules.Alert alert:decision.notify)notify(alert);
    }
    private void notify(ComplaintAlertRules.Alert alert){
        if(!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        NotificationChannel channel=notifications.getNotificationChannel(CHANNEL);if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        String url=ComplaintAlertRules.complaintUrl(alert.id);if(url==null)return;
        Intent intent=new Intent(context,MainActivity.class).setAction(ACTION).setData(Uri.parse("gsco://complaint/"+alert.id)).putExtra(COMPLAINT,alert.id).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,alert.id.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        String text=ComplaintAlertRules.message(alert);
        Notification hidden=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle("يورست").setContentText(ComplaintAlertRules.TITLE).build();
        Notification notice=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(ComplaintAlertRules.TITLE).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden).build();
        notifications.cancel(TAG+alert.id,NOTIFICATION_ID);
        notifications.notify(TAG+alert.id,NOTIFICATION_ID,notice);
    }
    private void cancelShown(){for(String id:load().keySet())notifications.cancel(TAG+id,NOTIFICATION_ID);}
    private void clearAll(){cancelShown();prefs.edit().clear().apply();}
    /** Sign-out from the web: the same removal, so nothing of the previous account stays visible. */
    void logout(){generation.incrementAndGet();main.post(this::clearAll);}
    private Map<String,String> load(){
        Map<String,String> out=new LinkedHashMap<>();
        try{JSONObject saved=new JSONObject(prefs.getString("remembered","{}"));java.util.Iterator<String> keys=saved.keys();while(keys.hasNext()){String key=keys.next();if(RouteRules.identifier(key))out.put(key,saved.optString(key,""));}}catch(Exception ignored){}
        return out;
    }
    private void save(String member,Map<String,String> remembered){
        prefs.edit().putString("member",member).putString("remembered",new JSONObject(remembered).toString()).apply();
    }
    /** The page a tapped notification opens on a cold start; null for any other intent. */
    static String intentUrl(Intent intent){if(intent==null||!ACTION.equals(intent.getAction()))return null;return ComplaintAlertRules.complaintUrl(intent.getStringExtra(COMPLAINT));}
    /** The complaint a tapped notification names while the app runs; null for any other intent. */
    static String intentComplaint(Intent intent){String id=intent==null||!ACTION.equals(intent.getAction())?null:intent.getStringExtra(COMPLAINT);return RouteRules.identifier(id)?id:null;}
}
