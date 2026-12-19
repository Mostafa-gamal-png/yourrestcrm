package org.yourrest.crm;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Executes the production alert rules: poll timing, new-versus-repeated alerts, message text, link. The feed's JSON shape is
 * exercised by tests/security-native-service-alerts.py (org.json is not on a plain JVM). No Android. */
public final class ServiceAlertRulesCheck {
    private static int checks;
    private static void check(boolean result,String label){checks++;if(!result)throw new AssertionError("Alert check "+checks+": "+label);}
    private static Map<String,String> remembered(String... pairs){Map<String,String> m=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)m.put(pairs[i],pairs[i+1]);return m;}
    private static List<String> ids(List<ServiceAlertRules.Alert> alerts){String[] out=new String[alerts.size()];for(int i=0;i<out.length;i++)out[i]=alerts.get(i).id;return Arrays.asList(out);}
    public static void main(String[] args){
        final String T1="2026-10-31T06:00:00.000Z",T2="2026-10-31T07:30:00.000Z";
        // ---- poll timing
        long now=1_800_000_000_000L;
        check(ServiceAlertRules.due(now,0),"first poll at once");check(!ServiceAlertRules.due(now,now-1000),"recent poll not due");
        check(!ServiceAlertRules.due(now,now-ServiceAlertRules.POLL_MS+1),"just under ten minutes not due");check(ServiceAlertRules.due(now,now-ServiceAlertRules.POLL_MS),"ten minutes due");
        check(ServiceAlertRules.due(now,now+60_000),"clock moved backwards polls again");check(ServiceAlertRules.POLL_MS==600_000L,"ten-minute interval");
        // ---- steps
        for(String step:new String[]{"approve","assign","delegate","first_contact"})check(ServiceAlertRules.awaitingKnown(step),"known step "+step);
        for(String step:new String[]{null,"","late","APPROVE","first contact","closed"})check(!ServiceAlertRules.awaitingKnown(step),"unknown step "+step);
        // ---- decisions
        ServiceAlertRules.Alert a1=new ServiceAlertRules.Alert("r1","عميل","مشروع","first_contact",false,T1),a2=new ServiceAlertRules.Alert("r2","عميل ٢","","assign",false,T1);
        ServiceAlertRules.Decision d=ServiceAlertRules.decide(remembered(),Arrays.asList(a1,a2));
        check(ids(d.notify).equals(Arrays.asList("r1","r2"))&&d.cancel.isEmpty(),"everything new notifies");check(d.remembered.equals(remembered("r1",T1,"r2",T1)),"state remembers both");
        d=ServiceAlertRules.decide(d.remembered,Arrays.asList(a1,a2));check(d.notify.isEmpty()&&d.cancel.isEmpty(),"same feed again notifies nothing");
        ServiceAlertRules.Alert a1Again=new ServiceAlertRules.Alert("r1","عميل","مشروع","first_contact",false,T2);
        d=ServiceAlertRules.decide(remembered("r1",T1,"r2",T1),Arrays.asList(a1Again,a2));check(ids(d.notify).equals(Arrays.asList("r1"))&&d.cancel.isEmpty(),"a new since (reassignment) is a new alert");check(d.remembered.get("r1").equals(T2),"state follows the new since");
        ServiceAlertRules.Alert a1Seen=new ServiceAlertRules.Alert("r1","عميل","مشروع","first_contact",true,T2);
        d=ServiceAlertRules.decide(remembered("r1",T2,"r2",T1),Arrays.asList(a1Seen,a2));check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("r1")),"opened on the web takes the notification down");check(d.remembered.containsKey("r1"),"a seen row stays remembered");
        d=ServiceAlertRules.decide(remembered("r1",T2,"r2",T1),Arrays.asList(a2));check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("r1")),"a row that left the feed is cancelled");check(!d.remembered.containsKey("r1"),"and forgotten");
        d=ServiceAlertRules.decide(remembered("r1",T2),Arrays.asList(a1Seen));check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("r1")),"seen with a remembered id cancels");
        d=ServiceAlertRules.decide(remembered(),Arrays.asList(a1Seen));check(d.notify.isEmpty()&&d.cancel.isEmpty()&&d.remembered.get("r1").equals(T2),"a seen row never shown before is silent but remembered");
        d=ServiceAlertRules.decide(remembered("r9","2026-10-30T00:00:00.000Z"),Arrays.asList());check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("r9"))&&d.remembered.isEmpty(),"empty feed clears everything");
        d=ServiceAlertRules.decide(remembered(),Arrays.asList(a2,a1));check(ids(d.notify).equals(Arrays.asList("r2","r1")),"feed order kept");
        d=ServiceAlertRules.decide(remembered("r1",T1),Arrays.asList(a1,a1Seen.seen?a2:a2));check(ids(d.notify).equals(Arrays.asList("r2")),"only the unknown row notifies");
        // ---- text and link
        check(ServiceAlertRules.message(a1).equals("عميل · مشروع — بانتظار أول تواصل منك"),"message with need");
        check(ServiceAlertRules.message(a2).equals("عميل ٢ — بانتظار تكليفك"),"message without need");
        check(ServiceAlertRules.message(new ServiceAlertRules.Alert("r3","","","approve",false,T1)).equals("عميل — بانتظار اعتمادك"),"nameless customer");
        check(ServiceAlertRules.message(new ServiceAlertRules.Alert("r4","ع","","delegate",false,T1)).endsWith("بانتظار تفويضك"),"delegate step");
        String bounded=ServiceAlertRules.message(new ServiceAlertRules.Alert("r5","ع","n".repeat(100),"approve",false,T1));
        check(bounded.contains("…")&&bounded.length()<2+ServiceAlertRules.NEED_MAX+40,"message need re-bounded");
        check(ServiceAlertRules.TITLE.equals("طلب خدمة ينتظرك"),"title");
        check("https://crm.yourrest.org/?service_request=r1".equals(ServiceAlertRules.requestUrl("r1")),"tap opens the request");
        check(ServiceAlertRules.requestUrl("a b")==null&&ServiceAlertRules.requestUrl(null)==null&&ServiceAlertRules.requestUrl("../x")==null,"no link for an invalid id");
        check(ServiceAlertRules.PATH.equals("/api/crm/service-queue-alerts")&&ServiceAlertRules.MAX_ALERTS==20&&ServiceAlertRules.NEED_MAX==80,"published constants");
        System.out.println("Native service-request alert rules: "+checks+" checks passed (feed JSON shape in the native-source test; Android notifications and network not emulated)");
    }
}
