package org.yourrest.crm;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pure rules for the phone alerts of service requests that wait for the signed-in member (owner's section 10): what the
 * server feed must look like, when the app may ask again, which rows become a new notification, which notifications must go.
 * No Android types, so the JVM check executes exactly what the app runs. */
final class ServiceAlertRules {
    static final String PATH="/api/crm/service-queue-alerts";
    static final long POLL_MS=10L*60*1000;
    static final int MAX_ALERTS=20,NEED_MAX=80,NAME_MAX=200,MAX_BODY_BYTES=65536;
    static boolean awaitingKnown(String value){for(String known:AWAITING)if(known.equals(value))return true;return false;}
    static final String TITLE="طلب خدمة ينتظرك";
    static final String[] AWAITING={"approve","assign","delegate","first_contact"};
    static final class Alert {
        final String id,customerName,need,awaiting,since;final boolean seen;
        Alert(String id,String customerName,String need,String awaiting,boolean seen,String since){this.id=id;this.customerName=customerName;this.need=need;this.awaiting=awaiting;this.seen=seen;this.since=since;}
    }
    static final class Feed {
        final String memberId;final int count;final List<Alert> alerts;
        Feed(String memberId,int count,List<Alert> alerts){this.memberId=memberId;this.count=count;this.alerts=alerts;}
    }
    /** What one poll decided: ids to notify (new or handed over again), ids whose notification must be removed, and the state to remember. */
    static final class Decision {
        final List<Alert> notify;final List<String> cancel;final Map<String,String> remembered;
        Decision(List<Alert> notify,List<String> cancel,Map<String,String> remembered){this.notify=notify;this.cancel=cancel;this.remembered=remembered;}
    }
    /** Ten minutes between polls, a first poll at once, and a clock that went backwards polls again. */
    static boolean due(long now,long lastPoll){return lastPoll<=0||now<lastPoll||now-lastPoll>=POLL_MS;}
    /** The remembered state maps request id to the `since` already shown. A row is a new notification when its id is new or its
     * `since` changed and it has not been opened; an opened row or a row that left the feed takes its notification down. The
     * remembered map keeps every current row (seen or not) so a later `seen=false` with the same `since` does not re-alert. */
    static Decision decide(Map<String,String> remembered,List<Alert> current){
        Map<String,String> next=new LinkedHashMap<>();List<Alert> notify=new ArrayList<>();List<String> cancel=new ArrayList<>();
        for(Alert alert:current){
            String shown=remembered.get(alert.id);
            next.put(alert.id,alert.since);
            if(alert.seen){if(shown!=null)cancel.add(alert.id);continue;}
            if(shown==null||!shown.equals(alert.since))notify.add(alert);
        }
        for(String id:remembered.keySet())if(!next.containsKey(id))cancel.add(id);
        return new Decision(Collections.unmodifiableList(notify),Collections.unmodifiableList(cancel),Collections.unmodifiableMap(next));
    }
    static String stepText(String awaiting){
        switch(awaiting){
            case "approve":return "بانتظار اعتمادك";
            case "assign":return "بانتظار تكليفك";
            case "delegate":return "بانتظار تفويضك";
            default:return "بانتظار أول تواصل منك";
        }
    }
    /** "<customer> · <need> — <step>"; the need is already bounded by the server and re-bounded here. */
    static String message(Alert alert){
        String need=alert.need.length()>NEED_MAX?alert.need.substring(0,NEED_MAX-1).trim()+"…":alert.need;
        StringBuilder out=new StringBuilder(alert.customerName.isEmpty()?"عميل":alert.customerName);
        if(!need.isEmpty())out.append(" · ").append(need);
        return out.append(" — ").append(stepText(alert.awaiting)).toString();
    }
    /** The page the app opens when the notification is tapped. */
    static String requestUrl(String id){return RouteRules.identifier(id)?RouteRules.ORIGIN+"/?service_request="+id:null;}
    private ServiceAlertRules(){ }
}
