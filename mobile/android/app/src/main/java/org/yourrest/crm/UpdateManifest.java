package org.yourrest.crm;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;

/** Trusted-manifest shape rules shared by NativeUpdater and the JVM/native tests. Unknown keys are ignored. */
final class UpdateManifest {
    static final int SCHEMA=1,MIN_NOTES=1,MAX_NOTES=12,MAX_NOTE_LENGTH=500;
    static final String[] STRING_FIELDS={"packageName","versionName","apkUrl","sha256","certificateSha256"};
    static long integer(JSONObject json,String key) throws Exception {
        Object raw=json.get(key);
        if(!(raw instanceof Number)||((Number)raw).doubleValue()!=((Number)raw).longValue())throw new IOException("Invalid integer");
        return ((Number)raw).longValue();
    }
    static UpdateRules.Release parse(JSONObject json){
        try{
            if(integer(json,"schemaVersion")!=SCHEMA)throw new IOException("Unsupported manifest");
            JSONArray notes=json.getJSONArray("releaseNotes");
            if(notes.length()<MIN_NOTES||notes.length()>MAX_NOTES)throw new IOException("Invalid notes count");
            for(int i=0;i<notes.length();i++){Object note=notes.get(i);if(!(note instanceof String)||((String)note).trim().isEmpty()||((String)note).length()>MAX_NOTE_LENGTH)throw new IOException("Invalid release note");}
            Object published=json.get("publishedAt");
            if(!(published instanceof String)||!((String)published).matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z"))throw new IOException("Invalid publication date");
            for(String field:STRING_FIELDS)if(!(json.get(field) instanceof String))throw new IOException("Invalid string");
            return new UpdateRules.Release(json.getString("packageName"),json.getString("versionName"),integer(json,"versionCode"),json.getString("apkUrl"),integer(json,"sizeBytes"),json.getString("sha256"),json.getString("certificateSha256"));
        }catch(Exception invalid){throw new IllegalArgumentException("Invalid trusted update manifest",invalid);}
    }
    private UpdateManifest(){ }
}
