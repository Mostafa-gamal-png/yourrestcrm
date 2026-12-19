package org.yourrest.crm;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Executes the production rules of the supervisor-notes notification (Android 1.4.7): poll timing, new versus repeated notes, edited
 * notes, read notes taken down, text bounds and the page a tap opens. No Android. */
public final class ReviewAlertRulesCheck {
    private static int checks;
    private static void check(boolean result,String label){checks++;if(!result)throw new AssertionError("Notes check "+checks+": "+label);}
    private static Map<String,String> remembered(String... pairs){Map<String,String> m=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)m.put(pairs[i],pairs[i+1]);return m;}
    private static List<String> ids(List<ReviewAlertRules.Alert> alerts){String[] out=new String[alerts.size()];for(int i=0;i<out.length;i++)out[i]=alerts.get(i).id;return Arrays.asList(out);}
    public static void main(String[] args){
        final String T1="2026-11-09T06:00:00.000Z",T2="2026-11-09T07:30:00.000Z";
        long now=1_800_000_000_000L;
        check(ReviewAlertRules.due(now,0),"first poll at once");check(!ReviewAlertRules.due(now,now-1000),"recent poll not due");
        check(ReviewAlertRules.due(now,now-ReviewAlertRules.POLL_MS),"ten minutes due");check(ReviewAlertRules.due(now,now+60_000),"clock moved backwards polls again");
        check(ReviewAlertRules.POLL_MS==600_000L,"ten-minute interval");
        ReviewAlertRules.Alert n1=new ReviewAlertRules.Alert("n1","ملاحظة من المشرف","زيارة · برج — جيدة · المطلوب: عرض سعر",T1),n2=new ReviewAlertRules.Alert("n2","","يومك 2026-11-09 — منظم",T1);
        ReviewAlertRules.Decision d=ReviewAlertRules.decide(remembered(),Arrays.asList(n1,n2));
        check(ids(d.notify).equals(Arrays.asList("n1","n2"))&&d.cancel.isEmpty(),"new notes notify");check(d.remembered.equals(remembered("n1",T1,"n2",T1)),"state remembers both");
        d=ReviewAlertRules.decide(d.remembered,Arrays.asList(n1,n2));check(d.notify.isEmpty()&&d.cancel.isEmpty(),"same feed again notifies nothing");
        ReviewAlertRules.Alert n1Edited=new ReviewAlertRules.Alert("n1","ملاحظة من المشرف","معدّلة",T2);
        d=ReviewAlertRules.decide(d.remembered,Arrays.asList(n1Edited,n2));check(ids(d.notify).equals(Arrays.asList("n1"))&&d.cancel.isEmpty(),"an edited note notifies again");
        d=ReviewAlertRules.decide(d.remembered,Arrays.asList(n2));check(d.notify.isEmpty()&&d.cancel.equals(Arrays.asList("n1")),"a read note is taken down");
        d=ReviewAlertRules.decide(d.remembered,Arrays.<ReviewAlertRules.Alert>asList());check(d.cancel.equals(Arrays.asList("n2"))&&d.remembered.isEmpty(),"everything read: nothing left");
        check(ReviewAlertRules.title(n2).equals("ملاحظة من المشرف"),"empty title falls back");
        StringBuilder longText=new StringBuilder();for(int i=0;i<300;i++)longText.append('ن');
        String clipped=ReviewAlertRules.text(new ReviewAlertRules.Alert("n3","t",longText.toString(),T1));check(clipped.length()==ReviewAlertRules.TEXT_MAX&&clipped.endsWith("…"),"text re-bounded");
        check(ReviewAlertRules.homeUrl().equals(RouteRules.ORIGIN+"/"),"a tap opens the home page");
        check(ReviewAlertRules.PATH.equals("/api/crm/review-alerts"),"feed path");
        System.out.println(checks+" checks passed");
    }
}
