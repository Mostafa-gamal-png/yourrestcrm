package org.yourrest.crm;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pure rules for the phone alerts of customer complaints that wait for the signed-in member (owner 2026-11-15, Android 1.4.9): the
 * feed's limits, when the app may ask again, which rows become a new notification, which notifications must go, and the text. Same
 * course as the service-request alerts: one notification per complaint, renewed when its step starts again (a new `since`), removed
 * once the holder opens it (`seen`) or it no longer waits for the member. No Android types, so the JVM check runs exactly this. */
final class ComplaintAlertRules {
    static final String PATH="/api/crm/complaint-alerts";
    static final long POLL_MS=10L*60*1000;
    static final int MAX_ALERTS=20,CATEGORY_MAX=80,NAME_MAX=200,MAX_BODY_BYTES=65536;
    static final String TITLE="شكوى تنتظرك",HIGH="أهمية عالية";
    static final String[] AWAITING={"review","fix","assign","delegate","contact","resolve","close"};
    static boolean awaitingKnown(String value){for(String known:AWAITING)if(known.equals(value))return true;return false;}
    static boolean severityKnown(String value){return "normal".equals(value)||"high".equals(value);}
    static final class Alert {
        final String id,customerName,category,awaiting,since;final boolean high,seen;
        Alert(String id,String customerName,String category,boolean high,String awaiting,boolean seen,String since){this.id=id;this.customerName=customerName;this.category=category;this.high=high;this.awaiting=awaiting;this.seen=seen;this.since=since;}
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
    /** The remembered state maps complaint id to the `since` already shown. A row notifies when its id is new or its `since` changed and
     * it has not been opened; an opened row, or a row that left the feed, takes its notification down. Every current row is remembered,
     * opened or not, so the same step never alerts twice. */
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
    /** The step in Modern Standard Arabic, as the complaints page names it. */
    static String stepText(String awaiting){
        switch(awaiting){
            case "review":return "بانتظار مراجعتك";
            case "fix":return "مطلوب تعديلك";
            case "assign":return "بانتظار تكليفك";
            case "delegate":return "بانتظار تفويضك";
            case "contact":return "بانتظار تواصلك مع العميل";
            case "resolve":return "بانتظار تسجيل الحل";
            default:return "بانتظار تأكيد الإغلاق";
        }
    }
    static String clip(String value,int max){String text=value==null?"":value.trim();return text.length()>max?text.substring(0,max-1).trim()+"…":text;}
    /** "«أهمية عالية» · <customer> · <category> — <step>"; the prefix only for a complaint of high importance. */
    static String message(Alert alert){
        StringBuilder out=new StringBuilder();
        if(alert.high)out.append(HIGH).append(" · ");
        String name=clip(alert.customerName,NAME_MAX);out.append(name.isEmpty()?"عميل":name);
        String category=clip(alert.category,CATEGORY_MAX);if(!category.isEmpty())out.append(" · ").append(category);
        return out.append(" — ").append(stepText(alert.awaiting)).toString();
    }
    /** The page the app opens when the notification is tapped: the complaints page with this complaint open. */
    static String complaintUrl(String id){return RouteRules.identifier(id)?RouteRules.ORIGIN+"/?complaint="+id+"#complaints":null;}
    private ComplaintAlertRules(){ }
}
