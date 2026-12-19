package org.yourrest.crm;

import android.webkit.CookieManager;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

/** A fixed-origin authenticated GET of the complaint-alert feed; no redirects, tokens or arbitrary targets, bounded body. */
final class ComplaintAlertsApi implements ComplaintAlerts.Fetcher {
    @Override public JSONObject fetch() throws Exception {
        String cookie=CookieManager.getInstance().getCookie(RouteRules.ORIGIN);
        if(cookie==null||cookie.trim().isEmpty())throw new RouteApi.Failure(401,"No session");
        HttpsURLConnection connection=(HttpsURLConnection)new URL(RouteRules.ORIGIN+ComplaintAlertRules.PATH).openConnection();
        connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(10000);connection.setReadTimeout(15000);
        connection.setRequestProperty("Accept","application/json");connection.setRequestProperty("Cache-Control","no-store");
        connection.setRequestProperty("Cookie",cookie);
        try{
            int status=connection.getResponseCode();if(status!=200)throw new RouteApi.Failure(status,"Complaint feed unavailable");
            ByteArrayOutputStream output=new ByteArrayOutputStream();
            try(InputStream input=connection.getInputStream()){byte[] buffer=new byte[8192];int n;while((n=input.read(buffer))!=-1){if(output.size()+n>ComplaintAlertRules.MAX_BODY_BYTES)throw new IOException("Complaint feed too large");output.write(buffer,0,n);}}
            return new JSONObject(output.toString(StandardCharsets.UTF_8.name()));
        }finally{connection.disconnect();}
    }
}
