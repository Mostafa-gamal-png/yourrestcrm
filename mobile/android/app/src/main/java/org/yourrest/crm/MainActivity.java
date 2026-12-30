package org.yourrest.crm;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.ClipData;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.provider.MediaStore;
import android.view.HapticFeedbackConstants;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.UUID;

/** One trusted HTTPS origin. The raw interface is nonce-gated and never returns authentication material. */
public final class MainActivity extends Activity implements RouteTracker.Listener,NativeUpdater.Listener {
    static volatile boolean resumed=false;
    private WebView web;
    private String pageNonce="";
    private Intent queuedProximity;
    private final FileChooserSession<Uri[]> chooser=new FileChooserSession<>();
    private Uri pendingPhoto;
    private final HashSet<Uri> deliveredPhotos=new HashSet<>();
    private RouteTracker.Reply prepareReply;
    private boolean prepareContinuous,awaitingBackgroundSettings,awaitingBatterySettings;
    /** 1.4.10: a tapped grouped nearby reminder waiting for the page (member, time and its projects). */
    private JSONObject queuedGroup;
    private final MicrophonePermission microphone=new MicrophonePermission();
    private static final int PERMISSIONS=110,BACKGROUND_LOCATION=112,MICROPHONE=113,NOTIFICATIONS=114;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        NativeUpdater.get(this).attach(this,this);
        if(saved!=null)chooser.restoreSequence(saved.getInt("chooserSequence",2000));
        CameraCaptureProvider.cleanupOrphans(this);
        FrameLayout container=new FrameLayout(this);web=new WebView(this);container.addView(web);setContentView(container);
        // Consume system insets outside the WebView so page controls do not sit behind Android system bars.
        container.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets.consumeSystemWindowInsets();});
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSafeBrowsingEnabled(true);settings.setGeolocationEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUserAgentString(settings.getUserAgentString()+" GSCOCRM-Android/1");
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new Bridge(),"GSCONativeChannel");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(RouteRules.trusted(url))return false;
                if(request.isForMainFrame()&&request.hasGesture())external(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,Bitmap icon){pageNonce="";clearUploads();microphone.navigate();if(!RouteRules.trusted(url)){view.stopLoading();return;}super.onPageStarted(view,url,icon);}
            @Override public void onPageFinished(WebView view,String url){
                if(RouteRules.trusted(url)&&RouteRules.trusted(view.getUrl())){pageNonce=UUID.randomUUID().toString();installBridge();CookieManager.getInstance().flush();dispatchProximity();dispatchProximityGroup();dispatchServiceRequest();dispatchComplaint();}
            }
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){clearUploads();microphone.navigate();handler.cancel();}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();String scheme=uri.getScheme();
                // Never allow arbitrary local or insecure resources. HTTPS tile/fonts/CDNs remain normal subresources.
                if("http".equals(scheme)||"file".equals(scheme))return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
                if(RouteRules.endsSession(request.getMethod(),uri.toString())){runOnUiThread(()->clearUploads());RouteTracker.get(MainActivity.this).logout(null);}
                return super.shouldInterceptRequest(view,request);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                runOnUiThread(()->requestMicrophone(request));
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                runOnUiThread(()->microphone.cancel(request));
            }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                int request=chooser.begin(callback::onReceiveValue,view.getUrl(),uploadDocument(),!resumed||prepareReply!=null||awaitingBackgroundSettings||microphone.waitingForAndroid()||isFinishing()||isDestroyed());
                if(request<0)return true;
                try{
                    Intent intent;
                    if(FileChooserSession.capturesImage(params.isCaptureEnabled(),params.getAcceptTypes())){
                        pendingPhoto=CameraCaptureProvider.create(MainActivity.this);
                        intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        intent.putExtra(MediaStore.EXTRA_OUTPUT,pendingPhoto);
                        intent.setClipData(ClipData.newRawUri("Yourrest project photo",pendingPhoto));
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    }else{
                        String[] images=FileChooserSession.imageTypes(params.getAcceptTypes());
                        intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(images==null?"*/*":"image/*");
                        intent.putExtra(Intent.EXTRA_MIME_TYPES,images==null?new String[]{"image/*","application/pdf","text/csv","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-excel"}:images);
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                    }
                    startActivityForResult(intent,request);
                }catch(Exception failure){cancelPendingUpload();Toast.makeText(MainActivity.this,"تعذر فتح الكاميرا أو اختيار الملف. حاول مرة أخرى.",Toast.LENGTH_LONG).show();}
                return true;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
                if(!RouteRules.trusted(origin)||!RouteRules.trusted(web.getUrl())){callback.invoke(origin,false,false);return;}
                prepare((state,error)->callback.invoke(origin,error==null&&RouteTracker.get(MainActivity.this).permission(),false));
            }
        });
        web.setDownloadListener((url,userAgent,contentDisposition,mimeType,length)->{
            // Export links never forward the session cookie to another application.
            if(url.startsWith("https://"))new AlertDialog.Builder(this).setMessage("فتح رابط التنزيل في المتصفح؟ قد يطلب تسجيل الدخول.").setPositiveButton("فتح",(dialog,which)->external(Uri.parse(url))).setNegativeButton("إلغاء",null).show();
            else new AlertDialog.Builder(this).setMessage("لتنزيل الملف استخدم صفحة CRM في المتصفح.").setPositiveButton("حسنًا",null).show();
        });
        String proximityUrl=ProjectProximity.intentUrl(getIntent()),groupUrl=ProjectProximity.groupUrl(getIntent()),alertUrl=ServiceAlerts.intentUrl(getIntent()),noteUrl=ReviewAlerts.intentUrl(getIntent()),complaintUrl=ComplaintAlerts.intentUrl(getIntent()),noticeUrl=PhoneNotices.intentUrl(getIntent());
        // 1.4.10: a grouped reminder opens the home page, which then shows the list of exactly its projects.
        queuedGroup=ProjectProximity.groupDetail(getIntent());
        web.loadUrl(proximityUrl!=null?proximityUrl:groupUrl!=null?groupUrl:queuedGroup!=null?RouteRules.ORIGIN+"/":alertUrl!=null?alertUrl:complaintUrl!=null?complaintUrl:noteUrl!=null?noteUrl:noticeUrl!=null?noticeUrl:RouteRules.ORIGIN+"/");
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(ProjectProximity.intentUrl(intent)!=null){queuedProximity=intent;dispatchProximity();}if(ServiceAlerts.intentRequest(intent)!=null){queuedServiceRequest=ServiceAlerts.intentRequest(intent);dispatchServiceRequest();}
        // 1.4.9: a tapped complaint alert while the app runs: hand the id to the page, which opens the complaint.
        if(ComplaintAlerts.intentComplaint(intent)!=null){queuedComplaint=ComplaintAlerts.intentComplaint(intent);dispatchComplaint();}
        // A tapped supervisor note while the app runs: open the home page, where the notes card waits for «قرأت».
        String noteUrl=ReviewAlerts.intentUrl(intent);if(noteUrl!=null&&web!=null)web.loadUrl(noteUrl);
        // A tapped notice while the app runs: its page (only the part after «#» changes, so nothing is reloaded and drafts stay).
        String noticeUrl=PhoneNotices.intentUrl(intent);if(noticeUrl!=null&&web!=null&&!noticeUrl.equals(web.getUrl()))web.loadUrl(noticeUrl);
        // 1.4.10: a tapped grouped nearby-projects reminder hands its projects to the page, which lists them (no reload, drafts stay).
        JSONObject group=ProjectProximity.groupDetail(intent);if(group!=null){queuedGroup=group;dispatchProximityGroup();}
        // A grouped reminder posted by 1.4.8/1.4.9 (no project list in it) still opens the project map.
        String groupUrl=ProjectProximity.groupUrl(intent);if(groupUrl!=null&&web!=null)web.loadUrl(groupUrl);}
    private String queuedServiceRequest,queuedComplaint;
    /** A tapped complaint alert while the page runs: hand the id to the page, which opens the complaint once its list holds it. */
    private void dispatchComplaint(){
        if(queuedComplaint==null||web==null||pageNonce.isEmpty()||!RouteRules.trusted(web.getUrl()))return;
        try{JSONObject detail=new JSONObject().put("id",queuedComplaint);web.evaluateJavascript("window.__gscoPendingComplaintOpen="+detail.toString()+";window.dispatchEvent(new CustomEvent('gsco-complaint-open',{detail:window.__gscoPendingComplaintOpen}));",null);}
        catch(Exception ignored){}
        queuedComplaint=null;
    }
    /** A tapped service alert while the page runs: hand the id to the page, which opens the request once its state holds it. */
    private void dispatchServiceRequest(){
        if(queuedServiceRequest==null||web==null||pageNonce.isEmpty()||!RouteRules.trusted(web.getUrl()))return;
        try{JSONObject detail=new JSONObject().put("id",queuedServiceRequest);web.evaluateJavascript("window.__gscoPendingServiceRequestOpen="+detail.toString()+";window.dispatchEvent(new CustomEvent('gsco-service-request-open',{detail:window.__gscoPendingServiceRequestOpen}));",null);}
        catch(Exception ignored){}
        queuedServiceRequest=null;
    }
    private void dispatchProximityGroup(){
        if(queuedGroup==null||web==null||pageNonce.isEmpty()||!RouteRules.trusted(web.getUrl()))return;
        web.evaluateJavascript("window.__gscoPendingProximityGroup="+queuedGroup.toString()+";window.dispatchEvent(new CustomEvent('gsco-proximity-group',{detail:window.__gscoPendingProximityGroup}));",null);
        queuedGroup=null;
    }
    private void dispatchProximity(){
        if(queuedProximity==null||web==null||pageNonce.isEmpty()||!RouteRules.trusted(web.getUrl()))return;
        try{JSONObject detail=new JSONObject().put("projectId",queuedProximity.getStringExtra(ProjectProximity.PROJECT)).put("memberId",queuedProximity.getStringExtra(ProjectProximity.MEMBER));
            web.evaluateJavascript("window.__gscoPendingProximityOpen="+detail.toString()+";window.dispatchEvent(new CustomEvent('gsco-proximity-open',{detail:window.__gscoPendingProximityOpen}));",null);queuedProximity=null;
        }catch(Exception ignored){queuedProximity=null;}
    }
    private boolean microphoneAllowed(){return checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;}
    private String currentPage(){return web==null?null:web.getUrl();}
    private String uploadDocument(){return pageNonce.isEmpty()?"":pageNonce+"|"+currentPage();}
    private void revokePhoto(Uri uri){if(uri!=null)revokeUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);}
    private void cancelPendingUpload(){
        Uri uri=pendingPhoto;pendingPhoto=null;
        if(uri!=null){revokePhoto(uri);CameraCaptureProvider.complete(this,uri,false);}
        chooser.cancel();
    }
    private void clearUploads(){
        cancelPendingUpload();
        for(Uri uri:deliveredPhotos){revokePhoto(uri);CameraCaptureProvider.complete(this,uri,false);}
        deliveredPhotos.clear();
    }
    private boolean validPhoto(Uri uri){
        try{
            File file=CameraCaptureProvider.file(this,uri);
            if(file.length()==0||file.length()>64L*1024*1024)return false;
            BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;
            BitmapFactory.decodeFile(file.getPath(),bounds);
            return bounds.outWidth>0&&bounds.outHeight>0&&"image/jpeg".equals(bounds.outMimeType);
        }catch(Exception invalid){return false;}
    }
    private void requestMicrophone(PermissionRequest request){
        // Do not overlap the existing location setup dialog with an unrelated Android permission request.
        if(chooser.active()||prepareReply!=null||awaitingBackgroundSettings||isFinishing()||isDestroyed()){request.deny();return;}
        boolean ask=microphone.request(new MicrophonePermission.Request(){
            public Object identity(){return request;}
            public String origin(){return request.getOrigin()==null?null:request.getOrigin().toString();}
            public String[] resources(){return request.getResources();}
            public void grantAudio(){request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});}
            public void deny(){request.deny();}
        },currentPage(),microphoneAllowed());
        if(ask){
            try{requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MICROPHONE);}
            catch(RuntimeException failure){microphone.permissionResult(currentPage(),false);}
        }
    }
    private String external(Uri uri){
        String scheme=uri.getScheme();
        if(!"https".equals(scheme)&&!"tel".equals(scheme)&&!"geo".equals(scheme)&&!"mailto".equals(scheme))return "هذا النوع من الروابط غير مسموح";
        try{Intent intent=new Intent("tel".equals(scheme)?Intent.ACTION_DIAL:Intent.ACTION_VIEW,uri);intent.addCategory(Intent.CATEGORY_BROWSABLE);startActivity(intent);return null;}
        catch(android.content.ActivityNotFoundException unavailable){return "لا يوجد تطبيق خرائط أو متصفح لفتح الاتجاهات على الجهاز";}
        catch(Exception failure){return "تعذر فتح التطبيق الخارجي؛ حاول مرة أخرى";}
    }
    private void installBridge(){
        String nonce=JSONObject.quote(pageNonce);
        String script="(()=>{if(window!==window.top||location.origin!=="+JSONObject.quote(RouteRules.ORIGIN)+")return;const nonce="+nonce+";let seq=0;const pending=new Map();"
                +"window.__gscoNativeComplete=(n,id,result,error)=>{if(n!==nonce)return;const entry=pending.get(id);if(!entry)return;pending.delete(id);clearTimeout(entry.timer);error?entry.reject(new Error(error)):entry.resolve(result);};"
                +"window.__gscoNative={request(method,payload={}){return new Promise((resolve,reject)=>{const id=String(++seq);const timer=setTimeout(()=>{pending.delete(id);reject(new Error('انتهت مهلة خدمة الموقع؛ تحقق من الحالة قبل إعادة المحاولة'));},90000);pending.set(id,{resolve,reject,timer});GSCONativeChannel.request(nonce,id,String(method),JSON.stringify(payload));});}};"
                +"window.__gscoUpdate={getAppVersion:()=>window.__gscoNative.request('getAppVersion'),getUpdateState:()=>window.__gscoNative.request('getUpdateState'),checkForUpdate:()=>window.__gscoNative.request('checkForUpdate'),requestUpdate:()=>window.__gscoNative.request('requestUpdate'),cancelUpdate:()=>window.__gscoNative.request('cancelUpdate'),deferUpdate:versionCode=>window.__gscoNative.request('deferUpdate',{versionCode})};"
                +"window.dispatchEvent(new CustomEvent('gsco:native-ready'));})();";
        web.evaluateJavascript(script,null);changed(RouteTracker.get(this).state());updateChanged(NativeUpdater.get(this).state());
    }
    private final class Bridge {
        @JavascriptInterface public void request(String nonce,String id,String method,String raw){
            if(raw==null||raw.length()>4096||id==null||id.length()>40)return;
            runOnUiThread(()->{
                if(pageNonce.isEmpty()||!pageNonce.equals(nonce)||!RouteRules.trusted(web.getUrl()))return;
                RouteTracker.Reply reply=(state,error)->respond(nonce,id,state,error);
                if(!resumed){
                    if("status".equals(method)||"directions".equals(method))reply.complete(RouteTracker.get(MainActivity.this).state(),"افتح التطبيق لمتابعة التوجه إلى العميل وفتح الاتجاهات");
                    return;
                }
                try{
                    JSONObject input=new JSONObject(raw);RouteTracker tracker=RouteTracker.get(MainActivity.this);
                    switch(method){
                        case "getAppVersion":reply.complete(NativeUpdater.get(MainActivity.this).appVersion(),null);break;
                        case "getUpdateState":reply.complete(NativeUpdater.get(MainActivity.this).state(),null);break;
                        case "checkForUpdate":NativeUpdater.get(MainActivity.this).check(true);reply.complete(NativeUpdater.get(MainActivity.this).state(),null);break;
                        case "requestUpdate":
                            if(chooser.active()||prepareReply!=null||awaitingBackgroundSettings||microphone.waitingForAndroid()){reply.complete(NativeUpdater.get(MainActivity.this).state(),"أكمل نافذة الكاميرا أو الأذونات المفتوحة ثم أعد المحاولة");break;}
                            NativeUpdater.get(MainActivity.this).requestUpdate();reply.complete(NativeUpdater.get(MainActivity.this).state(),null);break;
                        case "cancelUpdate":NativeUpdater.get(MainActivity.this).cancel();reply.complete(NativeUpdater.get(MainActivity.this).state(),null);break;
                        case "deferUpdate":NativeUpdater.get(MainActivity.this).defer();reply.complete(NativeUpdater.get(MainActivity.this).state(),null);break;
                        case "prepare":prepare(reply,input.optBoolean("continuous",false));break;
                        case "openPermissionSettings":openPermissionSettings(input.optString("target"),reply);break;
                        case "haptic":touch(input.optString("kind"));reply.complete(new JSONObject(),null);break;
                        case "enroll":tracker.enroll(input.optString("memberId"),reply);break;
                        case "start":tracker.start(input.optString("memberId"),input.isNull("stopId")?null:input.optString("stopId"),reply);break;
                        case "status":reply.complete(tracker.state(),null);break;
                        case "flush":tracker.flush(reply);break;
                        case "stop":tracker.stop(reply);break;
                        case "logout":clearUploads();ServiceAlerts.get(MainActivity.this).logout();ReviewAlerts.get(MainActivity.this).logout();ComplaintAlerts.get(MainActivity.this).logout();PhoneNotices.get(MainActivity.this).logout();AlertCheckJob.cancel(MainActivity.this);tracker.logout(reply);break;
                        case "directions":
                            try{
                                if(!(input.opt("latitude") instanceof Number)||!(input.opt("longitude") instanceof Number))throw new IllegalArgumentException("موقع العميل غير صالح");
                                String url=tracker.directions(input.optString("memberId"),input.optString("stopId"),input.getDouble("latitude"),input.getDouble("longitude"));
                                reply.complete(tracker.state(),external(Uri.parse(url)));
                            }catch(IllegalArgumentException invalid){reply.complete(tracker.state(),invalid.getMessage());}
                            break;
                        default:reply.complete(tracker.state(),"إجراء غير معروف");
                    }
                }catch(Exception failure){reply.complete(RouteTracker.get(MainActivity.this).state(),"طلب غير صالح");}
            });
        }
    }
    private void respond(String nonce,String id,JSONObject state,String error){
        if(web==null||!nonce.equals(pageNonce)||!RouteRules.trusted(web.getUrl()))return;
        PermissionReadiness.decorate(this,state);
        web.evaluateJavascript("window.__gscoNativeComplete&&window.__gscoNativeComplete("+JSONObject.quote(nonce)+","+JSONObject.quote(id)+","+state.toString()+","+(error==null?"null":JSONObject.quote(error))+")",null);
    }
    /** The light touch after an important action of the page went through or was refused (lib/crm/haptics.ts). The view asks the phone for its own answer, so the
     * phone's touch vibration setting decides, no permission is needed and nothing else is started. */
    private void touch(String kind){
        boolean refused="refused".equals(kind);if(!refused&&!"done".equals(kind))return;
        web.performHapticFeedback(Build.VERSION.SDK_INT>=30?(refused?HapticFeedbackConstants.REJECT:HapticFeedbackConstants.CONFIRM):(refused?HapticFeedbackConstants.LONG_PRESS:HapticFeedbackConstants.VIRTUAL_KEY));
    }
    /** Explicit page button only; status and resume never open Android UI. */
    private void openPermissionSettings(String target,RouteTracker.Reply reply){
        if(chooser.active()||prepareReply!=null||awaitingBackgroundSettings||awaitingBatterySettings||microphone.waitingForAndroid()){
            reply.complete(RouteTracker.get(this).state(),"أكمل نافذة الأذونات أو الكاميرا المفتوحة ثم أعد المحاولة");return;
        }
        Intent intent;
        switch(target){
            // 1.4.10: the battery-optimisation exemption, then (Honor/Huawei) the maker's own launch manager; each falls back to settings.
            case "battery":openFirst(reply,batteryIntent(),new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),appDetails());return;
            case "autostart":openFirst(reply,
                    new Intent().setComponent(new android.content.ComponentName("com.hihonor.systemmanager","com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity")),
                    new Intent().setComponent(new android.content.ComponentName("com.huawei.systemmanager","com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity")),
                    new Intent().setComponent(new android.content.ComponentName("com.huawei.systemmanager","com.huawei.systemmanager.optimize.process.ProtectActivity")),
                    new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),appDetails());return;
            case "location":intent=new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);break;
            case "app":intent=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));break;
            case "notifications":
                String channel=PermissionReadiness.blockedNotificationChannel(this);
                intent=new Intent(channel.isEmpty()?Settings.ACTION_APP_NOTIFICATION_SETTINGS:Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
                if(!channel.isEmpty())intent.putExtra(Settings.EXTRA_CHANNEL_ID,channel);
                break;
            default:reply.complete(RouteTracker.get(this).state(),"إعداد غير مسموح");return;
        }
        try{startActivity(intent);reply.complete(RouteTracker.get(this).state(),null);}
        catch(RuntimeException unavailable){reply.complete(RouteTracker.get(this).state(),"تعذر فتح الإعدادات؛ افتح إعدادات تطبيق يورست من إعدادات الجهاز");}
    }
    private Intent appDetails(){return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));}
    private Intent batteryIntent(){return new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,Uri.parse("package:"+getPackageName()));}
    /** Starts the first screen this device has; the page's own button is the only caller. */
    private void openFirst(RouteTracker.Reply reply,Intent... candidates){
        for(Intent candidate:candidates){try{startActivity(candidate);reply.complete(RouteTracker.get(this).state(),null);return;}catch(RuntimeException unavailable){/* next screen */}}
        reply.complete(RouteTracker.get(this).state(),"تعذر فتح الإعدادات؛ افتح إعدادات تطبيق يورست من إعدادات الجهاز");
    }
    private void prepare(RouteTracker.Reply reply){prepare(reply,false);}
    private void prepare(RouteTracker.Reply reply,boolean continuous){
        if(chooser.active()){reply.complete(RouteTracker.get(this).state(),"أكمل التقاط الصورة أو اختيار الملف ثم أعد المحاولة");return;}
        if(microphone.waitingForAndroid()){reply.complete(RouteTracker.get(this).state(),"راجع نافذة إذن الميكروفون المفتوحة، ثم أعد المحاولة");return;}
        if(prepareReply!=null){reply.complete(RouteTracker.get(this).state(),"راجع نافذة إذن الموقع المفتوحة");return;}
        prepareReply=reply;prepareContinuous=continuous;
        if(continuous&&!getSharedPreferences("native",0).getBoolean("continuousConsentV1",false)){
            new AlertDialog.Builder(this).setTitle("تسجيل خط السير من 6 صباحًا إلى 6 مساءً")
                    .setMessage("بعد تفعيل التسجيل لحسابك، يجمع تطبيق يورست موقع جهازك وخط السير والتوقفات يوميًا من 6 صباحًا حتى قبل 6 مساءً بتوقيت السعودية ما عدا الجمعة فقط، حتى عند قفل الشاشة أو استخدام تطبيق آخر. لا يتم جمع الموقع خارج هذه الفترة. يراها المشرف ومدير المبيعات حسب صلاحياتهم. يبقى إشعار أندرويد ظاهرًا أثناء الانتظار، ويستأنف التسجيل في السادسة صباحًا من يوم العمل التالي إذا سمح النظام. يتطلب ذلك السماح بالموقع الدقيق طوال الوقت. تسجيل الخروج أو سحب الأذونات أو إيقاف التطبيق من أندرويد يوقف الجمع، وقد يتطلب الاستئناف فتح التطبيق. تحفظ نقاط وقت العمل غير المرفوعة داخل التطبيق لمدة تصل إلى 48 ساعة لرفعها عند الاتصال، حتى بعد انتهاء الفترة. لا يبدأ التسجيل قبل موافقتك وتفعيل حسابك.")
                    .setCancelable(false).setPositiveButton("موافق، إعداد التسجيل اليومي",(dialog,which)->{getSharedPreferences("native",0).edit().putBoolean("continuousConsentV1",true).putBoolean("consent",true).apply();permissions();})
                    .setNegativeButton("ليس الآن",(dialog,which)->prepared("لم يبدأ التسجيل؛ يلزم الموافقة على تسجيل الموقع من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة")).show();
        }else if(!continuous&&!getSharedPreferences("native",0).getBoolean("consent",false)){
            new AlertDialog.Builder(this).setTitle("تسجيل خط السير أثناء العمل")
                    .setMessage("عند بدء أول زيارة، يجمع تطبيق يورست موقع جهازك حتى أثناء استخدام تطبيق آخر أو قفل الشاشة، لتسجيل التحرك والوصول والمغادرة وعرضها للمشرف ومدير المبيعات. يعمل فقط من 6 صباحًا حتى قبل 6 مساءً بتوقيت السعودية ما عدا الجمعة، ويتوقف أيضًا عند إنهاء يوم العمل أو تسجيل الخروج. يظهر إشعار أثناء التسجيل ويمكنك إنهاء اليوم منه. النقاط غير المرفوعة تحفظ داخل التطبيق وتُرفع عند الاتصال؛ لا يبدأ التسجيل قبل موافقتك.")
                    .setCancelable(false).setPositiveButton("موافق، إعداد الأذونات",(dialog,which)->{getSharedPreferences("native",0).edit().putBoolean("consent",true).apply();permissions();})
                    .setNegativeButton("ليس الآن",(dialog,which)->prepared("لم يبدأ تسجيل خط السير؛ يلزم الموافقة أولًا")).show();
        }else permissions();
    }
    private void permissions(){
        ArrayList<String> required=new ArrayList<>();
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){required.add(Manifest.permission.ACCESS_COARSE_LOCATION);required.add(Manifest.permission.ACCESS_FINE_LOCATION);}
        getSharedPreferences("native",0).edit().putBoolean("asked",true).apply();
        if(required.isEmpty())notificationPermissions();else requestPermissions(required.toArray(new String[0]),PERMISSIONS);
    }
    private void notificationPermissions(){
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATIONS);return;
        }
        if(prepareContinuous&&!PermissionReadiness.notificationsEnabled(this)){prepared("فعّل إشعارات يورست وقنوات خط السير والعملاء القريبين من إعدادات الجهاز");return;}
        backgroundPermissions();
    }
    private void completePreparation(){
        if(prepareContinuous&&!PermissionReadiness.notificationsEnabled(this)){prepared("فعّل إشعارات يورست وقنوات خط السير والعملاء القريبين من إعدادات الجهاز");return;}
        if(prepareContinuous&&!PermissionReadiness.locationServicesEnabled(this)){prepared("شغّل الموقع من إعدادات الجهاز ثم ارجع إلى التطبيق");return;}
        if(prepareContinuous&&!PermissionReadiness.batteryOptimizationIgnored(this)){batteryPermission();return;}
        prepared(null);
    }
    /** 1.4.10 (owner 2026-12-02): ask Android to exempt the app from battery optimisation, with the Honor/Huawei launch-manager step. */
    private void batteryPermission(){
        String maker=PermissionReadiness.deviceMaker(Build.MANUFACTURER,Build.BRAND);
        new AlertDialog.Builder(this).setTitle(PermissionReadiness.BATTERY_TITLE)
                .setMessage(PermissionReadiness.BATTERY_TEXT+(maker.isEmpty()?"":"\n\n"+PermissionReadiness.HONOR_HINT))
                .setCancelable(false).setPositiveButton("السماح",(dialog,which)->{awaitingBatterySettings=true;try{startActivity(batteryIntent());}catch(RuntimeException failure){try{startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));}catch(RuntimeException unavailable){awaitingBatterySettings=false;prepared(PermissionReadiness.BATTERY_REFUSED);}}})
                .setNegativeButton("ليس الآن",(dialog,which)->prepared(PermissionReadiness.BATTERY_REFUSED)).show();
    }
    private void backgroundPermissions(){
        if(!prepareContinuous||ContinuousRouteTracker.backgroundGranted(this)){completePreparation();return;}
        getSharedPreferences("native",0).edit().putBoolean("backgroundAsked",true).apply();
        if(Build.VERSION.SDK_INT==29){requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION},BACKGROUND_LOCATION);return;}
        new AlertDialog.Builder(this).setTitle("السماح بالموقع طوال الوقت")
                .setMessage("في إعدادات تطبيق يورست اختر الأذونات ← الموقع ← السماح طوال الوقت (Allow all the time)، مع تفعيل الموقع الدقيق. هذا ضروري لاستئناف التسجيل من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة عند عدم فتح التطبيق وبعد إعادة تشغيل الجهاز؛ لا يتم جمع الموقع خارج هذه الفترة.")
                .setCancelable(false).setPositiveButton("فتح إعدادات الموقع",(dialog,which)->{awaitingBackgroundSettings=true;try{startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}catch(RuntimeException failure){awaitingBackgroundSettings=false;prepared("تعذر فتح الإعدادات؛ فعّل إذن الموقع طوال الوقت من إعدادات الجهاز");}})
                .setNegativeButton("ليس الآن",(dialog,which)->prepared("يلزم السماح بالموقع طوال الوقت لتفعيل التسجيل من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة")).show();
    }
    private void prepared(String error){RouteTracker.Reply reply=prepareReply;prepareReply=null;prepareContinuous=false;if(reply!=null)reply.complete(RouteTracker.get(this).state(),error);changed(RouteTracker.get(this).state());}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
        super.onRequestPermissionsResult(request,permissions,results);
        if(request==MICROPHONE){
            boolean allowed=false;
            for(int i=0;i<permissions.length&&i<results.length;i++)if(Manifest.permission.RECORD_AUDIO.equals(permissions[i]))allowed=results[i]==PackageManager.PERMISSION_GRANTED;
            microphone.permissionResult(currentPage(),allowed&&microphoneAllowed());return;
        }
        if(request==BACKGROUND_LOCATION){if(ContinuousRouteTracker.backgroundGranted(this))completePreparation();else prepared("يلزم السماح بالموقع طوال الوقت لتفعيل التسجيل من 6 صباحًا إلى 6 مساءً بتوقيت السعودية ما عدا الجمعة");return;}
        if(request==PERMISSIONS){if(PermissionReadiness.preciseLocationGranted(this))notificationPermissions();else prepared("يلزم الموقع الدقيق لتسجيل خط السير؛ فعّله من إعدادات تطبيق يورست");return;}
        if(request==NOTIFICATIONS){if(PermissionReadiness.notificationsEnabled(this))backgroundPermissions();else prepared("يلزم السماح بإشعارات يورست لتسجيل خط السير؛ فعّلها من إعدادات التطبيق");}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(NativeUpdater.get(this).activityResult(request,result))return;
        if(!chooser.owns(request))return;
        ArrayList<Uri> selected=new ArrayList<>();
        boolean current=chooser.matches(request,currentPage(),uploadDocument());
        if(pendingPhoto!=null){
            Uri uri=pendingPhoto;pendingPhoto=null;
            // With EXTRA_OUTPUT a successful camera commonly returns a null Intent. Never use a thumbnail or returned URI.
            revokePhoto(uri);
            boolean valid=current&&result==RESULT_OK&&validPhoto(uri);
            CameraCaptureProvider.complete(this,uri,valid);
            if(valid){deliveredPhotos.add(uri);selected.add(uri);}
            else if(current&&result==RESULT_OK)Toast.makeText(this,"لم تُحفظ الصورة. التقطها مرة أخرى.",Toast.LENGTH_LONG).show();
        }else if(current&&result==RESULT_OK&&data!=null){
            if(data.getClipData()!=null){for(int i=0;i<Math.min(20,data.getClipData().getItemCount());i++){Uri uri=data.getClipData().getItemAt(i).getUri();if(selectableDocument(uri))selected.add(uri);}}
            else if(selectableDocument(data.getData()))selected.add(data.getData());
        }
        chooser.finish(request,currentPage(),uploadDocument(),selected.isEmpty()?null:selected.toArray(new Uri[0]));
    }
    private boolean selectableDocument(Uri uri){return uri!=null&&"content".equals(uri.getScheme())&&!CameraCaptureProvider.authority(this).equals(uri.getAuthority());}
    @Override protected void onSaveInstanceState(Bundle out){out.putInt("chooserSequence",chooser.sequence());super.onSaveInstanceState(out);}
    @Override public void changed(JSONObject state){PermissionReadiness.decorate(this,state);if(web!=null&&!pageNonce.isEmpty()&&RouteRules.trusted(web.getUrl()))web.evaluateJavascript("window.dispatchEvent(new CustomEvent('gsco:native-state',{detail:"+state.toString()+"}))",null);}
    @Override public void updateChanged(JSONObject state){if(web!=null&&!pageNonce.isEmpty()&&RouteRules.trusted(web.getUrl()))web.evaluateJavascript("window.dispatchEvent(new CustomEvent('gsco:update-state',{detail:"+state.toString()+"}))",null);}
    @Override protected void onResume(){super.onResume();resumed=true;NativeUpdater.get(this).resume();ServiceAlerts.get(this).pollNow();ReviewAlerts.get(this).pollNow();ComplaintAlerts.get(this).pollNow();PhoneNotices.get(this).pollNow();AlertCheckJob.schedule(this);microphone.resume(currentPage(),microphoneAllowed());RouteTracker.get(this).addListener(this);RouteTracker.get(this).flush(null);ContinuousRouteTracker.get(this).resumeFromForeground();if(awaitingBackgroundSettings){awaitingBackgroundSettings=false;if(ContinuousRouteTracker.backgroundGranted(this)&&RouteTracker.get(this).permission())completePreparation();else prepared("لم يتم منح الموقع الدقيق طوال الوقت؛ فعّله من إعدادات التطبيق");}
        else if(awaitingBatterySettings){awaitingBatterySettings=false;if(PermissionReadiness.batteryOptimizationIgnored(this))completePreparation();else prepared(PermissionReadiness.BATTERY_REFUSED);}
        // 1.4.10: back from Android settings (battery, launch manager), the page sees the current permissions without a tap.
        else changed(RouteTracker.get(this).state());}
    @Override protected void onPause(){resumed=false;NativeUpdater.get(this).pause();microphone.pause();RouteTracker.get(this).removeListener(this);CookieManager.getInstance().flush();super.onPause();}
    /** A member who signed in and left the app without coming back to it: no feed knows him yet, so the background check would stay off. His own
     * notices are asked for once as he leaves, and the check starts when they answered for him. */
    @Override protected void onStop(){microphone.stop();super.onStop();if(!AlertCheckJob.signedIn(this))PhoneNotices.get(this).pollThen(()->{if(AlertCheckJob.signedIn(this))AlertCheckJob.schedule(this);});}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){NativeUpdater.get(this).detach(this);microphone.destroy();RouteTracker.get(this).removeListener(this);clearUploads();chooser.destroy();if(web!=null){pageNonce="";web.removeJavascriptInterface("GSCONativeChannel");web.destroy();web=null;}super.onDestroy();}
}
