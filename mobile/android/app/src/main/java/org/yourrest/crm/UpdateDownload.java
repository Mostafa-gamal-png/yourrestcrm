package org.yourrest.crm;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;

/** Bounded, cancellable streaming shared by Android and real JVM fault-injection tests. */
final class UpdateDownload {
    interface Cancellation { boolean cancelled(); }
    interface Progress { void changed(long bytes,int percent); }
    static long copy(InputStream input,OutputStream output,long expected,String sha256,Cancellation cancellation,Progress progress)throws IOException {
        if(expected<1||expected>UpdateRules.MAX_APK_BYTES||sha256==null||!sha256.matches("[0-9a-f]{64}"))throw new IOException("Invalid download contract");
        try{
            MessageDigest hash=MessageDigest.getInstance("SHA-256");long total=0;int last=-1;
            byte[] buffer=new byte[65536];
            while(true){
                if(cancellation.cancelled())throw new IOException("Download cancelled");
                int count=input.read(buffer);if(count<0)break;if(count==0)continue;
                total+=count;if(total>expected)throw new IOException("APK exceeds declared size");
                output.write(buffer,0,count);hash.update(buffer,0,count);
                int percentage=(int)(total*100/expected);if(percentage!=last){last=percentage;progress.changed(total,percentage);}
            }
            if(cancellation.cancelled())throw new IOException("Download cancelled");
            if(total!=expected||!UpdateRules.constantEquals(sha256,UpdateRules.hex(hash.digest())))throw new IOException("APK SHA-256 or size mismatch");
            output.flush();return total;
        }catch(java.security.NoSuchAlgorithmException impossible){throw new IOException("SHA-256 unavailable",impossible);}
    }
}
