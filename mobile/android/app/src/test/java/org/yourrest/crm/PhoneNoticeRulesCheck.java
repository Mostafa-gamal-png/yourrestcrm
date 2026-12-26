package org.yourrest.crm;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Executes the production rules of the general notices: poll timing, pages, a new notice, a new sentence of the same one, one that is over, and
 * the next day's. The feed's JSON shape and the notifications are exercised by tests/security-native-phone-notices.py. No Android. */
public final class PhoneNoticeRulesCheck {
    private static int checks;
    private static void check(boolean result,String label){checks++;if(!result)throw new AssertionError("Phone notice check "+checks+": "+label);}
    private static PhoneNoticeRules.Notice notice(String id,String text,String since){return new PhoneNoticeRules.Notice(id,"عروض سعر لم تُحسم",text,"overview",since);}
    private static List<String> ids(List<PhoneNoticeRules.Notice> notices){String[] out=new String[notices.size()];for(int i=0;i<out.length;i++)out[i]=notices.get(i).id;return Arrays.asList(out);}
    public static void main(String[] args){
        final String T1="2026-12-23T06:00:00.000Z",T2="2026-12-23T09:00:00.000Z";
        long now=1_800_000_000_000L;
        check(PhoneNoticeRules.POLL_MS==600_000L&&PhoneNoticeRules.due(now,0)&&!PhoneNoticeRules.due(now,now-1000),"first poll at once, then ten minutes");
        check(!PhoneNoticeRules.due(now,now-PhoneNoticeRules.POLL_MS+1)&&PhoneNoticeRules.due(now,now-PhoneNoticeRules.POLL_MS)&&PhoneNoticeRules.due(now,now+60_000),"exactly ten minutes, and a clock that went back");
        check(PhoneNoticeRules.PATH.equals("/api/crm/phone-notices")&&PhoneNoticeRules.MAX_NOTICES==10&&PhoneNoticeRules.TITLE_MAX==80&&PhoneNoticeRules.TEXT_MAX==240,"published constants");
        for(String page:new String[]{"overview","my-plan","quote-conversion"})check((RouteRules.ORIGIN+"/#"+page).equals(PhoneNoticeRules.pageUrl(page)),"page "+page);
        for(String page:new String[]{null,"","/x","a/b","Overview","x?y=1","https://example.com","-x"})check(PhoneNoticeRules.pageUrl(page)==null,"not a page: "+page);
        Map<String,String> remembered=new LinkedHashMap<>();
        PhoneNoticeRules.Decision d=PhoneNoticeRules.decide(remembered,Arrays.asList(notice("q-23","3",T1),notice("u-23","sales",T2)));
        check(ids(d.notify).equals(Arrays.asList("q-23","u-23"))&&d.refresh.isEmpty()&&d.cancel.isEmpty(),"new ones, in the feed's order");
        check(d.remembered.get("q-23").startsWith(T1+"|")&&!d.remembered.toString().contains("عروض"),"a stamp and a mark, never the words");
        remembered=d.remembered;
        d=PhoneNoticeRules.decide(remembered,Arrays.asList(notice("q-23","3",T1),notice("u-23","sales",T2)));
        check(d.notify.isEmpty()&&d.refresh.isEmpty()&&d.cancel.isEmpty(),"the same answer changes nothing");
        d=PhoneNoticeRules.decide(remembered,Arrays.asList(notice("q-23","2",T1)));
        check(d.notify.isEmpty()&&ids(d.refresh).equals(Arrays.asList("q-23"))&&d.cancel.equals(Arrays.asList("u-23")),"another sentence renews without alerting; one that is over goes");
        d=PhoneNoticeRules.decide(remembered,Arrays.asList(notice("q-23","3",T2)));check(ids(d.notify).equals(Arrays.asList("q-23")),"a later start alerts again");
        d=PhoneNoticeRules.decide(remembered,Arrays.asList(notice("q-24","3",T2)));check(ids(d.notify).equals(Arrays.asList("q-24"))&&d.cancel.size()==2,"the next day's is a new one");
        d=PhoneNoticeRules.decide(remembered,java.util.Collections.emptyList());check(d.notify.isEmpty()&&d.cancel.size()==2&&d.remembered.isEmpty(),"nothing left");
        System.out.println("Native phone notice rules: "+checks+" checks passed (feed JSON shape and notifications in the native-source test)");
    }
}
