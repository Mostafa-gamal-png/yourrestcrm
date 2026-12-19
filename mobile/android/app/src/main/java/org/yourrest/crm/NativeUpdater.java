package org.yourrest.crm;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.provider.Settings;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/** Self-update is user initiated. No account, WebView or route storage is modified here. */
final class NativeUpdater {
    interface Listener { void updateChanged(JSONObject state); }
    static final int INSTALL=7301,ALLOW_INSTALL=7302;
    private static NativeUpdater instance;
    static synchronized NativeUpdater get(Context context){if(instance==null)instance=new NativeUpdater(context.getApplicationContext());return instance;}
    private final Context context;
    private final SharedPreferences prefs;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicInteger generation=new AtomicInteger();
    private WeakReference<Activity> host=new WeakReference<>(null);
    private WeakReference<Listener> listener=new WeakReference<>(null);
    private volatile HttpURLConnection connection;
    private String status="idle",error=null;
    private JSONObject releaseJson;
    private UpdateRules.Release release;
    private long bytesDownloaded;
    private int progress;
    private boolean resumed,checking,downloading,verifying,installActivityOpen,permissionActivityOpen,installAfterPermission,settingsLaunched,downloadAfterCheck;
    private AlertDialog dialog,permissionDialog;
    private TextView detail;
    private ProgressBar bar;
    private NativeUpdater(Context context){
        this.context=context;prefs=context.getSharedPreferences("gsco-updater-v1",Context.MODE_PRIVATE);
        // Only recover our own small release state. Authentication and pending routes use separate stores.
        String pending=prefs.getString("pendingRelease",null);
        if(pending!=null)try{setRelease(new JSONObject(pending));status="ready";}catch(Exception invalid){prefs.edit().remove("pendingRelease").remove("pendingVersion").apply();}
        worker.execute(()->{try{File[] files=UpdateApkProvider.directory(context).listFiles();if(files!=null)for(File file:files)if(file.getName().matches("partial-[A-Za-z0-9-]+\\.tmp"))file.delete();}catch(Exception ignored){}});
        reconcile();
    }
    void attach(Activity activity,Listener listener){host=new WeakReference<>(activity);this.listener=new WeakReference<>(listener);}
    void resume(){resumed=true;reconcile();emit();if(installAfterPermission){installAfterPermission=false;install();}else check(false);}
    void pause(){resumed=false;}
    void detach(Activity activity){if(host.get()==activity){if(dialog!=null){dialog.dismiss();dialog=null;}if(permissionDialog!=null){permissionDialog.dismiss();permissionDialog=null;if(!settingsLaunched)permissionActivityOpen=false;}host.clear();listener.clear();resumed=false;}}
    JSONObject appVersion(){
        JSONObject out=new JSONObject();
        try{PackageInfo info=ownInfo();out.put("packageName",info.packageName).put("versionName",info.versionName).put("versionCode",code(info)).put("updateProtocol",1);}catch(Exception unavailable){put(out,"packageName",context.getPackageName());put(out,"versionCode",JSONObject.NULL);put(out,"versionName",JSONObject.NULL);put(out,"updateProtocol",1);}
        return out;
    }
    JSONObject state(){
        JSONObject out=new JSONObject();put(out,"status",status);put(out,"installed",appVersion());put(out,"release",releaseJson==null?JSONObject.NULL:releaseJson);put(out,"progress",progress);put(out,"bytesDownloaded",bytesDownloaded);put(out,"error",error==null?JSONObject.NULL:error);put(out,"deferredUntil",prefs.getLong("deferredUntil",0));return out;
    }
    private static void put(JSONObject target,String key,Object value){try{target.put(key,value);}catch(Exception ignored){}}
    /** Android 9/10 collect an archive's certificates only when GET_SIGNATURES is requested, so both flags are requested from API 28. */
    @SuppressWarnings("deprecation")
    private static int signingFlags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES|PackageManager.GET_SIGNATURES:PackageManager.GET_SIGNATURES;}
    private PackageInfo ownInfo() throws PackageManager.NameNotFoundException {return context.getPackageManager().getPackageInfo(context.getPackageName(),signingFlags());}
    private static long code(PackageInfo info){return Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;}
    private long installedCode(){try{return code(ownInfo());}catch(Exception missing){return 0;}}
    @SuppressWarnings("deprecation")
    private static String[] signers(PackageInfo info) throws Exception {
        Signature[] modern=Build.VERSION.SDK_INT>=28&&info.signingInfo!=null?info.signingInfo.getApkContentsSigners():null;
        Signature[] signatures=UpdateRules.firstPresent(modern,info.signatures);
        if(signatures==null||signatures.length==0)throw new IOException("Missing APK signer");
        String[] hashes=new String[signatures.length];for(int i=0;i<signatures.length;i++)hashes[i]=UpdateRules.hex(MessageDigest.getInstance("SHA-256").digest(signatures[i].toByteArray()));Arrays.sort(hashes);return hashes;
    }
    private void reconcile(){
        long pending=prefs.getLong("pendingVersion",0),installed=installedCode();
        if(UpdateRules.installed(installed,pending)){
            // Installer resultCode and download completion are NEVER used as success evidence.
            prefs.edit().remove("pendingVersion").remove("pendingRelease").remove("deferredVersion").remove("deferredUntil").apply();
            status="installed";error=null;installActivityOpen=false;permissionActivityOpen=false;
            cleanupVerified();
        }else if(pending>0&&!installActivityOpen&&!permissionActivityOpen&&!downloading&&!verifying){status="ready";error="التحديث لم يُثبّت بعد. يمكنك إعادة المحاولة؛ بياناتك محفوظة.";}
        if(release!=null&&installed>0&&!UpdateRules.available(installed,release.versionCode)&&!"installed".equals(status)){status="current";error=null;}
    }
    void check(boolean force){
        if(checking||downloading||verifying||installActivityOpen||permissionActivityOpen)return;
        long now=System.currentTimeMillis();
        if(!force&&!UpdateRules.due(now,prefs.getLong("lastCheck",0),prefs.getBoolean("lastCheckFailed",false)))return;
        checking=true;if(release==null)status="checking";error=null;
        prefs.edit().putLong("lastCheck",now).apply();emit();
        worker.execute(()->{
            try{
                JSONObject next=new JSONObject(new String(fetchManifest(),java.nio.charset.StandardCharsets.UTF_8));
                parse(next);
                main.post(()->{checking=false;setRelease(next);prefs.edit().putBoolean("lastCheckFailed",false).apply();if(!downloading&&!verifying&&!installActivityOpen&&!permissionActivityOpen){status=availability();error="error".equals(status)?"تعذر قراءة إصدار التطبيق المثبّت. أغلق التطبيق وافتحه ثم أعد المحاولة.":null;}boolean requested=downloadAfterCheck;downloadAfterCheck=false;emit();if(requested&&resumed&&dialog!=null&&dialog.isShowing()&&UpdateRules.available(installedCode(),release.versionCode))startDownload();});
            }catch(Exception failure){main.post(()->{checking=false;downloadAfterCheck=false;prefs.edit().putBoolean("lastCheckFailed",true).apply();if(!downloading){status="error";error="تعذر فحص التحديث. تحقق من الإنترنت ثم أعد المحاولة.";}emit();});}
        });
    }
    private String availability(){if(release==null)return "idle";long current=installedCode();if(current<=0)return "error";if(!UpdateRules.available(current,release.versionCode))return "current";return UpdateRules.deferred(System.currentTimeMillis(),release.versionCode,prefs.getLong("deferredVersion",0),prefs.getLong("deferredUntil",0))?"deferred":"available";}
    void defer(){if(release!=null){prefs.edit().putLong("deferredVersion",release.versionCode).putLong("deferredUntil",System.currentTimeMillis()+UpdateRules.DEFER_INTERVAL).apply();if(!downloading)status="deferred";}if(dialog!=null){dialog.dismiss();dialog=null;}emit();}
    void requestUpdate(){
        if(!resumed)return;
        showDialog();
        if(downloading||verifying||installActivityOpen||permissionActivityOpen){renderDialog();return;}
        prefs.edit().remove("deferredVersion").remove("deferredUntil").apply();
        // A button click always refreshes metadata. The web notice may have seen a newer
        // release during the native automatic-check cooldown; never trust a stale cache here.
        downloadAfterCheck=true;status="checking";error=null;emit();check(true);
    }
    void cancel(){
        if(downloading){generation.incrementAndGet();HttpURLConnection active=connection;if(active!=null)active.disconnect();downloading=false;status="cancelled";error="تم إلغاء التنزيل. يمكنك إعادة المحاولة.";progress=0;bytesDownloaded=0;emit();}
        else if(verifying){generation.incrementAndGet();verifying=false;status="ready";error="تم إلغاء فتح شاشة التثبيت. يمكنك إعادة المحاولة.";emit();}
        else if(dialog!=null){dialog.dismiss();dialog=null;}
    }
    private void setRelease(JSONObject json){release=parse(json);releaseJson=json;}
    // Manifest shape rules live in UpdateManifest so the JVM/native tests execute the production parser.
    private static UpdateRules.Release parse(JSONObject json){return UpdateManifest.parse(json);}
    private HttpURLConnection open(String url) throws IOException {
        if(!UpdateRules.trusted(url))throw new IOException("Untrusted URL");
        HttpURLConnection request=(HttpURLConnection)new URL(url).openConnection();request.setInstanceFollowRedirects(false);request.setConnectTimeout(15000);request.setReadTimeout(20000);request.setUseCaches(false);request.setRequestProperty("Cache-Control","no-cache");request.setRequestProperty("Accept-Encoding","identity");request.setRequestProperty("User-Agent","GSCOCRM-Updater/1");
        // No WebView cookies/tokens are attached to public release requests. Even same-origin redirects are rejected.
        return request;
    }
    private byte[] fetchManifest() throws Exception {
        HttpURLConnection request=open(UpdateRules.MANIFEST);try{
            if(request.getResponseCode()!=200)throw new IOException("Manifest unavailable");
            try(InputStream in=request.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[4096];int count;while((count=in.read(buffer))!=-1){if(out.size()+count>32768)throw new IOException("Manifest too large");out.write(buffer,0,count);}return out.toByteArray();
            }
        }finally{request.disconnect();}
    }
    private void startDownload(){
        final UpdateRules.Release target=release;final JSONObject targetJson=releaseJson;
        final int attempt=generation.incrementAndGet();downloading=true;status="downloading";error=null;progress=0;bytesDownloaded=0;emit();
        worker.execute(()->{
            File part=null;HttpURLConnection request=null;
            try{
                File directory=UpdateApkProvider.directory(context),verified=UpdateApkProvider.verified(context,target.sha256);
                boolean cached=false;
                if(verified.isFile()){
                    try{verifyFile(verified,target);cached=true;}catch(Exception invalidCache){if(!verified.delete())throw new UpdateFailure("تعذر استبدال ملف التحديث السابق. أعد فتح التطبيق وحاول مرة أخرى.");}
                    ensureActive(attempt);
                }
                if(!cached){
                    if(!UpdateRules.enoughSpace(new StatFs(directory.getPath()).getAvailableBytes(),target.sizeBytes))throw new UpdateFailure("المساحة غير كافية للتحديث. أفرغ مساحة ثم أعد المحاولة.");
                    part=new File(directory,"partial-"+UUID.randomUUID()+".tmp");
                    request=open(target.apkUrl);connection=request;
                    if(request.getResponseCode()!=200)throw new UpdateFailure("تعذر تنزيل التحديث. تحقق من الإنترنت ثم أعد المحاولة.");
                    long length=request.getContentLengthLong();if(length>=0&&length!=target.sizeBytes)throw new UpdateFailure("حجم ملف التحديث غير مطابق. تم رفضه؛ أعد المحاولة لاحقًا.");
                    try(InputStream in=request.getInputStream();FileOutputStream out=new FileOutputStream(part)){
                        UpdateDownload.copy(in,out,target.sizeBytes,target.sha256,()->generation.get()!=attempt,(downloaded,pct)->main.post(()->{if(generation.get()==attempt&&downloading){bytesDownloaded=downloaded;progress=pct;emit();}}));
                        out.getFD().sync();
                    }
                    ensureActive(attempt);verifyFile(part,target);ensureActive(attempt);
                    if(!part.renameTo(verified))throw new UpdateFailure("تعذر حفظ التحديث. تحقق من المساحة ثم أعد المحاولة.");part=null;
                }
                ensureActive(attempt);
                main.post(()->{
                    if(generation.get()!=attempt)return;
                    downloading=false;status="ready";progress=100;bytesDownloaded=target.sizeBytes;release=target;releaseJson=targetJson;
                    prefs.edit().putLong("pendingVersion",target.versionCode).putString("pendingRelease",targetJson.toString()).apply();emit();
                    // Background completion never opens an installer over another app or unfinished web form.
                    if(resumed&&dialog!=null&&dialog.isShowing())install();
                });
            }catch(Exception failure){
                final String message=failure instanceof UpdateFailure?failure.getMessage():"تعذر تنزيل التحديث أو التحقق منه. تحقق من الإنترنت والمساحة ثم أعد المحاولة.";
                main.post(()->{if(generation.get()!=attempt)return;downloading=false;status="error";error=message;emit();});
            }finally{if(part!=null)part.delete();if(request!=null)request.disconnect();if(connection==request)connection=null;}
        });
    }
    private void ensureActive(int attempt) throws IOException {if(generation.get()!=attempt)throw new IOException("Cancelled");}
    private void verifyFile(File file,UpdateRules.Release target) throws Exception {
        MessageDigest hash=MessageDigest.getInstance("SHA-256");long length=0;
        try(InputStream in=new FileInputStream(file)){byte[] buffer=new byte[65536];int read;while((read=in.read(buffer))!=-1){length+=read;if(length>target.sizeBytes)throw new UpdateFailure("حجم التحديث غير مطابق. تم رفضه.");hash.update(buffer,0,read);}}
        String digest=UpdateRules.hex(hash.digest());if(length!=target.sizeBytes||!UpdateRules.constantEquals(target.sha256,digest))throw new UpdateFailure("بصمة التحديث غير مطابقة. تم رفض الملف لحماية بياناتك.");
        PackageInfo archive=context.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),signingFlags());
        if(archive==null)throw new UpdateFailure("ملف التحديث غير صالح. تم رفضه.");
        PackageInfo own=ownInfo();
        try{UpdateRules.verify(target,code(own),archive.packageName,code(archive),archive.versionName,length,digest,signers(archive),signers(own));}
        catch(Exception mismatch){throw new UpdateFailure(UpdateRules.failureReason(mismatch.getMessage()));}
    }
    private void install(){
        Activity activity=host.get();if(activity==null||!resumed||release==null||installActivityOpen||permissionActivityOpen||downloading||verifying)return;
        try{
            if(!UpdateRules.available(installedCode(),release.versionCode)){reconcile();emit();return;}
            if(!context.getPackageManager().canRequestPackageInstalls()){
                permissionActivityOpen=true;status="permission-required";error=null;emit();
                permissionDialog=new AlertDialog.Builder(activity).setTitle("السماح بتحديث يورست").setMessage("اسمح لتطبيق يورست بتثبيت التحديث من هذه الجهة. سيعرض أندرويد شاشة التأكيد؛ لن يُثبَّت شيء بدون موافقتك.")
                    .setPositiveButton("فتح الإعدادات",(d,w)->{try{settingsLaunched=true;activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+context.getPackageName())),ALLOW_INSTALL);}catch(Exception unavailable){settingsLaunched=false;permissionActivityOpen=false;fail("تعذر فتح إعدادات التثبيت. حاول مرة أخرى.");}})
                    .setNegativeButton("لاحقًا",(d,w)->{permissionActivityOpen=false;status="ready";error="لم يُثبّت التحديث. يمكنك المحاولة لاحقًا.";emit();})
                    .setOnCancelListener(d->{permissionActivityOpen=false;status="ready";emit();}).show();return;
            }
            // Re-verify immediately before handing the private, read-only APK to Android.
            final UpdateRules.Release target=release;final int attempt=generation.incrementAndGet();verifying=true;status="verifying";emit();
            worker.execute(()->{
                try{verifyFile(UpdateApkProvider.verified(context,target.sha256),target);main.post(()->{if(generation.get()!=attempt)return;verifying=false;if(dialog!=null&&dialog.isShowing())launchInstaller(target);else{status="ready";emit();}});}
                catch(Exception invalid){try{UpdateApkProvider.verified(context,target.sha256).delete();}catch(Exception ignored){}main.post(()->{if(generation.get()!=attempt)return;verifying=false;fail("تعذر التحقق من ملف التحديث. أعد تنزيله.");});}
            });
        }catch(Exception failure){fail("تعذر فتح تثبيت التحديث. حاول مرة أخرى.");}
    }
    private void launchInstaller(UpdateRules.Release target){
        Activity activity=host.get();if(activity==null||!resumed){status="ready";emit();return;}
        try{
            Uri uri=UpdateApkProvider.uri(context,target.sha256);
            Intent intent=new Intent(Intent.ACTION_INSTALL_PACKAGE).setDataAndType(uri,"application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);intent.setClipData(ClipData.newRawUri("Yourrest update",uri));intent.putExtra(Intent.EXTRA_RETURN_RESULT,true);
            prefs.edit().putLong("pendingVersion",target.versionCode).putString("pendingRelease",releaseJson.toString()).commit();
            installActivityOpen=true;status="installing";error=null;emit();activity.startActivityForResult(intent,INSTALL);
        }catch(Exception unavailable){installActivityOpen=false;fail("تعذر فتح شاشة التثبيت. أعد المحاولة دون حذف التطبيق الحالي.");}
    }
    boolean activityResult(int request,int result){
        if(request==ALLOW_INSTALL){permissionActivityOpen=false;settingsLaunched=false;if(context.getPackageManager().canRequestPackageInstalls()){status="ready";if(resumed)install();else installAfterPermission=true;}else{status="ready";error="لم تسمح بتثبيت التحديث. اضغط تحديث الآن لإعادة المحاولة.";emit();}return true;}
        if(request==INSTALL){installActivityOpen=false;reconcile();if(!UpdateRules.installed(installedCode(),prefs.getLong("pendingVersion",0))&&!"installed".equals(status)){status="ready";error="لم يكتمل تثبيت التحديث أو تم إلغاؤه. يمكنك إعادة المحاولة؛ بياناتك محفوظة.";}emit();return true;}
        return false;
    }
    private void cleanupVerified(){worker.execute(()->{try{File[] files=UpdateApkProvider.directory(context).listFiles();if(files!=null)for(File file:files)if(file.getName().matches("[0-9a-f]{64}\\.apk|partial-[A-Za-z0-9-]+\\.tmp"))file.delete();}catch(Exception ignored){}});}
    private void fail(String message){status="error";error=message;emit();}
    private void emit(){Listener current=listener.get();if(current!=null)current.updateChanged(state());renderDialog();}
    private void showDialog(){
        Activity activity=host.get();if(activity==null||activity.isFinishing()||activity.isDestroyed())return;
        if(dialog!=null&&dialog.isShowing())return;
        LinearLayout layout=new LinearLayout(activity);layout.setOrientation(LinearLayout.VERTICAL);int pad=(int)(24*activity.getResources().getDisplayMetrics().density);layout.setPadding(pad,pad,pad,pad);
        detail=new TextView(activity);detail.setTextSize(16);layout.addView(detail);
        bar=new ProgressBar(activity,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);layout.addView(bar,new LinearLayout.LayoutParams(-1,(int)(28*activity.getResources().getDisplayMetrics().density)));
        dialog=new AlertDialog.Builder(activity).setTitle("تحديث يورست").setView(layout).setPositiveButton("تحديث الآن",null).setNegativeButton("إغلاق",null).create();
        dialog.setOnDismissListener(d->{downloadAfterCheck=false;if(verifying){generation.incrementAndGet();verifying=false;status="ready";}dialog=null;detail=null;bar=null;});dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{if("ready".equals(status))install();else requestUpdate();});
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v->{if(downloading||verifying)cancel();else if(dialog!=null)dialog.dismiss();});renderDialog();
    }
    private void renderDialog(){
        if(dialog==null||!dialog.isShowing()||detail==null||bar==null)return;
        String message;
        if(error!=null)message=error;
        else if("downloading".equals(status))message="جاري تنزيل التحديث… "+progress+"%";
        else if("checking".equals(status))message="جاري فحص الإصدار المتاح…";
        else if("verifying".equals(status))message="جاري التحقق من ملف التحديث وتوقيعه…";
        else if("installing".equals(status))message="أكمل التثبيت من شاشة أندرويد. سنتحقق من الإصدار عند فتح التطبيق مجددًا.";
        else if("permission-required".equals(status))message="راجع إذن تثبيت التحديث في إعدادات أندرويد.";
        else if("current".equals(status)||"installed".equals(status))message="تطبيقك مُحدّث إلى الإصدار "+appVersion().optString("versionName");
        else message="الإصدار "+(release==null?"":release.versionName)+" متاح. سيتم الاحتفاظ بحسابك وبياناتك. احفظ أي إدخال قبل التثبيت.";
        detail.setText(message);bar.setVisibility(downloading?android.view.View.VISIBLE:android.view.View.GONE);bar.setProgress(progress);
        boolean busy=checking||downloading||verifying||installActivityOpen||permissionActivityOpen;
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(!busy&&!"current".equals(status)&&!"installed".equals(status));
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setText("ready".equals(status)?"تثبيت التحديث":error!=null?"إعادة المحاولة":"تحديث الآن");
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setText(downloading?"إلغاء التنزيل":"إغلاق");
    }
    private static final class UpdateFailure extends IOException {UpdateFailure(String message){super(message);}}
}
