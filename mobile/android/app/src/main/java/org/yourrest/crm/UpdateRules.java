package org.yourrest.crm;

import java.net.URI;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;

/** Platform-independent release identity, integrity, timing and retry rules. */
final class UpdateRules {
    static final String PACKAGE="org.yourrest.crm";
    static final String ORIGIN="https://crm.yourrest.org";
    static final String MANIFEST=ORIGIN+"/downloads/android-release.json";
    static final String CERTIFICATE="1d49b33c2c3039c1c7f3849d91a7890e81616211df9a4958dc470584acc1ff50";
    static final long CHECK_INTERVAL=6L*60*60*1000, RETRY_INTERVAL=15L*60*1000, DEFER_INTERVAL=24L*60*60*1000;
    static final long MAX_APK_BYTES=128L*1024*1024, SPACE_MARGIN=16L*1024*1024;
    static final class Release {
        final String packageName,versionName,apkUrl,sha256,certificateSha256;
        final long versionCode,sizeBytes;
        Release(String pkg,String name,long code,String url,long size,String hash,String cert){
            packageName=pkg;versionName=name;versionCode=code;apkUrl=url;sizeBytes=size;
            sha256=hash;certificateSha256=cert;
            if(!PACKAGE.equals(pkg)||name==null||!name.matches("[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}")||code<1||code>2100000000L)throw new IllegalArgumentException("Invalid release identity");
            if(size<1||size>MAX_APK_BYTES||hash==null||!hash.matches("[0-9a-f]{64}")||!CERTIFICATE.equals(cert))throw new IllegalArgumentException("Invalid release integrity");
            if(!trusted(url)||!url.equals(ORIGIN+"/downloads/gsco-crm-android-v"+name+"-"+code+".apk"))throw new IllegalArgumentException("Untrusted APK URL");
        }
    }
    static boolean trusted(String url){
        if(url==null)return false;
        try{
            URI uri=new URI(url);
            return "https".equals(uri.getScheme())&&"crm.yourrest.org".equals(uri.getHost())&&uri.getPort()==-1&&uri.getUserInfo()==null&&uri.getFragment()==null&&uri.getRawQuery()==null&&uri.getRawPath()!=null&&uri.getRawPath().matches("/downloads/[A-Za-z0-9._-]+")&&!uri.getRawPath().contains("..");
        }catch(Exception invalid){return false;}
    }
    /** Android 9 and 10 fill an archive's signers only through the legacy GET_SIGNATURES request (AOSP android-9.0.0 and
     * android-10.0.0 PackageManager.getPackageArchiveInfo), and some vendor builds never fill signingInfo at all; the modern
     * list is preferred when present and the legacy array is the fallback (1.4.6, after the Huawei tablets refused 1.4.5). */
    static <T> T[] firstPresent(T[] preferred,T[] fallback){return preferred!=null&&preferred.length>0?preferred:fallback;}
    static final String GENERIC_FAILURE="هوية التطبيق أو توقيعه غير مطابقين. تم رفض التحديث؛ لا تحذف التطبيق الحالي.";
    /** The refusal dialog names the actual reason instead of one generic line (1.4.6). */
    static String failureReason(String message){
        if(message==null)return GENERIC_FAILURE;
        if(message.contains("Missing APK signer"))return "تعذر قراءة توقيع ملف التحديث على هذا الجهاز. تم رفض التحديث؛ لا تحذف التطبيق الحالي.";
        if(message.contains("signing certificate"))return "توقيع ملف التحديث لا يطابق توقيع التطبيق المثبت. تم رفض التحديث؛ لا تحذف التطبيق الحالي.";
        if(message.contains("identity"))return "بيانات ملف التحديث (الاسم أو رقم الإصدار) لا تطابق الإعلان المنشور. تم رفض التحديث.";
        if(message.contains("integrity"))return "ملف التحديث وصل ناقصًا أو متغيرًا. أعد المحاولة على شبكة أفضل.";
        if(message.contains("not newer"))return "الإصدار المنزّل ليس أحدث من المثبت. تم رفض التحديث.";
        return GENERIC_FAILURE;
    }
    static boolean due(long now,long last,boolean failed){return last<=0||now<last||now-last>=(failed?RETRY_INTERVAL:CHECK_INTERVAL);}
    static boolean available(long installed,long published){return installed>0&&published>installed;}
    static boolean deferred(long now,long release,long deferredVersion,long until){return release==deferredVersion&&until>now&&until-now<=DEFER_INTERVAL;}
    static boolean installed(long current,long pending){return pending>0&&current>=pending;}
    static boolean enoughSpace(long free,long size){return size>0&&size<=MAX_APK_BYTES&&free>=size*2+SPACE_MARGIN;}
    static void verify(Release release,long installed,String pkg,long code,String name,long bytes,String hash,String[] apkSigners,String[] installedSigners){
        if(!available(installed,release.versionCode))throw new IllegalArgumentException("Release is not newer");
        if(!release.packageName.equals(pkg)||release.versionCode!=code||!release.versionName.equals(name))throw new IllegalArgumentException("APK identity mismatch");
        if(bytes!=release.sizeBytes||!constantEquals(release.sha256,hash))throw new IllegalArgumentException("APK integrity mismatch");
        if(apkSigners==null||installedSigners==null||apkSigners.length!=1||installedSigners.length!=1||!constantEquals(release.certificateSha256,apkSigners[0])||!Arrays.equals(apkSigners,installedSigners))throw new IllegalArgumentException("APK signing certificate mismatch");
    }
    static String hex(byte[] bytes){StringBuilder out=new StringBuilder();for(byte item:bytes)out.append(String.format(Locale.ROOT,"%02x",item&255));return out.toString();}
    static boolean constantEquals(String a,String b){return a!=null&&b!=null&&MessageDigest.isEqual(a.getBytes(java.nio.charset.StandardCharsets.US_ASCII),b.getBytes(java.nio.charset.StandardCharsets.US_ASCII));}
}
