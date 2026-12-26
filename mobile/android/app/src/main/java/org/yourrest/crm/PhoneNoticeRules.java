package org.yourrest.crm;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Pure rules of the general notices (owner 2026-12-07 and 2026-12-24: a reminder reaches the phone while the app is closed): the feed's limits,
 * when the app may ask again, which rows become a new notification, which one only gets its new sentence, and which must go. The server
 * writes the title and the sentence, so a later kind of notice needs no new version of the app. No Android types: the JVM check runs this. */
final class PhoneNoticeRules {
    static final String PATH="/api/crm/phone-notices";
    static final long POLL_MS=10L*60*1000;
    static final int MAX_NOTICES=10,TITLE_MAX=80,TEXT_MAX=240,PAGE_MAX=40,MAX_BODY_BYTES=65536;
    static final class Notice {
        final String id,title,text,page,since;
        Notice(String id,String title,String text,String page,String since){this.id=id;this.title=title;this.text=text;this.page=page;this.since=since;}
    }
    static final class Feed {
        final String memberId;final List<Notice> notices;
        Feed(String memberId,List<Notice> notices){this.memberId=memberId;this.notices=notices;}
    }
    /** `notify`: new ones; `refresh`: the same notice with another sentence (never a second sound); `cancel`: ids that are over. */
    static final class Decision {
        final List<Notice> notify,refresh;final List<String> cancel;final Map<String,String> remembered;
        Decision(List<Notice> notify,List<Notice> refresh,List<String> cancel,Map<String,String> remembered){this.notify=notify;this.refresh=refresh;this.cancel=cancel;this.remembered=remembered;}
    }
    /** Ten minutes between background polls, a first poll at once, and a clock that went backwards polls again. */
    static boolean due(long now,long lastPoll){return lastPoll<=0||now<lastPoll||now-lastPoll>=POLL_MS;}
    /** A page of the application: the part after «#», never an address. */
    static boolean pageKnown(String page){return page!=null&&page.length()<=PAGE_MAX&&page.matches("[a-z][a-z-]*");}
    static String pageUrl(String page){return pageKnown(page)?RouteRules.ORIGIN+"/#"+page:null;}
    /** What is remembered of a shown notice: its `since` and a short mark of its words, never the words. */
    static String mark(Notice notice){return notice.since+"|"+Integer.toHexString((notice.title+"\n"+notice.text).hashCode());}
    private static String sinceOf(String mark){int cut=mark==null?-1:mark.indexOf('|');return cut<0?mark:mark.substring(0,cut);}
    static Decision decide(Map<String,String> remembered,List<Notice> current){
        Map<String,String> next=new LinkedHashMap<>();List<Notice> notify=new ArrayList<>(),refresh=new ArrayList<>();List<String> cancel=new ArrayList<>();
        for(Notice notice:current){
            String shown=remembered.get(notice.id),mark=mark(notice);
            next.put(notice.id,mark);
            if(shown==null||!notice.since.equals(sinceOf(shown)))notify.add(notice);else if(!shown.equals(mark))refresh.add(notice);
        }
        for(String id:remembered.keySet())if(!next.containsKey(id))cancel.add(id);
        return new Decision(Collections.unmodifiableList(notify),Collections.unmodifiableList(refresh),Collections.unmodifiableList(cancel),Collections.unmodifiableMap(next));
    }
    private PhoneNoticeRules(){ }
}
