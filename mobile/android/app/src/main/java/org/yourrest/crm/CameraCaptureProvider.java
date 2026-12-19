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
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/** Nonexported and URI-granted: never exposes arbitrary cache, database, or application files. */
public final class CameraCaptureProvider extends ContentProvider {
    private static final Map<String, Boolean> files = new HashMap<>();
    static String authority(Context context) { return context.getPackageName() + ".camera"; }
    static synchronized Uri create(Context context) throws IOException {
        File file = CameraFiles.create(context.getCacheDir());
        files.put(file.getName(), true);
        return new Uri.Builder().scheme("content").authority(authority(context)).appendPath("capture").appendPath(file.getName()).build();
    }
    private static String name(Context context, Uri uri) throws FileNotFoundException {
        if (uri == null || !"content".equals(uri.getScheme()) || !authority(context).equals(uri.getAuthority()) || uri.getQuery() != null || uri.getFragment() != null || uri.getPathSegments().size() != 2 || !"capture".equals(uri.getPathSegments().get(0))) throw new FileNotFoundException("Invalid camera URI");
        String name = uri.getLastPathSegment();
        if (!CameraFiles.validName(name) || !("/capture/" + name).equals(uri.getEncodedPath())) throw new FileNotFoundException("Invalid camera URI");
        return name;
    }
    static synchronized File file(Context context, Uri uri) throws FileNotFoundException {
        String name = name(context, uri);
        if (!files.containsKey(name)) throw new FileNotFoundException("Unknown camera URI");
        try { return CameraFiles.resolve(context.getCacheDir(), name); }
        catch (IOException invalid) { throw new FileNotFoundException("Camera file unavailable"); }
    }
    static synchronized void complete(Context context, Uri uri, boolean keep) {
        if (uri == null) return;
        try {
            String name = name(context, uri);
            if (!files.containsKey(name)) return;
            if (keep) files.put(name, false);
            else {
                files.remove(name);
                try { CameraFiles.resolve(context.getCacheDir(), name).delete(); } catch (IOException ignored) { }
            }
        } catch (FileNotFoundException ignored) { }
    }
    static synchronized void cleanupOrphans(Context context) {
        // No live URI is deleted. Old process-lost captures are not exposed and can be removed.
        try {
            File[] cached = CameraFiles.directory(context.getCacheDir()).listFiles();
            if (cached == null) return;
            for (File file : cached) if (CameraFiles.validName(file.getName()) && !files.containsKey(file.getName())) {
                try { CameraFiles.resolve(context.getCacheDir(), file.getName()).delete(); } catch (IOException ignored) { }
            }
        } catch (IOException ignored) { }
    }
    @Override public void attachInfo(Context context, ProviderInfo info) {
        if (info.exported || !info.grantUriPermissions) throw new SecurityException("Unsafe camera provider configuration");
        super.attachInfo(context, info);
    }
    @Override public boolean onCreate() { return true; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        synchronized (CameraCaptureProvider.class) {
            File file = file(getContext(), uri);
            int flags;
            if ("r".equals(mode)) flags = ParcelFileDescriptor.MODE_READ_ONLY;
            else {
                if (!Boolean.TRUE.equals(files.get(file.getName()))) throw new FileNotFoundException("Camera capture is read only");
                if ("w".equals(mode) || "wt".equals(mode)) flags = ParcelFileDescriptor.MODE_WRITE_ONLY | ParcelFileDescriptor.MODE_TRUNCATE;
                else if ("rw".equals(mode)) flags = ParcelFileDescriptor.MODE_READ_WRITE;
                else if ("rwt".equals(mode)) flags = ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_TRUNCATE;
                else throw new FileNotFoundException("Unsupported camera mode");
            }
            return ParcelFileDescriptor.open(file, flags);
        }
    }
    @Override public String getType(Uri uri) { try { file(getContext(), uri); return "image/jpeg"; } catch (FileNotFoundException invalid) { return null; } }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = file(getContext(), uri);
            String[] columns = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
            MatrixCursor cursor = new MatrixCursor(columns, 1);
            Object[] values = new Object[columns.length];
            for (int i = 0; i < columns.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) values[i] = "Yourrest-" + file.getName();
                if (OpenableColumns.SIZE.equals(columns[i])) values[i] = file.length();
            }
            cursor.addRow(values); return cursor;
        } catch (FileNotFoundException invalid) { return null; }
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { throw new UnsupportedOperationException(); }
}
