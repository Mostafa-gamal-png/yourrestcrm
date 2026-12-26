package org.yourrest.crm;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Executes the production complaint-alert rules (Android 1.4.9): poll timing, known steps and importance, new versus repeated alerts,
 * opened alerts taken down, the Modern Standard Arabic text with the «أهمية عالية» prefix, the link a tap opens, and the background
 * check's rules. The feed's JSON shape is exercised by tests/security-native-complaint-alerts.py (org.json is not on a plain JVM). No Android. */
public final class ComplaintAlertRulesCheck {
    private static int checks;
    private static void check(boolean result,String label){checks++;if(!result)throw new AssertionError("Complaint alert check "+checks+": "+label);}
    private static Map<String,String> remembered(String... pairs){Map<String,String> m=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)m.put(pairs[i],pairs[i+1]);return m;}
    private static List<String> ids(List<ComplaintAlertRules.Alert> alerts){String[] out=new String[alerts.size()];for(int i=0;i<out.length;i++)out[i]=alerts.get(i).id;return Arrays.asList(out);}
    public static void main(String[] args){
        final String T1="2026-11-15T06:00:00.000Z",T2="2026-11-15T07:30:00.000Z";
        long now=1_800_000_000_000L;
        check(ComplaintAlertRules.due(now,0),"first poll at once");check(!ComplaintAlertRules.due(now,now-1000),"recent poll not due");
        check(!ComplaintAlertRules.due(now,now-ComplaintAlertRules.POLL_MS+1),"just under ten minutes not due");check(ComplaintAlertRules.due(now,now-ComplaintAlertRules.POLL_MS),"ten minutes due");
        check(ComplaintAlertRules.due(now,now+60_000),"clock moved backwards polls again");check(ComplaintAlertRules.POLL_MS==600_000L,"ten-minute interval");
        for(String step:new String[]{"review","fix","assign","delegate","contact","resolve","close"})check(ComplaintAlertRules.awaitingKnown(step),"known step "+step);
        for(String step:new String[]{null,"","approve","first_contact","REVIEW","closed"})check(!ComplaintAlertRules.awaitingKnown(step),"unknown step "+step);
        check(ComplaintAlertRules.severityKnown("high")&&ComplaintAlertRules.severityKnown("normal")&&!ComplaintAlertRules.severityKnown("urgent")&&!ComplaintAlertRules.severityKnown(null),"importance values");
        // ---- decisions
        ComplaintAlertRules.Alert c1=new ComplaintAlertRules.Alert("k1","عميل","جودة المنتج",true,"review",false,T1),c2=new ComplaintAlertRules.Alert("k2","عميل ٢","أخرى",false,"contact",false,T1);
        ComplaintAlertRules.Decision d=ComplaintAlertRules.decide(remembered(),Arrays.asList(c1,c2));
        check(ids(d.notify).equals(Arrays.asList("k1","k2"))&&d.cancel.isEmpty(),"everything new notifies, in feed order");check(d.remembered.equals(remembered("k1",T1,"k2",T1)),"state remembers both");
        d=ComplaintAlertRules.decide(d.remembered,Arrays.asList(c1,c2));check(d.notify.isEmpty()&&d.cancel.isEmpty(),"same feed again notifies nothing");
        ComplaintAlertRules.Alert c2Again=new ComplaintAlertRules.Alert("k2","عميل ٢","أخرى",false,"contact",false,T2);
        d=ComplaintAlertRules.decide(remembered("k1",T1,"k2",T1),Arrays.asList(c1,c2Again));check(ids(d.notify).equals(Arrays.asList("k2"))&&d.cancel.isEmpty(),"handed over again (new since) notifies again");
        ComplaintAlertRules.Alert c2Seen=new ComplaintAlertRules.Alert("k2","عميل ٢","أخرى",false,"contact",true,T2);
        d=ComplaintAlertRules.decide(remembered("k1",T1,"k2",T2),Arrays.asList(c1,c2Seen));check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("k2")),"opened by the holder: taken down");check(d.remembered.containsKey("k2"),"an opened row stays remembered");
        ComplaintAlertRules.Alert c2Resolve=new ComplaintAlertRules.Alert("k2","عميل ٢","أخرى",false,"resolve",true,T2);
        d=ComplaintAlertRules.decide(d.remembered,Arrays.asList(c1,c2Resolve));check(d.notify.isEmpty(),"the next step of an opened complaint, same since, stays quiet");
        d=ComplaintAlertRules.decide(remembered("k1",T1,"k2",T2),Arrays.asList(c2Resolve));check(d.cancel.contains("k1")&&!d.remembered.containsKey("k1"),"no longer waiting: cancelled and forgotten");
        d=ComplaintAlertRules.decide(remembered("k9",T1),Arrays.<ComplaintAlertRules.Alert>asList());check(d.cancel.equals(Arrays.asList("k9"))&&d.remembered.isEmpty(),"empty feed clears everything");
        // ---- text and link
        check(ComplaintAlertRules.message(c1).equals("أهمية عالية · عميل · جودة المنتج — بانتظار مراجعتك"),"high importance prefixed");
        check(ComplaintAlertRules.message(c2).equals("عميل ٢ · أخرى — بانتظار تواصلك مع العميل"),"normal importance without prefix");
        check(ComplaintAlertRules.message(new ComplaintAlertRules.Alert("k3","","",false,"close",false,T1)).equals("عميل — بانتظار تأكيد الإغلاق"),"nameless, no category");
        String[][] steps={{"review","بانتظار مراجعتك"},{"fix","مطلوب تعديلك"},{"assign","بانتظار تكليفك"},{"delegate","بانتظار تفويضك"},{"contact","بانتظار تواصلك مع العميل"},{"resolve","بانتظار تسجيل الحل"},{"close","بانتظار تأكيد الإغلاق"}};
        for(String[] step:steps)check(ComplaintAlertRules.stepText(step[0]).equals(step[1]),"step text "+step[0]);
        String bounded=ComplaintAlertRules.message(new ComplaintAlertRules.Alert("k4","ع","ت".repeat(120),false,"assign",false,T1));
        check(bounded.contains("…")&&bounded.length()<ComplaintAlertRules.CATEGORY_MAX+40,"category re-bounded");
        check(ComplaintAlertRules.TITLE.equals("شكوى تنتظرك")&&ComplaintAlertRules.HIGH.equals("أهمية عالية"),"title and prefix");
        check((RouteRules.ORIGIN+"/?complaint=k1#complaints").equals(ComplaintAlertRules.complaintUrl("k1")),"tap opens the complaint");
        check(ComplaintAlertRules.complaintUrl("a b")==null&&ComplaintAlertRules.complaintUrl(null)==null&&ComplaintAlertRules.complaintUrl("../x")==null,"no link for an invalid id");
        check(ComplaintAlertRules.PATH.equals("/api/crm/complaint-alerts")&&ComplaintAlertRules.MAX_ALERTS==20,"published constants");
        // ---- the background check
        check(AlertJobRules.PERIOD_MS==15L*60*1000&&AlertJobRules.JOB_ID==44,"every fifteen minutes, its own job id");
        check(Arrays.asList(AlertJobRules.STORES).equals(Arrays.asList("service-alerts-v1","review-alerts-v1","complaint-alerts-v1","phone-notices-v1")),"the four alert stores");
        check(!AlertJobRules.signedIn("","",""),"nobody signed in");check(!AlertJobRules.signedIn(null,"a b",""),"no valid member");check(AlertJobRules.signedIn("","","rep-a"),"one kind remembers the member");
        long sunday10=java.time.ZonedDateTime.of(2026,11,15,10,0,0,0,java.time.ZoneId.of("Asia/Riyadh")).toInstant().toEpochMilli();
        long sunday22=java.time.ZonedDateTime.of(2026,11,15,22,0,0,0,java.time.ZoneId.of("Asia/Riyadh")).toInstant().toEpochMilli();
        long friday10=java.time.ZonedDateTime.of(2026,11,13,10,0,0,0,java.time.ZoneId.of("Asia/Riyadh")).toInstant().toEpochMilli();
        check(AlertJobRules.shouldPoll(sunday10)&&!AlertJobRules.shouldPoll(sunday22)&&!AlertJobRules.shouldPoll(friday10),"inside the work window only, never on Friday");
        System.out.println("Native complaint alert rules: "+checks+" checks passed (feed JSON shape in the native-source test; Android notifications and network not emulated)");
    }
}
