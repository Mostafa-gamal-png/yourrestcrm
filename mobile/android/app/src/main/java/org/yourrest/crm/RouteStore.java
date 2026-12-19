package org.yourrest.crm;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.UUID;

/** App-private, bounded durable outbox. It contains no session cookies or passwords. */
final class RouteStore extends SQLiteOpenHelper {
    static final int MAX_POINTS = 12000;
    RouteStore(Context context) { super(context, "route-outbox.db", null, 1); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE points (id TEXT PRIMARY KEY, captured INTEGER NOT NULL, body TEXT NOT NULL)");
        db.execSQL("CREATE INDEX point_order ON points(captured,id)");
        db.execSQL("CREATE TABLE gaps (id INTEGER PRIMARY KEY AUTOINCREMENT, reason TEXT NOT NULL, at TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) { throw new IllegalStateException("Unsupported route store version"); }
    /** An outbox of a higher version under the same package comes from another line of the app (Yourrest's 1.0.x kept route-outbox.db at 2
     * and continuous-route-outbox.db at 3, with other layouts): its rows were for its own server. Updating over it starts an empty outbox
     * instead of stopping the app on every start (Android's default for a downgrade is an exception). Never runs for an app of this line. */
    @Override public void onDowngrade(SQLiteDatabase db, int oldVersion, int newVersion) { dropAll(db); onCreate(db); }
    static void dropAll(SQLiteDatabase db) {
        java.util.List<String[]> items = new java.util.ArrayList<>();
        try(Cursor c = db.rawQuery("SELECT type,name FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite_%' AND name<>'android_metadata'", null)) { while(c.moveToNext()) items.add(new String[]{c.getString(0), c.getString(1)}); }
        for(String[] item : items) db.execSQL("DROP " + ("table".equals(item[0]) ? "TABLE" : "view".equals(item[0]) ? "VIEW" : "TRIGGER") + " IF EXISTS \"" + item[1].replace("\"", "\"\"") + "\"");
    }
    synchronized String get(String key) {
        try(Cursor c = getReadableDatabase().rawQuery("SELECT value FROM meta WHERE key=?", new String[]{key})) { return c.moveToFirst() ? c.getString(0) : ""; }
    }
    synchronized void put(String key, String value) {
        ContentValues v = new ContentValues(); v.put("key", key); v.put("value", value == null ? "" : value);
        getWritableDatabase().insertWithOnConflict("meta", null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }
    synchronized String deviceId() { String id = get("deviceId"); if(!RouteRules.uuid(id)) { id=UUID.randomUUID().toString(); put("deviceId",id); } return id; }
    synchronized JSONObject day() { try { return new JSONObject(get("day")); } catch(JSONException e) { return null; } }
    synchronized void day(JSONObject day) { put("day", day == null ? "" : day.toString()); }
    synchronized int count() { try(Cursor c=getReadableDatabase().rawQuery("SELECT count(*) FROM points",null)){c.moveToFirst();return c.getInt(0);} }
    synchronized long lastCaptured() { try { return Long.parseLong(get("lastCaptured")); } catch(NumberFormatException e) { return 0; } }
    synchronized void addPoint(JSONObject point, long captured) {
        if(!ContinuousPolicy.inWindow(captured))return;
        SQLiteDatabase db=getWritableDatabase(); db.beginTransaction();
        try {
            ContentValues v=new ContentValues();v.put("id",point.optString("id"));v.put("captured",captured);v.put("body",point.toString());
            db.insertOrThrow("points",null,v); put("lastCaptured",Long.toString(captured));
            int old=db.delete("points","captured<?",new String[]{Long.toString(System.currentTimeMillis()-RouteRules.MAX_AGE_MS)});
            int extra=count()-MAX_POINTS;
            if(extra>0)db.execSQL("DELETE FROM points WHERE id IN (SELECT id FROM points ORDER BY captured,id LIMIT ?)",new Object[]{extra});
            if(old>0||extra>0)gap("buffer_expired",RouteRules.iso(System.currentTimeMillis()));
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    synchronized JSONArray batch(long cutoff) throws JSONException {
        JSONArray a=new JSONArray();try(Cursor c=getReadableDatabase().rawQuery("SELECT body FROM points WHERE captured<=? ORDER BY captured,id LIMIT 50",new String[]{Long.toString(cutoff)})){while(c.moveToNext())a.put(new JSONObject(c.getString(0)));}return a;
    }
    synchronized int pruneOutsideWindow(){
        SQLiteDatabase db=getWritableDatabase();java.util.ArrayList<String> points=new java.util.ArrayList<>(),gaps=new java.util.ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT id,captured FROM points",null)){while(c.moveToNext())if(!ContinuousPolicy.inWindow(c.getLong(1)))points.add(c.getString(0));}
        try(Cursor c=db.rawQuery("SELECT id,at FROM gaps",null)){while(c.moveToNext())if(!ContinuousPolicy.inWindow(RouteRules.millis(c.getString(1))))gaps.add(c.getString(0));}
        int removed=0;db.beginTransaction();try{for(String id:points)removed+=db.delete("points","id=?",new String[]{id});for(String id:gaps)removed+=db.delete("gaps","id=?",new String[]{id});db.setTransactionSuccessful();}finally{db.endTransaction();}return removed;
    }
    synchronized int pruneExpired(){long cutoff=System.currentTimeMillis()-RouteRules.MAX_AGE_MS;SQLiteDatabase db=getWritableDatabase();return db.delete("points","captured<?",new String[]{Long.toString(cutoff)})+db.delete("gaps","julianday(at)<julianday(?)",new String[]{RouteRules.iso(cutoff)});}
    synchronized void acknowledge(JSONArray sent, JSONArray acknowledged) {
        // Delete only IDs actually sent in this request and explicitly acknowledged.
        if(acknowledged==null)return;
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{
            for(int i=0;i<acknowledged.length();i++){String id=acknowledged.optString(i);for(int j=0;j<sent.length();j++)if(id.equals(sent.optJSONObject(j).optString("id"))){db.delete("points","id=?",new String[]{id});break;}}
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    synchronized void gap(String reason,String at){
        if(!ContinuousPolicy.inWindow(RouteRules.millis(at)))return;
        try(Cursor c=getReadableDatabase().rawQuery("SELECT reason FROM gaps ORDER BY id DESC LIMIT 1",null)){if(c.moveToFirst()&&reason.equals(c.getString(0)))return;}
        ContentValues v=new ContentValues();v.put("reason",reason);v.put("at",at);getWritableDatabase().insert("gaps",null,v);
        getWritableDatabase().execSQL("DELETE FROM gaps WHERE id NOT IN (SELECT id FROM gaps ORDER BY id DESC LIMIT 64)");
    }
    synchronized JSONObject firstGap() throws JSONException {
        try(Cursor c=getReadableDatabase().rawQuery("SELECT id,reason,at FROM gaps ORDER BY at,id LIMIT 1",null)) { if(!c.moveToFirst())return null;return new JSONObject().put("id",c.getLong(0)).put("reason",c.getString(1)).put("at",c.getString(2)); }
    }
    synchronized void deleteGap(long id){getWritableDatabase().delete("gaps","id=?",new String[]{Long.toString(id)});}
    synchronized void clearDay() {
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();try{
            db.delete("points",null,null);db.delete("gaps",null,null);
            db.delete("meta","key<>?",new String[]{"deviceId"});db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
}
