package org.yourrest.crm;

import android.webkit.CookieManager;
import org.json.JSONObject;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

/** A fixed-origin authenticated GET; no redirects, tokens, or arbitrary target URLs. */
final class ProximityApi {
    JSONObject catalog()throws Exception {
        HttpsURLConnection connection=(HttpsURLConnection)new URL(RouteRules.ORIGIN+"/api/crm/proximity-projects").openConnection();
        connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(10000);connection.setReadTimeout(15000);
        connection.setRequestProperty("Accept","application/json");connection.setRequestProperty("Cache-Control","no-store");
        String cookie=CookieManager.getInstance().getCookie(RouteRules.ORIGIN);
        if(cookie!=null&&!cookie.trim().isEmpty())connection.setRequestProperty("Cookie",cookie);
        try{
            int status=connection.getResponseCode();if(status!=200)throw new RouteApi.Failure(status,"Proximity catalog unavailable");
            ByteArrayOutputStream output=new ByteArrayOutputStream();try(InputStream input=connection.getInputStream()){byte[] buffer=new byte[8192];int n;while((n=input.read(buffer))!=-1){if(output.size()+n>1024*1024)throw new IOException("Catalog too large");output.write(buffer,0,n);}}
            return new JSONObject(output.toString(StandardCharsets.UTF_8.name()));
        }finally{connection.disconnect();}
    }
}
