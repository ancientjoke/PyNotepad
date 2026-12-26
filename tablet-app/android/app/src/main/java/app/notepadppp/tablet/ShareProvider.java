package app.notepadppp.tablet;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.List;

/** Lets the app that the user shares a file with read exactly this file. */
public class ShareProvider extends ContentProvider {
    static File folder(Context context) {
        return new File(context.getCacheDir(), "out");
    }

    static Uri uriOf(Context context, String token, String name) {
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".share").appendPath(token).appendPath(name).build();
    }

    /** An empty file for the camera app to fill. */
    static Uri newPhoto(Context context) throws IOException {
        String token = "photo-" + System.currentTimeMillis();
        File file = new File(new File(folder(context), token), "Photo.jpg");
        if (!file.getParentFile().mkdirs() || !file.createNewFile()) throw new IOException("No room for a photo");
        return uriOf(context, token, file.getName());
    }

    private File fileOf(Uri uri) {
        List<String> parts = uri.getPathSegments();
        // getName() cuts off anything that would lead out of the folder
        return parts.size() != 2 ? null : new File(new File(folder(getContext()), new File(parts.get(0)).getName()), new File(parts.get(1)).getName());
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = fileOf(uri);
        if (file == null || !file.isFile()) throw new FileNotFoundException(String.valueOf(uri));
        // Only the camera writes, and only its own photo
        boolean photo = uri.getPathSegments().get(0).startsWith("photo-");
        if (!"r".equals(mode) && !photo) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] arguments, String order) {
        String[] columns = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        MatrixCursor cursor = new MatrixCursor(columns);
        File file = fileOf(uri);
        if (file == null || !file.isFile()) return cursor;
        Object[] row = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            row[i] = OpenableColumns.DISPLAY_NAME.equals(columns[i]) ? file.getName() : OpenableColumns.SIZE.equals(columns[i]) ? (Object) file.length() : null;
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        String name = String.valueOf(uri.getLastPathSegment());
        return name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".png") ? "image/png" : name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".zip") ? "application/zip" : "application/octet-stream";
    }

    @Override public boolean onCreate() { return true; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] arguments) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] arguments) { return 0; }
}
