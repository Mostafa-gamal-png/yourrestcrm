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

/** Phone notification of the supervisor's notes on the signed-in member's own work (web 2.13.66). Polls the authenticated feed when
 * the app opens and, for a representative whose tracking service runs, every ten minutes inside the work window, exactly like the
 * service-request alerts. One notification per note; renewed when the note is edited; removed once it is read with «قرأت» on the
 * web. Tapping it opens the home page, where the notes card waits. Stores only note ids and stamps per account, never the texts. */
final class ReviewAlerts {
    interface Fetcher { JSONObject fetch() throws Exception; }
    static final String CHANNEL="supervisor-notes",TAG="gsco-note:",ACTION="org.yourrest.crm.OPEN_SUPERVISOR_NOTES";
    private static final int NOTIFICATION_ID=3;
    private static ReviewAlerts instance;
    static synchronized ReviewAlerts get(Context context){if(instance==null)instance=new ReviewAlerts(context.getApplicationContext(),new ReviewAlertsApi());return instance;}
    private final Context context;private final Fetcher fetcher;private final NotificationManager notifications;private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(runnable->{Thread thread=new Thread(runnable,"gsco-review-alerts");thread.setDaemon(true);return thread;});private final Handler main=new Handler(Looper.getMainLooper());
    private final AtomicBoolean polling=new AtomicBoolean();
    /** Bumped by a sign-out: a poll that started before it never applies its answer afterwards. */
    private final AtomicInteger generation=new AtomicInteger();
    private volatile long lastPoll;
    ReviewAlerts(Context context,Fetcher fetcher){
        this.context=context;this.fetcher=fetcher;notifications=context.getSystemService(NotificationManager.class);prefs=context.getSharedPreferences("review-alerts-v1",Context.MODE_PRIVATE);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"ملاحظات المشرف",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("تنبيه بنتيجة وإجراء كتبهم المشرف على زيارة أو متابعة أو على يومك، حتى تضغط «قرأت»");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notifications.createNotificationChannel(channel);
    }
    /** Opening or returning to the app always asks once (the server decides what the account may see). */
    void pollNow(){start(null);}
    /** Background cadence from the tracking service: only inside the work window and only every ten minutes. */
    void pollIfDue(long now){if(ContinuousPolicy.inWindow(now)&&ReviewAlertRules.due(now,lastPoll))start(null);}
    /** 1.4.9: the background check (AlertCheckJob) with the same cadence; `done` runs on the main thread once the answer is applied. */
    void pollInBackground(long now,Runnable done){if(ContinuousPolicy.inWindow(now)&&ReviewAlertRules.due(now,lastPoll))start(done);else main.post(done);}
    private void start(Runnable done){
        if(!polling.compareAndSet(false,true)){if(done!=null)main.post(done);return;}
        final int started=generation.get();
        worker.execute(()->{
            try{
                ReviewAlertRules.Feed feed=ReviewAlertFeed.parse(fetcher.fetch());
                main.post(()->{if(started==generation.get())apply(feed);});
            }catch(RouteApi.Failure denied){
                // 401/403: no session or no access; anything shown belongs to a session that no longer applies.
                if(denied.status==401||denied.status==403)main.post(()->{if(started==generation.get())clearAll();});
                // 404: the day report is hidden from this account; take the notifications down but keep what was shown, so a passing
                // 404 does not alert every note again later.
                else if(denied.status==404)main.post(()->{if(started==generation.get())cancelShown();});
            }catch(Exception ignored){
                // Network or shape failure: keep what is shown, try again at the next cadence.
            }finally{lastPoll=System.currentTimeMillis();polling.set(false);if(done!=null)main.post(done);}
        });
    }
    /** Runs on the main thread. */
    private void apply(ReviewAlertRules.Feed feed){
        String owner=prefs.getString("member","");
        Map<String,String> remembered=owner.equals(feed.memberId)?load():Collections.emptyMap();
        if(!owner.isEmpty()&&!owner.equals(feed.memberId))for(String id:load().keySet())notifications.cancel(TAG+id,NOTIFICATION_ID);
        ReviewAlertRules.Decision decision=ReviewAlertRules.decide(remembered,feed.alerts);
        for(String id:decision.cancel)notifications.cancel(TAG+id,NOTIFICATION_ID);
        save(feed.memberId,decision.remembered);
        for(ReviewAlertRules.Alert alert:decision.notify)notify(alert);
    }
    private void notify(ReviewAlertRules.Alert alert){
        if(!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        NotificationChannel channel=notifications.getNotificationChannel(CHANNEL);if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        Intent intent=new Intent(context,MainActivity.class).setAction(ACTION).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,alert.id.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        String title=ReviewAlertRules.title(alert),text=ReviewAlertRules.text(alert);
        Notification hidden=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle("يورست").setContentText("ملاحظة جديدة من المشرف").build();
        Notification notice=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_MESSAGE).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden).build();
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
    /** The page a tapped note opens; null for any other intent. */
    static String intentUrl(Intent intent){return intent!=null&&ACTION.equals(intent.getAction())?ReviewAlertRules.homeUrl():null;}
}
