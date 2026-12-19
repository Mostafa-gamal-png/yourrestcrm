package org.yourrest.crm;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** The alert feed's shape (owner's section 10), read strictly: unknown keys are ignored, anything malformed rejects the whole
 * feed so the app changes nothing. Kept apart from ServiceAlertRules so the rules stay free of org.json for the JVM check. */
final class ServiceAlertFeed {
    private static String text(JSONObject row,String key,int max) throws Exception {Object raw=row.get(key);if(!(raw instanceof String))throw new IllegalArgumentException("Invalid "+key);String value=((String)raw).trim();if(value.length()>max)throw new IllegalArgumentException("Oversized "+key);return value;}
    static ServiceAlertRules.Feed parse(JSONObject json){
        try{
            if(json.getInt("schemaVersion")!=1)throw new IllegalArgumentException("Unsupported feed");
            String member=text(json,"memberId",ServiceAlertRules.NAME_MAX);if(!RouteRules.identifier(member))throw new IllegalArgumentException("Invalid member");
            Object rawCount=json.get("count");if(!(rawCount instanceof Number)||((Number)rawCount).doubleValue()!=((Number)rawCount).intValue()||((Number)rawCount).intValue()<0)throw new IllegalArgumentException("Invalid count");
            JSONArray rows=json.getJSONArray("alerts");if(rows.length()>ServiceAlertRules.MAX_ALERTS)throw new IllegalArgumentException("Too many alerts");
            List<ServiceAlertRules.Alert> alerts=new ArrayList<>();java.util.Set<String> ids=new java.util.HashSet<>();
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                String id=text(row,"id",ServiceAlertRules.NAME_MAX);if(!RouteRules.identifier(id)||!ids.add(id))throw new IllegalArgumentException("Invalid alert id");
                String awaiting=text(row,"awaiting",32);if(!ServiceAlertRules.awaitingKnown(awaiting))throw new IllegalArgumentException("Unknown step");
                String since=text(row,"since",64);if(RouteRules.millis(since)<=0)throw new IllegalArgumentException("Invalid since");
                Object seen=row.get("seen");if(!(seen instanceof Boolean))throw new IllegalArgumentException("Invalid seen");
                alerts.add(new ServiceAlertRules.Alert(id,text(row,"customerName",ServiceAlertRules.NAME_MAX),text(row,"need",ServiceAlertRules.NEED_MAX),awaiting,(Boolean)seen,since));
            }
            int count=((Number)rawCount).intValue();if(count<alerts.size())throw new IllegalArgumentException("Count below rows");
            return new ServiceAlertRules.Feed(member,count,Collections.unmodifiableList(alerts));
        }catch(IllegalArgumentException invalid){throw invalid;}
        catch(Exception invalid){throw new IllegalArgumentException("Invalid alert feed",invalid);}
    }
    private ServiceAlertFeed(){ }
}
