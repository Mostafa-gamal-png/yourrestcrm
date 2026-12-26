package org.yourrest.crm;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

public final class RouteLocationService extends Service implements LocationListener {
    static final String START="org.yourrest.crm.START", END="org.yourrest.crm.END", CONTINUOUS="org.yourrest.crm.CONTINUOUS";
    static volatile RouteLocationService current;
    private static final String CHANNEL="route-location";
    private static final int NOTIFICATION=41;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private LocationManager locations;
    private boolean registered;
    private boolean continuous,foreground;
    private final Runnable boundary=this::applySchedule;
    private final Runnable heartbeat=new Runnable(){public void run(){applySchedule();if(continuous)ContinuousRouteTracker.get(RouteLocationService.this).tick();else RouteTracker.get(RouteLocationService.this).tick();if(continuous){ServiceAlerts.get(RouteLocationService.this).pollIfDue(System.currentTimeMillis());ReviewAlerts.get(RouteLocationService.this).pollIfDue(System.currentTimeMillis());ComplaintAlerts.get(RouteLocationService.this).pollIfDue(System.currentTimeMillis());PhoneNotices.get(RouteLocationService.this).pollIfDue(System.currentTimeMillis());}handler.postDelayed(this,30000);}};
    @Override public void onCreate(){super.onCreate();current=this;locations=(LocationManager)getSystemService(LOCATION_SERVICE);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"تسجيل موقع يورست",NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("تسجيل خط السير من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة؛ لا يجمع الموقع خارج هذه الفترة");channel.setShowBadge(false);getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&END.equals(intent.getAction())&&ContinuousRouteTracker.get(this).enabled()){ContinuousRouteTracker.get(this).internalStop(null);return START_STICKY;}
        boolean requestedContinuous=intent==null?ContinuousRouteTracker.get(this).enabled():CONTINUOUS.equals(intent.getAction());
        if(registered&&continuous!=requestedContinuous){locations.removeUpdates(this);registered=false;}
        continuous=requestedContinuous;
        if(intent!=null&&END.equals(intent.getAction())){RouteTracker.get(this).stop(null);if(!ContinuousRouteTracker.get(this).enabled())stopSelf();return START_NOT_STICKY;}
        try{
            if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);else startForeground(NOTIFICATION,notification());
            foreground=true;handler.removeCallbacks(heartbeat);handler.postDelayed(heartbeat,30000);
            if(continuous){
                if(!ContinuousRouteTracker.get(this).canResume()){stopSelf();return START_NOT_STICKY;}
                applySchedule();return START_STICKY;
            }
            if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){RouteTracker.get(this).stop(null);stopSelf();return START_NOT_STICKY;}
            if(!RouteTracker.get(this).permission())throw new SecurityException("permission");
            if(!registered){
                boolean provider=false;
                if(locations.getAllProviders().contains(LocationManager.GPS_PROVIDER)){locations.requestLocationUpdates(LocationManager.GPS_PROVIDER,15000,0,this,Looper.getMainLooper());provider|=locations.isProviderEnabled(LocationManager.GPS_PROVIDER);}
                if(locations.getAllProviders().contains(LocationManager.NETWORK_PROVIDER)){locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER,15000,10,this,Looper.getMainLooper());provider|=locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER);}
                if(!provider)throw new IllegalStateException("Location disabled");
                registered=true;
            }
            RouteTracker.get(this).serviceReady();
            scheduleBoundary();
        }catch(Exception failure){if(continuous)ContinuousRouteTracker.get(this).startupFailed();else RouteTracker.get(this).startupFailed();stopSelf();}
        return START_NOT_STICKY;
    }
    private long alarmBoundary;
    private void scheduleBoundary(){handler.removeCallbacks(boundary);long now=System.currentTimeMillis(),next=ContinuousPolicy.nextBoundary(now);handler.postDelayed(boundary,Math.max(1,next-now));if(continuous&&alarmBoundary!=next){RouteSchedule.next(this);alarmBoundary=next;}}
    /** Called on the main thread, at each boundary and before accepting any provider callback. */
    void applySchedule(){
        if(continuous&&!ContinuousRouteTracker.get(this).canResume()){RouteSchedule.cancel(this);RouteUploadJob.cancel(this);if(registered){locations.removeUpdates(this);registered=false;}stopSelf();return;}
        scheduleBoundary();
        if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){
            if(registered){locations.removeUpdates(this);registered=false;}
            if(continuous)ContinuousRouteTracker.get(this).serviceWaiting();
            else{RouteTracker.get(this).stop(null);stopSelf();}
        }else if(continuous&&!registered){
            if(ContinuousRouteTracker.get(this).canResume())ContinuousRouteTracker.get(this).authorizeService();
            else stopSelf();
        }
        updateNotification();
    }
    void registerContinuousLocations(){
        if(!continuous||!ContinuousRouteTracker.get(this).canResume())return;
        if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){applySchedule();return;}
        try{
            boolean provider=false,enabled=false;
            if(!registered){
                if(locations.getAllProviders().contains(LocationManager.GPS_PROVIDER)){locations.requestLocationUpdates(LocationManager.GPS_PROVIDER,15000,0,this,Looper.getMainLooper());provider=true;enabled|=locations.isProviderEnabled(LocationManager.GPS_PROVIDER);}
                if(locations.getAllProviders().contains(LocationManager.NETWORK_PROVIDER)){locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER,15000,0,this,Looper.getMainLooper());provider=true;enabled|=locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER);}
                if(!provider)throw new IllegalStateException("No location provider");registered=true;
            }else enabled=locations.isProviderEnabled(LocationManager.GPS_PROVIDER)||locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            ContinuousRouteTracker.get(this).serviceReady();if(!enabled)ContinuousRouteTracker.get(this).providerUnavailable();
        }catch(RuntimeException denied){ContinuousRouteTracker.get(this).startupFailed();stopSelf();}
    }
    private Notification notification(){
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        org.json.JSONObject state=RouteTracker.get(this).state();int queued=state.optInt("pendingCount");
        String text=continuous?(!ContinuousPolicy.inWindow(System.currentTimeMillis())?"خارج وقت التسجيل؛ الاستئناف 6 صباحًا في يوم العمل التالي • الجمعة إجازة":(registered?"جارٍ تسجيل خط السير حتى 6 مساءً بتوقيت السعودية ما عدا الجمعة":"جارٍ التحقق من الحساب لبدء التسجيل من 6 صباحًا إلى 6 مساءً")):(queued>0?"جارٍ تسجيل موقع العمل • "+queued+" نقطة بانتظار الرفع":"جارٍ تسجيل موقع العمل وإرساله لتقرير المشرف");
        if(!state.isNull("error"))text=state.optString("error");
        Notification.Builder builder=new Notification.Builder(this,CHANNEL).setSmallIcon(org.yourrest.crm.R.drawable.ic_location).setContentTitle("يورست • خط السير 6 صباحًا–6 مساءً عدا الجمعة")
                .setContentText(text).setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE)
                .setVisibility(Notification.VISIBILITY_PRIVATE);
        if(!continuous){PendingIntent end=PendingIntent.getService(this,1,new Intent(this,RouteLocationService.class).setAction(END),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);builder.addAction(new Notification.Action.Builder(null,"إنهاء يوم العمل",end).build());}
        return builder.build();
    }
    void updateNotification(){if(foreground)getSystemService(NotificationManager.class).notify(NOTIFICATION,notification());}
    @Override public void onLocationChanged(Location location){if(!ContinuousPolicy.inWindow(System.currentTimeMillis())){applySchedule();return;}if(continuous)ContinuousRouteTracker.get(this).onFix(location);else RouteTracker.get(this).onFix(location);}
    @Override public void onProviderDisabled(String provider){if(continuous)ContinuousRouteTracker.get(this).providerUnavailable();else RouteTracker.get(this).providerUnavailable();}
    @Override public void onProviderEnabled(String provider){ }
    @Override public void onStatusChanged(String provider,int status,Bundle extras){ }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){handler.removeCallbacks(heartbeat);handler.removeCallbacks(boundary);if(locations!=null)locations.removeUpdates(this);registered=false;foreground=false;current=null;stopForeground(STOP_FOREGROUND_REMOVE);if(continuous)ContinuousRouteTracker.get(this).serviceDestroyed();else RouteTracker.get(this).serviceDestroyed();super.onDestroy();}
}
