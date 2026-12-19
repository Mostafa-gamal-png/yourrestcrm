package org.yourrest.crm;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

/** Executes production update policy and production streaming, not an Android installer mock. */
public final class UpdateRulesCheck {
    private static int checks;
    private static final String HASH="a".repeat(64),CERT=UpdateRules.CERTIFICATE,URL=UpdateRules.ORIGIN+"/downloads/gsco-crm-android-v1.3.0-6.apk";
    private static void check(boolean result){checks++;if(!result)throw new AssertionError("Update check "+checks);}
    private interface Action { void run() throws Exception; }
    private static void rejected(Action action)throws Exception {try{action.run();throw new AssertionError("Unsafe update accepted");}catch(IllegalArgumentException|IOException expected){checks++;}}
    private static UpdateRules.Release release(){return new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",6,URL,20,HASH,CERT);}
    private static void verify(UpdateRules.Release release,long installed,String pkg,long code,String name,long size,String hash,String[] actual,String[] own){UpdateRules.verify(release,installed,pkg,code,name,size,hash,actual,own);}
    public static void main(String[] args)throws Exception {
        check(UpdateRules.trusted(URL));check(UpdateRules.trusted(UpdateRules.MANIFEST));
        for(String unsafe:new String[]{null,"","http://crm.yourrest.org/downloads/app.apk","https://evil.test/downloads/app.apk","https://crm.yourrest.org.evil.test/downloads/app.apk","https://user@crm.yourrest.org/downloads/app.apk","https://crm.yourrest.org:443/downloads/app.apk","https://crm.yourrest.org/downloads/app.apk?token=x","https://crm.yourrest.org/downloads/app.apk#x","https://crm.yourrest.org/downloads/../app.apk","https://crm.yourrest.org/downloads/%2e%2e%2Fapp.apk","https://crm.yourrest.org/downloads/%61pp.apk","https://crm.yourrest.org/downloads/sub/app.apk","https://crm.yourrest.org//downloads/app.apk","file:///downloads/app.apk","content://org.yourrest.crm.updates/file.apk","https://crm.yourrest.org/downloads\\app.apk","https://crm.yourrest.org/downloads/..apk"})check(!UpdateRules.trusted(unsafe));
        UpdateRules.Release target=release();check(target.versionCode==6);
        for(String name:new String[]{"",null,"1.3","1.3.0-beta","1.3.0/evil","100000.0.0"})rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,name,6,URL,20,HASH,CERT));
        rejected(()->new UpdateRules.Release("com.yourrest.crm","1.3.0",6,URL,20,HASH,CERT));
        // The app's own identity; a sister company's package and server are refused.
        check("org.yourrest.crm".equals(UpdateRules.PACKAGE)&&"https://crm.yourrest.org".equals(UpdateRules.ORIGIN));
        for(String sister:new String[]{"com.gsco"+"invest.crm","com.gscotrade.crm","net.sadeemco.sales"})if(!sister.equals(UpdateRules.PACKAGE))rejected(()->new UpdateRules.Release(sister,"1.3.0",6,URL,20,HASH,CERT));
        for(String sister:new String[]{"crm.gsco"+"invest.com","crm.gscotrade.com","sales.sadeemco.net"})
            check(("https://"+sister).equals(UpdateRules.ORIGIN)==UpdateRules.trusted("https://"+sister+"/downloads/gsco-crm-android-v1.3.0-6.apk"));
        for(long code:new long[]{0,-1,2100000001L})rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",code,URL,20,HASH,CERT));
        for(long bytes:new long[]{0,-1,UpdateRules.MAX_APK_BYTES+1})rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",6,URL,bytes,HASH,CERT));
        for(String hash:new String[]{"",null,"A".repeat(64),"a".repeat(63),"g".repeat(64)})rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",6,URL,20,hash,CERT));
        rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",6,URL,20,HASH,"b".repeat(64)));
        for(String wrong:new String[]{UpdateRules.ORIGIN+"/downloads/gsco-crm-android.apk",URL.replace("1.3.0","1.4.0"),URL.replace("-6.apk","-7.apk")})rejected(()->new UpdateRules.Release(UpdateRules.PACKAGE,"1.3.0",6,wrong,20,HASH,CERT));
        verify(target,5,UpdateRules.PACKAGE,6,"1.3.0",20,HASH,new String[]{CERT},new String[]{CERT});checks++;
        rejected(()->verify(target,6,UpdateRules.PACKAGE,6,"1.3.0",20,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,7,UpdateRules.PACKAGE,6,"1.3.0",20,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,5,"com.other.app",6,"1.3.0",20,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,5,UpdateRules.PACKAGE,5,"1.3.0",20,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,5,UpdateRules.PACKAGE,6,"1.2.2",20,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,5,UpdateRules.PACKAGE,6,"1.3.0",19,HASH,new String[]{CERT},new String[]{CERT}));
        rejected(()->verify(target,5,UpdateRules.PACKAGE,6,"1.3.0",20,"b".repeat(64),new String[]{CERT},new String[]{CERT}));
        for(String[] invalid:new String[][]{null,{}, {"b".repeat(64)},{CERT,"b".repeat(64)}}){
            rejected(()->verify(target,5,UpdateRules.PACKAGE,6,"1.3.0",20,HASH,invalid,new String[]{CERT}));
            rejected(()->verify(target,5,UpdateRules.PACKAGE,6,"1.3.0",20,HASH,new String[]{CERT},invalid));
        }
        check(!UpdateRules.available(0,6));check(UpdateRules.available(5,6));check(!UpdateRules.available(6,6));check(!UpdateRules.available(7,6));
        long now=2000000000L;
        check(UpdateRules.due(now,0,false));check(!UpdateRules.due(now,now-1000,false));check(UpdateRules.due(now,now-UpdateRules.CHECK_INTERVAL,false));check(UpdateRules.due(now,now-UpdateRules.RETRY_INTERVAL,true));check(!UpdateRules.due(now,now-UpdateRules.RETRY_INTERVAL+1,true));check(UpdateRules.due(now,now+1,false));
        check(UpdateRules.deferred(now,6,6,now+UpdateRules.DEFER_INTERVAL));check(!UpdateRules.deferred(now,7,6,now+100));check(!UpdateRules.deferred(now,6,6,now));check(!UpdateRules.deferred(now,6,6,now+UpdateRules.DEFER_INTERVAL+1));
        // Neither a click nor bytes nor installer RESULT_OK enters this rule: real current package version is required.
        check(!UpdateRules.installed(5,6));check(!UpdateRules.installed(5,0));check(UpdateRules.installed(6,6));check(UpdateRules.installed(7,6));
        check(UpdateRules.enoughSpace(20*2+UpdateRules.SPACE_MARGIN,20));check(!UpdateRules.enoughSpace(20*2+UpdateRules.SPACE_MARGIN-1,20));check(!UpdateRules.enoughSpace(Long.MAX_VALUE,-1));
        byte[] payload=new byte[200000];for(int i=0;i<payload.length;i++)payload[i]=(byte)(i*31);String hash=UpdateRules.hex(MessageDigest.getInstance("SHA-256").digest(payload));
        ByteArrayOutputStream downloaded=new ByteArrayOutputStream();int[] progress={-1,0};
        check(UpdateDownload.copy(new ByteArrayInputStream(payload),downloaded,payload.length,hash,()->false,(bytes,pct)->{check(pct>=progress[0]&&pct<=100);check(bytes>0&&bytes<=payload.length);progress[0]=pct;progress[1]++;})==payload.length);
        check(Arrays.equals(payload,downloaded.toByteArray()));check(progress[0]==100&&progress[1]>1);
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(payload),new ByteArrayOutputStream(),payload.length,HASH,()->false,(bytes,pct)->{}));
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(Arrays.copyOf(payload,payload.length-1)),new ByteArrayOutputStream(),payload.length,hash,()->false,(bytes,pct)->{}));
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(payload),new ByteArrayOutputStream(),payload.length-1,hash,()->false,(bytes,pct)->{}));
        AtomicBoolean cancelled=new AtomicBoolean();
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(payload),new ByteArrayOutputStream(),payload.length,hash,cancelled::get,(bytes,pct)->cancelled.set(true)));
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(payload),new ByteArrayOutputStream(),payload.length,hash,()->true,(bytes,pct)->{}));
        InputStream disconnected=new ByteArrayInputStream(payload){private int calls;@Override public int read(byte[] data,int offset,int size){if(++calls>1)throw new RuntimeException("Network disconnected");return super.read(data,offset,size);}};
        try{UpdateDownload.copy(disconnected,new ByteArrayOutputStream(),payload.length,hash,()->false,(bytes,pct)->{});throw new AssertionError("Disconnected stream succeeded");}catch(RuntimeException expected){checks++;}
        // A new attempt is clean and succeeds after cancellation/network failure.
        downloaded=new ByteArrayOutputStream();check(UpdateDownload.copy(new ByteArrayInputStream(payload),downloaded,payload.length,hash,()->false,(bytes,pct)->{})==payload.length);check(Arrays.equals(payload,downloaded.toByteArray()));
        java.io.OutputStream fullDisk=new java.io.OutputStream(){public void write(int b)throws IOException{throw new IOException("No space left");}};
        rejected(()->UpdateDownload.copy(new ByteArrayInputStream(payload),fullDisk,payload.length,hash,()->false,(bytes,pct)->{}));
        check(UpdateRules.constantEquals(HASH,HASH));check(!UpdateRules.constantEquals(HASH,null));check(!UpdateRules.constantEquals(HASH,"b".repeat(64)));
        // 1.4.6: Android 9/10 expose an archive's signers only through the legacy array; the modern list wins when present.
        check(Arrays.equals(UpdateRules.firstPresent(new String[]{"m"},new String[]{"l"}),new String[]{"m"}));
        check(Arrays.equals(UpdateRules.firstPresent(null,new String[]{"l"}),new String[]{"l"}));
        check(Arrays.equals(UpdateRules.firstPresent(new String[]{},new String[]{"l"}),new String[]{"l"}));
        check(UpdateRules.firstPresent(null,null)==null);
        check(UpdateRules.failureReason("Missing APK signer").contains("تعذر قراءة توقيع"));
        check(UpdateRules.failureReason("APK signing certificate mismatch").contains("لا يطابق توقيع التطبيق المثبت"));
        check(UpdateRules.failureReason("APK identity mismatch").contains("الإعلان المنشور"));
        check(UpdateRules.failureReason("APK integrity mismatch").contains("ناقصًا"));
        check(UpdateRules.failureReason("Release is not newer").contains("ليس أحدث"));
        check(UpdateRules.failureReason(null).equals(UpdateRules.GENERIC_FAILURE)&&UpdateRules.failureReason("weird").equals(UpdateRules.GENERIC_FAILURE));
        for(String reason:new String[]{UpdateRules.failureReason("Missing APK signer"),UpdateRules.failureReason("APK signing certificate mismatch"),UpdateRules.GENERIC_FAILURE})check(reason.contains("لا تحذف التطبيق الحالي"));
        System.out.println("Android update identity, timing and real transfer fault injection: "+checks+" checks passed (Android installer and phone lifecycle not emulated)");
    }
}
