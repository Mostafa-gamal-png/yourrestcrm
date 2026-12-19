package org.yourrest.crm;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.UUID;

/** Account-bound raw outbox across Riyadh dates; no cookie or credential is stored here. */
final class ContinuousRouteStore extends SQLiteOpenHelper {
    static final int MAX_POINTS=12000;
    ContinuousRouteStore(Context context){super(context,"continuous-route-outbox.db",null,1);}
    @Override public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE days(date TEXT PRIMARY KEY,create_key TEXT NOT NULL,body TEXT NOT NULL DEFAULT '')");
        db.execSQL("CREATE TABLE points(id TEXT PRIMARY KEY,captured INTEGER NOT NULL,date TEXT NOT NULL,body TEXT NOT NULL)");
        db.execSQL("CREATE INDEX point_order ON points(date,captured,id)");
        db.execSQL("CREATE TABLE gaps(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,date TEXT NOT NULL,reason TEXT NOT NULL)");
        db.execSQL("CREATE INDEX gap_order ON gaps(date,at,id)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion){throw new IllegalStateException("Unsupported continuous outbox version");}
    /** A higher version under the same package is another line of the app (RouteStore.onDowngrade): an empty outbox, not a stopped app. */
    @Override public void onDowngrade(SQLiteDatabase db,int oldVersion,int newVersion){RouteStore.dropAll(db);onCreate(db);}
    synchronized String get(String key){try(Cursor c=getReadableDatabase().rawQuery("SELECT value FROM meta WHERE key=?",new String[]{key})){return c.moveToFirst()?c.getString(0):"";}}
    synchronized void put(String key,String value){ContentValues v=new ContentValues();v.put("key",key);v.put("value",value==null?"":value);getWritableDatabase().insertWithOnConflict("meta",null,v,SQLiteDatabase.CONFLICT_REPLACE);}
    synchronized long number(String key){try{return Long.parseLong(get(key));}catch(NumberFormatException e){return 0;}}
    synchronized boolean enabled(){return "1".equals(get("enabled"));}
    synchronized int count(){try(Cursor c=getReadableDatabase().rawQuery("SELECT count(*) FROM points",null)){c.moveToFirst();return c.getInt(0);}}
    synchronized String key(String date){try(Cursor c=getReadableDatabase().rawQuery("SELECT create_key FROM days WHERE date=?",new String[]{date})){if(c.moveToFirst())return c.getString(0);}String key=UUID.randomUUID().toString();ContentValues v=new ContentValues();v.put("date",date);v.put("create_key",key);getWritableDatabase().insertOrThrow("days",null,v);return key;}
    synchronized JSONObject day(String date){try(Cursor c=getReadableDatabase().rawQuery("SELECT body FROM days WHERE date=?",new String[]{date})){if(c.moveToFirst())return new JSONObject(c.getString(0));}catch(Exception ignored){}return null;}
    synchronized void resetDay(String date){getWritableDatabase().delete("days","date=?",new String[]{date});}
    synchronized boolean hasQueued(String date){try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM points WHERE date=? UNION SELECT 1 FROM gaps WHERE date=? LIMIT 1",new String[]{date,date})){return c.moveToFirst();}}
    synchronized void day(JSONObject day)throws Exception{String date=day.getString("date");key(date);ContentValues v=new ContentValues();v.put("body",day.toString());getWritableDatabase().update("days",v,"date=?",new String[]{date});}
    synchronized void point(JSONObject point,long captured)throws Exception{
        if(!ContinuousPolicy.inWindow(captured))return;
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{
            ContentValues v=new ContentValues();v.put("id",point.getString("id"));v.put("captured",captured);v.put("date",ContinuousPolicy.date(captured));v.put("body",point.toString());db.insertWithOnConflict("points",null,v,SQLiteDatabase.CONFLICT_IGNORE);put("lastCaptured",Long.toString(Math.max(captured,number("lastCaptured"))));
            int extra=count()-MAX_POINTS;if(extra>0){java.util.ArrayList<Long> lostTimes=new java.util.ArrayList<>();try(Cursor c=db.rawQuery("SELECT MAX(captured) FROM (SELECT date,captured FROM points ORDER BY captured,id LIMIT ?) GROUP BY date",new String[]{Integer.toString(extra)})){while(c.moveToNext())lostTimes.add(c.getLong(0));}db.execSQL("DELETE FROM points WHERE id IN (SELECT id FROM points ORDER BY captured,id LIMIT ?)",new Object[]{extra});for(long lostAt:lostTimes)gap("buffer_expired",lostAt);}
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    synchronized void gap(String reason,long at){
        if(!ContinuousPolicy.inWindow(at))return;
        String date=ContinuousPolicy.date(at);try(Cursor c=getReadableDatabase().rawQuery("SELECT reason,date,at FROM gaps ORDER BY at DESC,id DESC LIMIT 1",null)){if(c.moveToFirst()&&reason.equals(c.getString(0))&&date.equals(c.getString(1))&&number("lastCaptured")<=c.getLong(2))return;}
        ContentValues v=new ContentValues();v.put("reason",reason);v.put("at",at);v.put("date",date);getWritableDatabase().insertOrThrow("gaps",null,v);getWritableDatabase().execSQL("DELETE FROM gaps WHERE id NOT IN (SELECT id FROM gaps ORDER BY at DESC,id DESC LIMIT 192)");
    }
    synchronized String firstDate(){try(Cursor c=getReadableDatabase().rawQuery("SELECT date FROM (SELECT date FROM points UNION SELECT date FROM gaps) ORDER BY date LIMIT 1",null)){return c.moveToFirst()?c.getString(0):null;}}
    synchronized JSONObject firstGap(String date)throws Exception{try(Cursor c=getReadableDatabase().rawQuery("SELECT id,at,reason FROM gaps WHERE date=? ORDER BY at,id LIMIT 1",new String[]{date})){if(!c.moveToFirst())return null;return new JSONObject().put("id",c.getLong(0)).put("at",c.getLong(1)).put("reason",c.getString(2));}}
    synchronized JSONArray batch(String date,long cutoff)throws Exception{JSONArray batch=new JSONArray();try(Cursor c=getReadableDatabase().rawQuery("SELECT body FROM points WHERE date=? AND captured<=? ORDER BY captured,id LIMIT 50",new String[]{date,Long.toString(cutoff)})){while(c.moveToNext())batch.put(new JSONObject(c.getString(0)));}return batch;}
    synchronized int ack(JSONArray sent,JSONArray ack){if(ack==null)return 0;int deleted=0;SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{for(int i=0;i<ack.length();i++)for(int j=0;j<sent.length();j++)if(ack.optString(i).equals(sent.optJSONObject(j).optString("id"))){deleted+=db.delete("points","id=?",new String[]{ack.optString(i)});break;}db.setTransactionSuccessful();}finally{db.endTransaction();}return deleted;}
    synchronized void deleteGap(long id){getWritableDatabase().delete("gaps","id=?",new String[]{Long.toString(id)});}
    synchronized int pruneOutsideWindow(){
        SQLiteDatabase db=getWritableDatabase();java.util.ArrayList<String> points=new java.util.ArrayList<>(),gaps=new java.util.ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT id,captured FROM points",null)){while(c.moveToNext())if(!ContinuousPolicy.inWindow(c.getLong(1)))points.add(c.getString(0));}
        try(Cursor c=db.rawQuery("SELECT id,at FROM gaps",null)){while(c.moveToNext())if(!ContinuousPolicy.inWindow(c.getLong(1)))gaps.add(c.getString(0));}
        int removed=0;db.beginTransaction();try{for(String id:points)removed+=db.delete("points","id=?",new String[]{id});for(String id:gaps)removed+=db.delete("gaps","id=?",new String[]{id});db.setTransactionSuccessful();}finally{db.endTransaction();}return removed;
    }
    synchronized int prune(){long cutoff=System.currentTimeMillis()-RouteRules.MAX_AGE_MS;SQLiteDatabase db=getWritableDatabase();int removed=db.delete("points","captured<?",new String[]{Long.toString(cutoff)})+db.delete("gaps","at<?",new String[]{Long.toString(cutoff)});db.delete("days","date<? AND date NOT IN (SELECT date FROM points UNION SELECT date FROM gaps)",new String[]{ContinuousPolicy.date(cutoff)});return removed;}
    synchronized void clear(){SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{db.delete("points",null,null);db.delete("gaps",null,null);db.delete("days",null,null);db.delete("meta",null,null);db.setTransactionSuccessful();}finally{db.endTransaction();}}
}
