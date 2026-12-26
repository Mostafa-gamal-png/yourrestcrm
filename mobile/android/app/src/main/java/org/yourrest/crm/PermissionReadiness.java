package org.yourrest.crm;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.PowerManager;
import org.json.JSONObject;

/** Live read-only permission snapshot. Consent, enrollment and queued records are never changed here. */
final class PermissionReadiness {
    private PermissionReadiness(){}
    static boolean preciseLocationGranted(Context context){
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;
    }
    static boolean backgroundLocationGranted(Context context){
        return Build.VERSION.SDK_INT<29||context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)==PackageManager.PERMISSION_GRANTED;
    }
    static boolean locationServicesEnabled(Context context){
        try{
            LocationManager locations=context.getSystemService(LocationManager.class);
            if(locations==null)return false;
            return Build.VERSION.SDK_INT>=28?locations.isLocationEnabled():locations.isProviderEnabled(LocationManager.GPS_PROVIDER)||locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        }catch(RuntimeException unavailable){return false;}
    }
    /** 1.4.10 (owner 2026-12-02): Android's battery optimisation may stop the route service; the app asks to be exempted. */
    static boolean batteryOptimizationIgnored(Context context){
        try{
            PowerManager power=context.getSystemService(PowerManager.class);
            return power!=null&&power.isIgnoringBatteryOptimizations(context.getPackageName());
        }catch(RuntimeException unavailable){return false;}
    }
    /** Only the makers whose own launch manager needs a separate step are named to the page; anything else is "". */
    static String deviceMaker(String manufacturer,String brand){
        String value=((manufacturer==null?"":manufacturer)+" "+(brand==null?"":brand)).toLowerCase(java.util.Locale.ROOT);
        return value.contains("honor")?"honor":value.contains("huawei")?"huawei":"";
    }
    static final String BATTERY_TITLE="السماح بالعمل في الخلفية دون قيود البطارية";
    static final String BATTERY_TEXT="حتى لا يوقف أندرويد تسجيل خط السير وتنبيهات العملاء القريبين أثناء العمل، اسمح لتطبيق يورست CRM بالعمل دون قيود البطارية: اضغط «السماح» ثم اختر «سماح» في النافذة التالية.";
    static final String HONOR_HINT="في هواتف Honor وHuawei أيضًا: افتح الإعدادات ← البطارية ← تشغيل التطبيقات، واختر يورست CRM، وأوقف «الإدارة التلقائية»، ثم فعّل «التشغيل التلقائي» و«التشغيل الثانوي» و«التشغيل في الخلفية».";
    static final String BATTERY_REFUSED="يلزم السماح لتطبيق يورست CRM بالعمل دون قيود البطارية حتى يستمر تسجيل خط السير وتنبيهات العملاء القريبين؛ فعّله من الإعدادات";
    static String blockedNotificationChannel(Context context){
        try{
            NotificationManager manager=context.getSystemService(NotificationManager.class);
            return manager==null?"":firstBlockedChannel(manager);
        }catch(RuntimeException unavailable){ }
        return "";
    }
    private static String firstBlockedChannel(NotificationManager manager){
        // A not-yet-created channel is allowed; never create/change channels while reading readiness.
        for(String id:new String[]{"route-location","nearby-alerts","service-requests","supervisor-notes","complaints","reminders"}){
            NotificationChannel channel=manager.getNotificationChannel(id);
            if(channel!=null&&channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return id;
        }
        return "";
    }
    static boolean notificationsEnabled(Context context){
        if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return false;
        try{
            NotificationManager manager=context.getSystemService(NotificationManager.class);
            return manager!=null&&manager.areNotificationsEnabled()&&firstBlockedChannel(manager).isEmpty();
        }catch(RuntimeException unavailable){return false;}
    }
    static JSONObject decorate(Context context,JSONObject state){
        // Updater/version bridge responses use the same reply function but keep their existing schema.
        if(!(state.opt("tracking") instanceof Boolean))return state;
        boolean precise=preciseLocationGranted(context),background=backgroundLocationGranted(context),notifications=notificationsEnabled(context),location=locationServicesEnabled(context);
        boolean consent=context.getSharedPreferences("native",0).getBoolean("continuousConsentV1",false),battery=batteryOptimizationIgnored(context);
        try{
            state.put("permissionReadinessSupported",true).put("preciseLocationGranted",precise)
                    .put("backgroundLocationGranted",background).put("notificationsEnabled",notifications)
                    .put("locationServicesEnabled",location).put("trackingConsentGranted",consent)
                    .put("batteryOptimizationSupported",true).put("batteryOptimizationIgnored",battery).put("deviceMaker",deviceMaker(Build.MANUFACTURER,Build.BRAND))
                    .put("permissionsReady",precise&&background&&notifications&&location&&consent&&battery);
        }catch(Exception invalid){ }
        return state;
    }
}
