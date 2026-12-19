package org.yourrest.crm;

import android.Manifest;
import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Explicitly enrolled daily collection, only 06:00–18:00 Asia/Riyadh, except Friday. */
final class ContinuousRouteTracker {
    private static ContinuousRouteTracker instance;
    static synchronized ContinuousRouteTracker get(Context context){if(instance==null)instance=new ContinuousRouteTracker(context.getApplicationContext());return instance;}
    private final Context context;
    private final ContinuousRouteStore store;
    private final RouteApi api=new RouteApi();
    private final Handler main=new Handler(Looper.getMainLooper());
    private volatile Thread workerThread;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(task->{Thread thread=new Thread(task,"GSCOContinuousSync");workerThread=thread;return thread;});
    private final AtomicBoolean syncQueued=new AtomicBoolean(),authorizationQueued=new AtomicBoolean();
    private final String deviceId;
    private volatile boolean tracking=false;
    private volatile long generation=0;
    private volatile String error="";
    private volatile boolean starting=false;
    private RouteTracker.Reply startReply;
    private long lastFlush;
    private ContinuousRouteTracker(Context context){
        this.context=context;store=new ContinuousRouteStore(context);RouteStore legacy=new RouteStore(context);deviceId=legacy.deviceId();legacy.close();
        store.pruneOutsideWindow();
        detectSystemStop();
        if("1".equals(store.get("collecting"))){store.put("collecting","0");store.gap("service_stopped",System.currentTimeMillis());error="انقطع تسجيل الموقع؛ يظهر الانقطاع في التقرير";}
    }
    private void detectSystemStop(){
        if(Build.VERSION.SDK_INT<30)return;
        try{for(ApplicationExitInfo exit:context.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null,0,3)){
            if(exit.getTimestamp()<=store.number("checkedExit"))continue;
            store.put("checkedExit",Long.toString(exit.getTimestamp()));
            if(exit.getReason()==ApplicationExitInfo.REASON_USER_REQUESTED&&exit.getTimestamp()>=store.number("enrolledAt")){
                store.put("enabled","0");store.put("userStopped","1");error="أوقف النظام التطبيق بطلب المستخدم؛ افتحه لإعادة تفعيل التسجيل";
            }
            break;
        }}catch(RuntimeException ignored){ }
    }
    boolean enabled(){return store.enabled();}
    boolean hasState(){return enabled()||!store.get("memberId").isEmpty();}
    static boolean backgroundGranted(Context context){return Build.VERSION.SDK_INT<29||context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)==PackageManager.PERMISSION_GRANTED;}
    private boolean consent(){return context.getSharedPreferences("native",0).getBoolean("continuousConsentV1",false);}
    boolean canResume(){return ContinuousPolicy.canResume(enabled(),consent(),context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED,backgroundGranted(context),Build.VERSION.SDK_INT<33||context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED,"1".equals(store.get("userStopped")));}
    JSONObject state(){
        JSONObject s=new JSONObject(),day=store.day(ContinuousPolicy.date(System.currentTimeMillis()));
        try{s.put("tracking",tracking&&ContinuousPolicy.inWindow(System.currentTimeMillis())).put("permission",RouteTracker.get(context).permission()?"granted":"denied")
                .put("pendingCount",store.count()).put("lastFixAt",optional(store.get("lastFixAt"))).put("accuracy",store.get("accuracy").isEmpty()?JSONObject.NULL:Double.parseDouble(store.get("accuracy")))
                .put("error",error.isEmpty()?JSONObject.NULL:error).put("dayId",day==null?JSONObject.NULL:day.opt("id"))
                .put("date",ContinuousPolicy.date(System.currentTimeMillis())).put("memberId",optional(store.get("memberId"))).put("stopId",optional(currentStopId()))
                .put("directionsSupported",true).put("workweekTrackingSupported",true).put("scheduledTrackingSupported",true).put("trackingWindow",trackingWindow()).put("trackingOpen",ContinuousPolicy.inWindow(System.currentTimeMillis())).put("scheduleWaiting",enabled()&&!ContinuousPolicy.inWindow(System.currentTimeMillis())).put("continuousSupported",true).put("enrolled",enabled()).put("backgroundPermission",backgroundGranted(context)?"granted":(context.getSharedPreferences("native",0).getBoolean("backgroundAsked",false)?"denied":"prompt"));
        }catch(Exception ignored){}return s;
    }
    void addCapabilities(JSONObject state){try{state.put("workweekTrackingSupported",true).put("scheduledTrackingSupported",true).put("trackingWindow",trackingWindow()).put("trackingOpen",ContinuousPolicy.inWindow(System.currentTimeMillis())).put("scheduleWaiting",enabled()&&!ContinuousPolicy.inWindow(System.currentTimeMillis())).put("continuousSupported",true).put("enrolled",enabled()).put("backgroundPermission",backgroundGranted(context)?"granted":(context.getSharedPreferences("native",0).getBoolean("backgroundAsked",false)?"denied":"prompt"));}catch(Exception ignored){}}
    private static JSONObject trackingWindow()throws Exception{return new JSONObject().put("startHour",6).put("endHour",18).put("timeZone","Asia/Riyadh").put("scheduleVersion",2).put("workdays",new JSONArray(new int[]{0,1,2,3,4,6})).put("excludedWeekdays",new JSONArray(new int[]{5}));}
    private static Object optional(String value){return value==null||value.isEmpty()?JSONObject.NULL:value;}
    private void changed(){RouteTracker.get(context).changed();}
    private void finish(RouteTracker.Reply reply,String problem){changed();if(reply!=null){JSONObject snapshot=state();main.post(()->reply.complete(snapshot,problem));}}
    private void verify(JSONObject response,String member)throws Exception{
        if(!member.equals(response.optString("memberId"))||!"rep".equals(response.optString("memberRole")))throw new RouteApi.Failure(403,"الحساب الحالي لا يطابق مندوب التسجيل");
        String scope=store.get("regionScope");if(!scope.isEmpty()&&!scope.equals(response.optString("regionScope")))throw new RouteApi.Failure(403,"تغير نطاق صلاحية المندوب");
        JSONObject day=response.optJSONObject("day");if(day!=null&&(!member.equals(day.optString("memberId"))||!deviceId.equals(day.optString("deviceId"))))throw new RouteApi.Failure(409,"التسجيل مرتبط بجهاز آخر");
    }
    void enroll(String member,RouteTracker.Reply reply){
        if(!RouteRules.identifier(member)||!consent()||!RouteTracker.get(context).permission()||!backgroundGranted(context)){finish(reply,"يلزم الموافقة على التسجيل من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة والسماح بالموقع طوال الوقت");return;}
        final long expected=generation;
        worker.execute(()->{
            if(starting){finish(reply,"يجري تفعيل تسجيل الموقع؛ راجع الحالة بعد لحظات");return;}starting=true;
            try{
                String owner=store.get("memberId");if(!owner.isEmpty()&&!owner.equals(member)){disable(true);throw new Exception("تغير الحساب؛ فعّل التسجيل للحساب الحالي من جديد");}
                JSONObject response=api.call(null);verify(response,member);
                if(expected!=generation)throw new Exception("تم إلغاء تفعيل التسجيل");
                if(store.get("memberId").isEmpty()){
                    store.put("memberId",member);store.put("regionScope",response.getString("regionScope"));store.put("enrolledAt",Long.toString(System.currentTimeMillis()));store.put("enrolledServerAt",response.getString("serverTime"));
                    RouteTracker.get(context).migrateForContinuous(member,store);
                }
                JSONObject current=response.optJSONObject("day");if(current!=null&&current.isNull("endedAt"))store.day(current);
                // Flush dates captured before a restart before creating today's row.
                flushInternal();ensureCurrentWhenReady();
                if(expected!=generation||!MainActivity.resumed)throw new Exception("افتح التطبيق لإتمام تفعيل التسجيل من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة");
                store.put("userStopped","0");store.put("enabled","1");RouteUploadJob.schedule(context);error="";
                if(tracking){starting=false;finish(reply,null);return;}
                startReply=reply;
                main.post(()->{try{if(expected!=generation||!MainActivity.resumed)throw new IllegalStateException();context.startForegroundService(new Intent(context,RouteLocationService.class).setAction(RouteLocationService.CONTINUOUS));}catch(RuntimeException denied){startupFailed();}});
            }catch(Exception failure){starting=false;handle(failure);finish(reply,message(failure));}
        });
    }
    /** A visible app may restore existing enrollment without asking for a new daily start. */
    void resumeFromForeground(){
        if(!MainActivity.resumed||!canResume())return;
        RouteUploadJob.schedule(context);
        if(RouteLocationService.current!=null)return;
        try{context.startForegroundService(new Intent(context,RouteLocationService.class).setAction(RouteLocationService.CONTINUOUS));}
        catch(RuntimeException denied){backgroundStartDenied();}
    }
    /** Called by a foreground service already showing its notification, including a permitted boot restart. */
    void authorizeService(){
        if(!authorizationQueued.compareAndSet(false,true))return;
        final long expected=generation;
        worker.execute(()->{
            if(!canResume()){authorizationQueued.set(false);halt();starting=false;finish(startReply,"التسجيل متوقف؛ راجع إذن الموقع طوال الوقت");startReply=null;return;}
            try{
                JSONObject response=api.call(null);verify(response,store.get("memberId"));
                flushInternal();ensureCurrentWhenReady();
                if(expected!=generation||!canResume())throw new Exception("تم إيقاف التسجيل");
                main.post(()->{RouteLocationService service=RouteLocationService.current;if(service!=null&&expected==generation&&canResume())service.registerContinuousLocations();});
            }catch(Exception failure){starting=false;handle(failure);RouteTracker.Reply reply=startReply;startReply=null;finish(reply,message(failure));}finally{authorizationQueued.set(false);}
        });
    }
    void serviceReady(){if(!canResume()){halt();return;}ProjectProximity.get(context).authorize(store.get("memberId"),store.get("regionScope"));if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){serviceWaiting();return;}tracking=true;store.put("collecting","1");starting=false;error="";RouteTracker.Reply reply=startReply;startReply=null;finish(reply,null);}
    /** Keep enrollment and the visible service, but never retain a location listener overnight. */
    void serviceWaiting(){
        ProjectProximity.get(context).suspend();
        tracking=false;store.put("collecting","0");starting=false;
        if(error.startsWith("خدمة الموقع")||error.startsWith("بانتظار")||error.startsWith("انقطع تسجيل الموقع"))error="";
        RouteTracker.Reply reply=startReply;startReply=null;finish(reply,null);
    }
    void startupFailed(){worker.execute(()->{starting=false;halt();error="تعذر بدء تسجيل الخلفية؛ افتح التطبيق وراجع أذونات الموقع";RouteTracker.Reply reply=startReply;startReply=null;finish(reply,error);});}
    void backgroundStartDenied(){error="لم يسمح النظام ببدء التسجيل في الخلفية؛ افتح التطبيق لاستئنافه";changed();}
    void bind(String member,String stop,RouteTracker.Reply reply){
        final long expected=generation;
        worker.execute(()->{try{
            if(!ContinuousPolicy.inWindow(System.currentTimeMillis()))throw new Exception("تسجيل خط السير من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة");
            if(!canResume()||!tracking||!member.equals(store.get("memberId")))throw new Exception("فعّل تسجيل الموقع أولًا");
            flushInternal();JSONObject response=api.call(null);verify(response,member);JSONObject active=response.optJSONObject("activeStop");
            if(active==null||!stop.equals(active.optString("id"))||!member.equals(active.optString("memberId"))||!active.isNull("closedAt"))throw new Exception("الزيارة الحالية غير متاحة؛ اختر العميل مجددًا");
            if(expected!=generation)throw new Exception("تم تغيير حالة التسجيل");
            synchronized(store){store.put("stopId",stop);store.put("selectedAt",Long.toString(RouteRules.millis(active.optString("selectedAt"))));store.put("bindAt",Long.toString(System.currentTimeMillis()));store.put("destination",active.optJSONObject("snapshot")==null?"":active.getJSONObject("snapshot").toString());}
            error="";finish(reply,null);
        }catch(Exception failure){handle(failure);finish(reply,message(failure));}});
    }
    private String currentStopId(){return ContinuousPolicy.stopIdAt(store.get("stopId"),store.number("selectedAt"),System.currentTimeMillis());}
    String directions(String member,String stop,double latitude,double longitude)throws Exception{
        synchronized(store){JSONObject destination;try{destination=new JSONObject(store.get("destination"));}catch(Exception absent){throw new IllegalArgumentException("موقع العميل غير متاح؛ اختر العميل مجددًا");}
            return RouteRules.directionsUrl(tracking&&canResume(),member,store.get("memberId"),stop,currentStopId(),latitude,longitude,destination.optDouble("latitude",Double.NaN),destination.optDouble("longitude",Double.NaN));}
    }
    void onFix(Location value){
        final Location fix=new Location(value);final long callback=System.currentTimeMillis();
        try{synchronized(store){if(!ContinuousPolicy.inWindow(callback)){RouteLocationService service=RouteLocationService.current;if(service!=null)main.post(service::applySchedule);return;}if(!tracking||!enabled())return;
            if(!canResume()){store.gap("permission_denied",callback);halt();error="توقف التسجيل بسبب تغيير أذونات النظام";changed();return;}
            long captured=fix.getTime();if(captured<store.number("enrolledAt")||!ContinuousPolicy.validFix(fix.getLatitude(),fix.getLongitude(),fix.getAccuracy(),captured,callback,store.number("lastCaptured")))return;
            String bound=fix.getTime()>=store.number("bindAt")?ContinuousPolicy.stopIdAt(store.get("stopId"),store.number("selectedAt"),fix.getTime()):null;
            // Persist each real callback before network work; a slow/offline upload cannot leave fixes only in RAM.
            store.point(new JSONObject().put("id",UUID.randomUUID().toString()).put("capturedAt",RouteRules.iso(captured)).put("latitude",fix.getLatitude()).put("longitude",fix.getLongitude()).put("accuracy",fix.getAccuracy()).put("stopId",optional(bound)),captured);
            store.put("lastFixAt",RouteRules.iso(captured));store.put("accuracy",Float.toString(fix.getAccuracy()));
            if(error.startsWith("خدمة الموقع")||error.startsWith("بانتظار")||error.startsWith("انقطع تسجيل الموقع"))error="";
        }ProjectProximity.get(context).onFix(fix);if(System.currentTimeMillis()-lastFlush>=15000)scheduleSync();changed();}
        catch(Exception failure){error=message(failure);changed();}
    }
    private JSONObject ensureDay(String date)throws Exception{
        JSONObject day=store.day(date);
        if(day!=null&&!day.isNull("endedAt")&&date.equals(ContinuousPolicy.date(System.currentTimeMillis()))&&!store.hasQueued(date)){store.put("startFloor:"+date,day.optString("endedAt"));store.resetDay(date);day=null;}
        if(day!=null)return day;
        long midnight=ContinuousPolicy.workStart(RouteRules.millis(date+"T12:00:00.000Z"));
        long first=ContinuousPolicy.startTime(midnight,RouteRules.millis(store.get("enrolledServerAt")),RouteRules.millis(store.get("startFloor:"+date)));
        final long expected=generation;final String owner=store.get("memberId");
        JSONObject response=api.call(new JSONObject().put("action","begin").put("memberId",owner).put("createKey",store.key(date)).put("deviceId",deviceId).put("continuous",true).put("regionScope",store.get("regionScope")).put("date",date).put("startedAt",RouteRules.iso(first)));
        verify(response,owner);checkCurrent(expected,owner);day=response.getJSONObject("day");if(!date.equals(day.optString("date")))throw new RouteApi.Failure(409,"تاريخ التسجيل غير مطابق");store.day(day);return day;
    }
    private void ensureCurrentWhenReady()throws Exception{if(!ContinuousPolicy.inWindow(System.currentTimeMillis()))return;String current=ContinuousPolicy.date(System.currentTimeMillis()),queued=store.firstDate();if(ContinuousPolicy.canCreateCurrentDay(queued,current))ensureDay(current);}
    private JSONObject request(String action,JSONObject day)throws Exception{return new JSONObject().put("action",action).put("memberId",day.getString("memberId")).put("dayId",day.getString("id")).put("deviceId",deviceId);}
    private void flushInternal()throws Exception{flushInternal(null);}
    private void backgroundAllowed(AtomicBoolean running)throws Exception{if(running!=null&&(!running.get()||!canResume()))throw new InterruptedException("Upload job stopped");}
    private void flushInternal(AtomicBoolean running)throws Exception{
        backgroundAllowed(running);
        store.pruneOutsideWindow();
        if(store.get("memberId").isEmpty()||(running!=null&&store.firstDate()==null))return;
        final long expected=generation;final String owner=store.get("memberId");
        JSONObject auth=api.call(null);verify(auth,owner);checkCurrent(expected,owner);backgroundAllowed(running);
        // A catalog-only auth rejection clears proximity without stopping the route service.
        // Restore it only after fresh server verification of this same account and scope.
        // The guard runs under the proximity monitor; read only volatile tracker state there.
        if(tracking&&canResume())ProjectProximity.get(context).authorize(owner,auth.getString("regionScope"),()->expected==generation&&tracking);
        if(store.prune()>0)error="انتهت مهلة رفع بعض النقاط القديمة؛ الفترات غير المسجلة لا تُحسب كحركة مؤكدة";
        int maxOperations=enabled()?12:ContinuousRouteStore.MAX_POINTS/50+385;
        for(int operations=0;operations<maxOperations;operations++){
            backgroundAllowed(running);
            String date=store.firstDate();if(date==null)break;JSONObject day=ensureDay(date),gap;JSONArray batch;
            synchronized(store){gap=store.firstGap(date);batch=store.batch(date,gap==null?Long.MAX_VALUE:gap.getLong("at"));}
            if(batch.length()>0){JSONObject result=api.call(request("samples",day).put("points",batch));verify(result,owner);checkCurrent(expected,owner);verifyDay(result,day);int deleted=store.ack(batch,result.optJSONArray("acknowledgedIds"));store.day(result.getJSONObject("day"));synchronizeStop(result);if(deleted==0)throw new Exception("لم يؤكد الخادم حفظ النقاط؛ ستتم إعادة المحاولة");}
            else if(gap!=null){if("buffer_expired".equals(gap.optString("reason"))&&gap.getLong("at")<=RouteRules.millis(day.optString("lastPointAt"))){store.deleteGap(gap.getLong("id"));continue;}JSONObject result=api.call(request("gap",day).put("reason",gap.getString("reason")).put("at",RouteRules.iso(gap.getLong("at"))));verify(result,owner);checkCurrent(expected,owner);verifyDay(result,day);store.day(result.getJSONObject("day"));store.deleteGap(gap.getLong("id"));}
            else break;
        }
        synchronizeStop(auth);
        if(running==null&&enabled())ensureCurrentWhenReady();
        store.put("conflicts","0");
        if(error.startsWith("تعذر الاتصال")||error.startsWith("تعذر مزامنة"))error="";
    }
    private void checkCurrent(long expected,String member)throws Exception{if(expected!=generation||!member.equals(store.get("memberId")))throw new Exception("تغير الحساب أو حالة التسجيل");}
    private void verifyDay(JSONObject response,JSONObject sent)throws Exception{JSONObject day=response.optJSONObject("day");if(day==null||!sent.optString("id").equals(day.optString("id"))||!sent.optString("date").equals(day.optString("date")))throw new RouteApi.Failure(409,"استجابة التسجيل لا تطابق اليوم المطلوب");}
    private void scheduleSync(){if(!syncQueued.compareAndSet(false,true))return;worker.execute(()->{try{flushInternal();}catch(Exception failure){handle(failure);}finally{lastFlush=System.currentTimeMillis();syncQueued.set(false);changed();}});}
    private void synchronizeStop(JSONObject response){JSONObject active=response.optJSONObject("activeStop");String stop=store.get("stopId");if(!stop.isEmpty()&&(currentStopId()==null||active==null||!stop.equals(active.optString("id")))){synchronized(store){store.put("stopId","");store.put("destination","");}}}
    void flush(RouteTracker.Reply reply){worker.execute(()->{try{flushInternal();finish(reply,null);}catch(Exception failure){handle(failure);finish(reply,message(failure));}});}
    /** Upload captured points only: this path cannot start GPS or create an empty current day. */
    void flushInBackground(AtomicBoolean running,RouteTracker.Reply reply){worker.execute(()->{try{flushInternal(running);finish(reply,null);}catch(InterruptedException stopped){finish(reply,null);}catch(Exception failure){handle(failure);finish(reply,message(failure));}});}
    void tick(){
        ProjectProximity.get(context).tick();
        if(!canResume()){if(tracking){store.gap("permission_denied",System.currentTimeMillis());halt();error="توقف التسجيل بسبب تغيير أذونات النظام";changed();}return;}
        if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){
            if(tracking){RouteLocationService service=RouteLocationService.current;if(service!=null)main.post(service::applySchedule);else serviceWaiting();}
            if(store.firstDate()!=null)scheduleSync();return;
        }
        if(!tracking){authorizeService();return;}
        long last=store.number("lastCaptured");if(last==0)last=store.number("enrolledAt");if(System.currentTimeMillis()-last>120000){store.gap("gps_unavailable",System.currentTimeMillis());error="بانتظار موقع حديث؛ الفترة غير المؤكدة تظهر في التقرير";}scheduleSync();
    }
    void providerUnavailable(){ProjectProximity.get(context).suspend();if(tracking){store.gap("gps_unavailable",System.currentTimeMillis());error="خدمة الموقع غير متاحة؛ فعّلها من إعدادات الجهاز";changed();}}
    void serviceDestroyed(){ProjectProximity.get(context).suspend();if(tracking){tracking=false;store.put("collecting","0");store.gap("service_stopped",System.currentTimeMillis());error="انقطع تسجيل الموقع؛ الفترة غير المسجلة تظهر في التقرير";changed();}}
    private void halt(){tracking=false;ProjectProximity.get(context).suspend();store.put("collecting","0");main.post(()->context.stopService(new Intent(context,RouteLocationService.class)));}
    private void disable(boolean clear){generation++;tracking=false;store.put("enabled","0");if(clear)ProjectProximity.get(context).signOut();else ProjectProximity.get(context).clear();RouteSchedule.cancel(context);RouteUploadJob.cancel(context);halt();if(clear){if(Thread.currentThread()==workerThread)store.clear();else worker.execute(store::clear);}}
    void logout(RouteTracker.Reply reply){disable(true);worker.execute(()->{error="";starting=false;RouteTracker.Reply waiting=startReply;startReply=null;if(waiting!=null)finish(waiting,"تم تسجيل الخروج");finish(reply,null);});}
    void internalStop(RouteTracker.Reply reply){finish(reply,"التسجيل اليومي من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة مفعّل؛ تتم إدارة أذونات الموقع من إعدادات أندرويد");}
    private void handle(Exception failure){
        error=message(failure);
        if(failure instanceof RouteApi.Failure){int status=((RouteApi.Failure)failure).status;
            // Authorization loss pauses collection but is not an explicit logout.
            // Keep the original owner, capture IDs and outbox for verified same-account replay.
            if(status==401||status==403){disable(false);error="توقف التسجيل؛ سجّل الدخول بالحساب نفسه لاستكمال رفع النقاط المحفوظة";}
            else if(status==409){long expected=generation;String member=store.get("memberId");try{JSONObject current=api.call(null);verify(current,member);checkCurrent(expected,member);long retries=store.number("conflicts")+1;store.put("conflicts",Long.toString(retries));if(retries<=3){JSONObject day=current.optJSONObject("day");if(day!=null)store.day(day);error="تعذر مزامنة التسجيل مؤقتًا؛ ستتم إعادة المحاولة";return;}}catch(Exception conflict){if(conflict instanceof RouteApi.Failure&&(((RouteApi.Failure)conflict).status==401||((RouteApi.Failure)conflict).status==403)){disable(false);error="توقف التسجيل؛ سجّل الدخول بالحساب نفسه لاستكمال رفع النقاط المحفوظة";return;}if(expected!=generation)return;}store.put("enabled","0");halt();error="توقف التسجيل بسبب تعارض اليوم أو الجهاز؛ النقاط محفوظة للمراجعة";}
            else if(status==400||status==404){store.put("enabled","0");halt();error="توقف التسجيل بسبب بيانات مرفوضة أو تحديث غير متاح؛ النقاط محفوظة للمراجعة";}
        }
    }
    private String message(Exception failure){String text=failure.getMessage();return text!=null&&text.matches(".*[\u0600-\u06ff].*")?text:"تعذر الاتصال بالخادم؛ النقاط محفوظة وستتم إعادة المحاولة";}
}
