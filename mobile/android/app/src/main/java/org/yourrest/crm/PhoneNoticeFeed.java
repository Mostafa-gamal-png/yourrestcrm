package org.yourrest.crm;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** The notices feed read strictly: unknown keys are ignored, anything malformed rejects the whole feed so the app changes nothing. Kept apart
 * from PhoneNoticeRules so the rules stay free of org.json for the JVM check. */
final class PhoneNoticeFeed {
    private static String text(JSONObject row,String key,int max) throws Exception {Object raw=row.get(key);if(!(raw instanceof String))throw new IllegalArgumentException("Invalid "+key);String value=((String)raw).trim();if(value.isEmpty()||value.length()>max)throw new IllegalArgumentException("Invalid "+key);return value;}
    static PhoneNoticeRules.Feed parse(JSONObject json){
        try{
            if(json.getInt("schemaVersion")!=1)throw new IllegalArgumentException("Unsupported feed");
            String member=text(json,"memberId",200);if(!RouteRules.identifier(member))throw new IllegalArgumentException("Invalid member");
            JSONArray rows=json.getJSONArray("notices");if(rows.length()>PhoneNoticeRules.MAX_NOTICES)throw new IllegalArgumentException("Too many notices");
            List<PhoneNoticeRules.Notice> notices=new ArrayList<>();java.util.Set<String> ids=new java.util.HashSet<>();
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                String id=text(row,"id",200);if(!RouteRules.identifier(id)||!ids.add(id))throw new IllegalArgumentException("Invalid notice id");
                String page=text(row,"page",PhoneNoticeRules.PAGE_MAX);if(!PhoneNoticeRules.pageKnown(page))throw new IllegalArgumentException("Invalid page");
                String since=text(row,"since",64);if(RouteRules.millis(since)<=0)throw new IllegalArgumentException("Invalid since");
                notices.add(new PhoneNoticeRules.Notice(id,text(row,"title",PhoneNoticeRules.TITLE_MAX),text(row,"text",PhoneNoticeRules.TEXT_MAX),page,since));
            }
            return new PhoneNoticeRules.Feed(member,Collections.unmodifiableList(notices));
        }catch(IllegalArgumentException invalid){throw invalid;}
        catch(Exception invalid){throw new IllegalArgumentException("Invalid notices feed",invalid);}
    }
    private PhoneNoticeFeed(){ }
}
