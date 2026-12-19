package org.yourrest.crm;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The supervisor-notes feed read strictly: unknown keys are ignored, anything malformed rejects the whole feed so the app changes
 * nothing. Kept apart from ReviewAlertRules so the rules stay free of org.json for the JVM check. */
final class ReviewAlertFeed {
    private static String text(JSONObject row,String key,int max) throws Exception {
        Object raw=row.get(key);if(!(raw instanceof String))throw new IllegalArgumentException("Invalid "+key);
        String value=((String)raw).trim();if(value.length()>max)throw new IllegalArgumentException("Too long "+key);return value;
    }
    static ReviewAlertRules.Feed parse(JSONObject json){
        try{
            if(json.getInt("schemaVersion")!=1)throw new IllegalArgumentException("Unsupported feed");
            String member=text(json,"memberId",ReviewAlertRules.NAME_MAX);if(!RouteRules.identifier(member))throw new IllegalArgumentException("Invalid member");
            Object rawCount=json.get("count");if(!(rawCount instanceof Number)||((Number)rawCount).doubleValue()!=((Number)rawCount).intValue()||((Number)rawCount).intValue()<0)throw new IllegalArgumentException("Invalid count");
            JSONArray rows=json.getJSONArray("alerts");if(rows.length()>ReviewAlertRules.MAX_ALERTS)throw new IllegalArgumentException("Too many alerts");
            List<ReviewAlertRules.Alert> alerts=new ArrayList<>();Set<String> ids=new HashSet<>();
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                String id=text(row,"id",ReviewAlertRules.NAME_MAX);if(!RouteRules.identifier(id)||!ids.add(id))throw new IllegalArgumentException("Invalid alert id");
                String since=text(row,"since",64);if(RouteRules.millis(since)<=0)throw new IllegalArgumentException("Invalid since");
                alerts.add(new ReviewAlertRules.Alert(id,text(row,"title",ReviewAlertRules.TITLE_MAX),text(row,"text",ReviewAlertRules.TEXT_MAX),since));
            }
            int count=((Number)rawCount).intValue();if(count<alerts.size())throw new IllegalArgumentException("Count below rows");
            return new ReviewAlertRules.Feed(member,count,Collections.unmodifiableList(alerts));
        }catch(IllegalArgumentException invalid){throw invalid;}
        catch(Exception invalid){throw new IllegalArgumentException("Invalid notes feed",invalid);}
    }
    private ReviewAlertFeed(){ }
}
