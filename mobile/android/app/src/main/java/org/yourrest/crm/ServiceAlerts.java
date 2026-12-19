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

/** Phone alerts for service requests waiting for the signed-in member. Polls the authenticated feed when the app opens and, for a
 * representative whose tracking service runs, every ten minutes inside the work window; one notification per request, renewed when
 * the request is handed over again, removed when it is opened on the web or leaves the feed. Stores only request ids and stamps
 * per account; never the texts. A session, role or network failure changes nothing on screen except that 401/403 clears the state. */
final class ServiceAlerts {
    interface Fetcher { JSONObject fetch() throws Exception; }
    static final String CHANNEL="service-requests",TAG="gsco-service:",ACTION="org.yourrest.crm.OPEN_SERVICE_REQUEST",REQUEST="serviceRequest";
    private static ServiceAlerts instance;
    static synchronized ServiceAlerts get(Context context){if(instance==null)instance=new ServiceAlerts(context.getApplicationContext(),new ServiceAlertsApi());return instance;}
    private final Context context;private final Fetcher fetcher;private final NotificationManager notifications;private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(runnable->{Thread thread=new Thread(runnable,"gsco-service-alerts");thread.setDaemon(true);return thread;});private final Handler main=new Handler(Looper.getMainLooper());
    private final AtomicBoolean polling=new AtomicBoolean();
    private volatile long lastPoll;
    ServiceAlerts(Context context,Fetcher fetcher){
        this.context=context;this.fetcher=fetcher;notifications=context.getSystemService(NotificationManager.class);prefs=context.getSharedPreferences("service-alerts-v1",Context.MODE_PRIVATE);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"طلبات خدمة العملاء",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("تنبيه بطلب من خدمة العملاء ينتظر إجراءك: اعتماد أو تكليف أو تفويض أو أول تواصل مع العميل");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notifications.createNotificationChannel(channel);
    }
    /** Opening or returning to the app always asks once (the server decides what the account may see). */
    void pollNow(){start(null);}
    /** Background cadence from the tracking service: only inside the work window and only every ten minutes. */
    void pollIfDue(long now){if(ContinuousPolicy.inWindow(now)&&ServiceAlertRules.due(now,lastPoll))start(null);}
    /** 1.4.9: the background check (AlertCheckJob) with the same cadence; `done` runs on the main thread once the answer is applied. */
    void pollInBackground(long now,Runnable done){if(ContinuousPolicy.inWindow(now)&&ServiceAlertRules.due(now,lastPoll))start(done);else main.post(done);}
    private void start(Runnable done){
        if(!polling.compareAndSet(false,true)){if(done!=null)main.post(done);return;}
        worker.execute(()->{
            try{
                JSONObject json=fetcher.fetch();
                ServiceAlertRules.Feed feed=ServiceAlertFeed.parse(json);
                main.post(()->apply(feed));
            }catch(RouteApi.Failure denied){
                // 401/403: no session or no access; anything shown belongs to a session that no longer exists.
                if(denied.status==401||denied.status==403)main.post(this::clearAll);
            }catch(Exception ignored){
                // Network or shape failure: keep what is shown, try again at the next cadence.
            }finally{lastPoll=System.currentTimeMillis();polling.set(false);if(done!=null)main.post(done);}
        });
    }
    /** Runs on the main thread. */
    private void apply(ServiceAlertRules.Feed feed){
        String owner=prefs.getString("member","");
        Map<String,String> remembered=owner.equals(feed.memberId)?load():Collections.emptyMap();
        if(!owner.isEmpty()&&!owner.equals(feed.memberId))for(String id:load().keySet())notifications.cancel(TAG+id,2);
        ServiceAlertRules.Decision decision=ServiceAlertRules.decide(remembered,feed.alerts);
        for(String id:decision.cancel)notifications.cancel(TAG+id,2);
        save(feed.memberId,decision.remembered);
        for(ServiceAlertRules.Alert alert:decision.notify)notify(alert);
    }
    private void notify(ServiceAlertRules.Alert alert){
        if(!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        NotificationChannel channel=notifications.getNotificationChannel(CHANNEL);if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        String url=ServiceAlertRules.requestUrl(alert.id);if(url==null)return;
        Intent intent=new Intent(context,MainActivity.class).setAction(ACTION).setData(Uri.parse("gsco://service-request/"+alert.id)).putExtra(REQUEST,alert.id).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,alert.id.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        String text=ServiceAlertRules.message(alert);
        Notification hidden=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle("يورست").setContentText("طلب خدمة ينتظرك").build();
        Notification notice=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(ServiceAlertRules.TITLE).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden).build();
        notifications.cancel(TAG+alert.id,2);
        notifications.notify(TAG+alert.id,2,notice);
    }
    private void clearAll(){for(String id:load().keySet())notifications.cancel(TAG+id,2);prefs.edit().clear().apply();}
    /** Sign-out from the web: the same removal, so nothing of the previous account stays visible. */
    void logout(){main.post(this::clearAll);}
    private Map<String,String> load(){
        Map<String,String> out=new LinkedHashMap<>();
        try{JSONObject saved=new JSONObject(prefs.getString("remembered","{}"));java.util.Iterator<String> keys=saved.keys();while(keys.hasNext()){String key=keys.next();if(RouteRules.identifier(key))out.put(key,saved.optString(key,""));}}catch(Exception ignored){}
        return out;
    }
    private void save(String member,Map<String,String> remembered){
        prefs.edit().putString("member",member).putString("remembered",new JSONObject(remembered).toString()).apply();
    }
    /** The page a tapped notification opens; null for any other intent. */
    static String intentUrl(Intent intent){if(intent==null||!ACTION.equals(intent.getAction()))return null;return ServiceAlertRules.requestUrl(intent.getStringExtra(REQUEST));}
    static String intentRequest(Intent intent){String id=intent==null||!ACTION.equals(intent.getAction())?null:intent.getStringExtra(REQUEST);return RouteRules.identifier(id)?id:null;}
}
