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
import android.service.notification.StatusBarNotification;
import org.json.JSONObject;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** The server's own notices on the phone while the app is closed (owner 2026-12-07 and 2026-12-24): today «عروض سعر لم تُحسم» and «تذكير برفع
 * بيانات اليوم» (web lib/crm/phone-notices.ts). Asked for when the app opens, by the tracking service and by the background check
 * (AlertCheckJob), always inside the work window for the background. One notification per notice, alerted once; a new sentence of the same
 * notice replaces the one still on screen without a sound; a notice that is over is taken down. Tapping it opens its page. Stores only the
 * ids, stamps and a mark of the words per account, never the words. */
final class PhoneNotices {
    interface Fetcher { JSONObject fetch() throws Exception; }
    static final String CHANNEL="reminders",TAG="gsco-notice:",ACTION="org.yourrest.crm.OPEN_NOTICE",PAGE="noticePage";
    private static final int NOTIFICATION_ID=5;
    private static PhoneNotices instance;
    static synchronized PhoneNotices get(Context context){if(instance==null)instance=new PhoneNotices(context.getApplicationContext(),new PhoneNoticesApi());return instance;}
    private final Context context;private final Fetcher fetcher;private final NotificationManager notifications;private final SharedPreferences prefs;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(runnable->{Thread thread=new Thread(runnable,"gsco-phone-notices");thread.setDaemon(true);return thread;});private final Handler main=new Handler(Looper.getMainLooper());
    private final AtomicBoolean polling=new AtomicBoolean();
    /** Bumped by a sign-out: a poll that started before it never applies its answer afterwards. */
    private final AtomicInteger generation=new AtomicInteger();
    private volatile long lastPoll;
    PhoneNotices(Context context,Fetcher fetcher){
        this.context=context;this.fetcher=fetcher;notifications=context.getSystemService(NotificationManager.class);prefs=context.getSharedPreferences("phone-notices-v1",Context.MODE_PRIVATE);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"التذكيرات اليومية",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("تذكير بعروض السعر التي لم تُحسم وبرفع بيانات اليوم");channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notifications.createNotificationChannel(channel);
    }
    /** Opening or returning to the app always asks once (the server decides what the account may see). */
    void pollNow(){start(null);}
    /** The same, then `done` on the main thread once the answer is applied. */
    void pollThen(Runnable done){start(done);}
    /** Background cadence from the tracking service: only inside the work window and only every ten minutes. */
    void pollIfDue(long now){if(ContinuousPolicy.inWindow(now)&&PhoneNoticeRules.due(now,lastPoll))start(null);}
    /** The background check (AlertCheckJob) with the same cadence; `done` runs on the main thread once the answer is applied. */
    void pollInBackground(long now,Runnable done){if(ContinuousPolicy.inWindow(now)&&PhoneNoticeRules.due(now,lastPoll))start(done);else main.post(done);}
    private void start(Runnable done){
        if(!polling.compareAndSet(false,true)){if(done!=null)main.post(done);return;}
        final int started=generation.get();
        worker.execute(()->{
            try{
                PhoneNoticeRules.Feed feed=PhoneNoticeFeed.parse(fetcher.fetch());
                main.post(()->{if(started==generation.get())apply(feed);});
            }catch(RouteApi.Failure denied){
                // 401/403: no session or no access; anything shown belongs to a session that no longer applies. A 404 (a server older than
                // this app) changes nothing.
                if(denied.status==401||denied.status==403)main.post(()->{if(started==generation.get())clearAll();});
            }catch(Exception ignored){
                // Network or shape failure: keep what is shown, try again at the next cadence.
            }finally{lastPoll=System.currentTimeMillis();polling.set(false);if(done!=null)main.post(done);}
        });
    }
    /** Runs on the main thread. */
    private void apply(PhoneNoticeRules.Feed feed){
        String owner=prefs.getString("member","");
        Map<String,String> remembered=owner.equals(feed.memberId)?load():Collections.emptyMap();
        if(!owner.isEmpty()&&!owner.equals(feed.memberId))for(String id:load().keySet())notifications.cancel(TAG+id,NOTIFICATION_ID);
        PhoneNoticeRules.Decision decision=PhoneNoticeRules.decide(remembered,feed.notices);
        for(String id:decision.cancel)notifications.cancel(TAG+id,NOTIFICATION_ID);
        save(feed.memberId,decision.remembered);
        for(PhoneNoticeRules.Notice notice:decision.notify)notify(notice,true);
        for(PhoneNoticeRules.Notice notice:decision.refresh)if(onScreen(TAG+notice.id))notify(notice,false);
    }
    /** Dismissed or opened by the member: a new sentence does not bring it back. */
    private boolean onScreen(String tag){for(StatusBarNotification shown:notifications.getActiveNotifications())if(tag.equals(shown.getTag()))return true;return false;}
    private void notify(PhoneNoticeRules.Notice notice,boolean alert){
        if(!notifications.areNotificationsEnabled()||(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED))return;
        NotificationChannel channel=notifications.getNotificationChannel(CHANNEL);if(channel==null||channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        Intent intent=new Intent(context,MainActivity.class).setAction(ACTION).setData(Uri.parse("gsco://notice/"+notice.id)).putExtra(PAGE,notice.page).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,notice.id.hashCode(),intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification hidden=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle("يورست").setContentText("تذكير جديد").build();
        Notification shown=new Notification.Builder(context,CHANNEL).setSmallIcon(R.drawable.ic_location).setContentTitle(notice.title).setContentText(notice.text).setStyle(new Notification.BigTextStyle().bigText(notice.text)).setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(hidden).build();
        if(alert)notifications.cancel(TAG+notice.id,NOTIFICATION_ID);
        notifications.notify(TAG+notice.id,NOTIFICATION_ID,shown);
    }
    private void clearAll(){for(String id:load().keySet())notifications.cancel(TAG+id,NOTIFICATION_ID);prefs.edit().clear().apply();}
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
    /** The page a tapped notice opens; null for any other intent. */
    static String intentUrl(Intent intent){return intent!=null&&ACTION.equals(intent.getAction())?PhoneNoticeRules.pageUrl(intent.getStringExtra(PAGE)):null;}
}
