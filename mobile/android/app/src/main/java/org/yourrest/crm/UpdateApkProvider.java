package org.yourrest.crm;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Installer-only read grants; cannot expose settings, WebView files, routes or arbitrary paths. */
public final class UpdateApkProvider extends ContentProvider {
    static File directory(Context context) throws java.io.IOException {
        File directory=new File(context.getFilesDir(),"gsco-update-apks");
        if(!directory.isDirectory()&&!directory.mkdirs())throw new java.io.IOException("Update storage unavailable");
        return directory;
    }
    static File verified(Context context,String hash) throws java.io.IOException {
        if(hash==null||!hash.matches("[0-9a-f]{64}"))throw new java.io.IOException("Invalid update name");
        File base=directory(context).getCanonicalFile(),file=new File(base,hash+".apk").getCanonicalFile();
        if(!base.equals(file.getParentFile()))throw new java.io.IOException("Invalid update path");
        return file;
    }
    static Uri uri(Context context,String hash){return new Uri.Builder().scheme("content").authority(context.getPackageName()+".updates").appendPath(hash+".apk").build();}
    private File resolve(Uri uri) throws FileNotFoundException {
        try{
            if(uri==null||!"content".equals(uri.getScheme())||!(getContext().getPackageName()+".updates").equals(uri.getAuthority())||uri.getQuery()!=null||uri.getFragment()!=null||uri.getPathSegments().size()!=1)throw new Exception();
            String name=uri.getLastPathSegment();
            if(name==null||!name.matches("[0-9a-f]{64}\\.apk")||!("/"+name).equals(uri.getEncodedPath()))throw new Exception();
            File file=verified(getContext(),name.substring(0,64));
            if(!file.isFile())throw new Exception();
            return file;
        }catch(Exception invalid){throw new FileNotFoundException("Update APK unavailable");}
    }
    @Override public void attachInfo(Context context,ProviderInfo info){if(info.exported||!info.grantUriPermissions)throw new SecurityException("Unsafe update provider");super.attachInfo(context,info);}
    @Override public boolean onCreate(){return true;}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {if(!"r".equals(mode))throw new FileNotFoundException("Read only");return ParcelFileDescriptor.open(resolve(uri),ParcelFileDescriptor.MODE_READ_ONLY);}
    @Override public String getType(Uri uri){try{resolve(uri);return "application/vnd.android.package-archive";}catch(Exception missing){return null;}}
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String sort){
        try{File file=resolve(uri);String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;MatrixCursor cursor=new MatrixCursor(columns,1);Object[] row=new Object[columns.length];for(int i=0;i<columns.length;i++){if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))row[i]="Yourrest-update.apk";if(OpenableColumns.SIZE.equals(columns[i]))row[i]=file.length();}cursor.addRow(row);return cursor;}catch(Exception missing){return null;}
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String selection,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String selection,String[] args){throw new UnsupportedOperationException();}
}
