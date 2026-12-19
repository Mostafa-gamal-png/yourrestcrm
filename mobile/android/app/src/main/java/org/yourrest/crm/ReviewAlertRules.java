package org.yourrest.crm;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pure rules for the phone notification of the supervisor's notes on the signed-in member's own work (owner's request 2026-11-09,
 * web 2.13.66): the feed's limits, when the app may ask again, which notes become a new notification and which notifications must go.
 * A note written or edited again comes with a new `since` and notifies again; a note read with «قرأت» leaves the feed and its
 * notification is removed. No Android types, so the JVM check executes exactly what the app runs. */
final class ReviewAlertRules {
    static final String PATH="/api/crm/review-alerts";
    static final long POLL_MS=10L*60*1000;
    static final int MAX_ALERTS=20,TITLE_MAX=80,TEXT_MAX=160,NAME_MAX=200,MAX_BODY_BYTES=65536;
    static final class Alert {
        final String id,title,text,since;
        Alert(String id,String title,String text,String since){this.id=id;this.title=title;this.text=text;this.since=since;}
    }
    static final class Feed {
        final String memberId;final int count;final List<Alert> alerts;
        Feed(String memberId,int count,List<Alert> alerts){this.memberId=memberId;this.count=count;this.alerts=alerts;}
    }
    static final class Decision {
        final List<Alert> notify;final List<String> cancel;final Map<String,String> remembered;
        Decision(List<Alert> notify,List<String> cancel,Map<String,String> remembered){this.notify=notify;this.cancel=cancel;this.remembered=remembered;}
    }
    /** Ten minutes between background polls, a first poll at once, and a clock that went backwards polls again. */
    static boolean due(long now,long lastPoll){return lastPoll<=0||now<lastPoll||now-lastPoll>=POLL_MS;}
    /** The remembered state maps note id to the `since` already shown: a new id or a new `since` notifies; an id that left the feed
     * (read, or no longer the reader's) takes its notification down. */
    static Decision decide(Map<String,String> remembered,List<Alert> current){
        Map<String,String> next=new LinkedHashMap<>();List<Alert> notify=new ArrayList<>();List<String> cancel=new ArrayList<>();
        for(Alert alert:current){String shown=remembered.get(alert.id);next.put(alert.id,alert.since);if(shown==null||!shown.equals(alert.since))notify.add(alert);}
        for(String id:remembered.keySet())if(!next.containsKey(id))cancel.add(id);
        return new Decision(Collections.unmodifiableList(notify),Collections.unmodifiableList(cancel),Collections.unmodifiableMap(next));
    }
    /** Re-bounds what the server already bounded. */
    static String clip(String value,int max){String text=value==null?"":value.trim();return text.length()>max?text.substring(0,max-1).trim()+"…":text;}
    static String title(Alert alert){String t=clip(alert.title,TITLE_MAX);return t.isEmpty()?"ملاحظة من المشرف":t;}
    static String text(Alert alert){return clip(alert.text,TEXT_MAX);}
    /** The page a tapped notification opens: the home page, where the notes card waits for «قرأت». */
    static String homeUrl(){return RouteRules.ORIGIN+"/";}
    private ReviewAlertRules(){ }
}
