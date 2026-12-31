package app.notepadppp.tablet;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * What the page can ask the tablet to do. Methods with an id answer later through
 * nppReply(id, ok, value).
 */
class Shell {
    private final MainActivity activity;
    private final WebView web;
    private final Recognizer recognizer;
    private final WetInk ink;
    private final File folder; // files on their way out of the app
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private String savingId;
    private File saving;
    private int counter;
    private boolean closed;

    Shell(MainActivity activity, WebView web, WetInk ink) {
        this.ink = ink;
        this.activity = activity;
        this.web = web;
        folder = ShareProvider.folder(activity);
        delete(folder); // left over from last time
        recognizer = new Recognizer(this::reply);
    }

    void close() {
        closed = true;
        worker.shutdown();
        recognizer.close();
    }

    private void reply(String id, boolean ok, String value) {
        String script = "nppReply(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(value == null ? "" : value) + ")";
        activity.runOnUiThread(() -> { if (!closed) web.evaluateJavascript(script, null); });
    }

    private static void delete(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File f : inside) delete(f);
        file.delete();
    }

    // The pen, see WetInk --------------------------------------------------------------

    @JavascriptInterface
    public void penStyle(String json) {
        activity.runOnUiThread(() -> ink.setStyle(json));
    }

    @JavascriptInterface
    public void keepAwake(boolean on) {
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @JavascriptInterface
    public void quickScreen(boolean on) {
        activity.runOnUiThread(() -> activity.quickScreen(on));
    }

    @JavascriptInterface
    public void penPointer(boolean shown) {
        activity.runOnUiThread(() -> { if (ink.getParent() instanceof WetInk.Frame) ((WetInk.Frame) ink.getParent()).pointer = shown; });
    }

    /** The page has drawn a finished line: take away the one of Android with the picture that shows it. */
    @JavascriptInterface
    public void penDone() {
        activity.runOnUiThread(() -> {
            if (closed) return;
            web.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long id) {
                    ink.postOnAnimation(ink::done);
                }
            });
        });
    }

    @JavascriptInterface
    public void penStop() {
        activity.runOnUiThread(ink::stop);
    }

    // Files ---------------------------------------------------------------------------

    @JavascriptInterface
    public synchronized String beginFile(String name) throws IOException {
        String token = System.currentTimeMillis() + "-" + counter++;
        File file = new File(new File(folder, token), new File(name).getName());
        if (!file.getParentFile().mkdirs() || !file.createNewFile()) throw new IOException("No room for a file");
        return token;
    }

    private File fileOf(String token) throws IOException {
        File[] files = new File(folder, new File(token).getName()).listFiles();
        if (files == null || files.length != 1) throw new IOException("Unknown file");
        return files[0];
    }

    @JavascriptInterface
    public void writeFile(String token, String base64) throws IOException {
        try (OutputStream out = new FileOutputStream(fileOf(token), true)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
        }
    }

    @JavascriptInterface
    public void cancelFile(String token) {
        delete(new File(folder, new File(token).getName()));
    }

    @JavascriptInterface
    public void finishFile(String id, String token, String type, String how) {
        activity.runOnUiThread(() -> {
            try {
                File file = fileOf(token);
                if (how.equals("share")) {
                    Uri uri = ShareProvider.uriOf(activity, token, file.getName());
                    Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri);
                    send.setClipData(ClipData.newRawUri(file.getName(), uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    activity.startActivity(Intent.createChooser(send, null));
                    reply(id, true, "done");
                    return;
                }
                if (savingId != null) reply(savingId, true, "cancelled");
                savingId = id;
                saving = file;
                activity.askWhereToSave(file.getName(), type);
            } catch (IOException | RuntimeException e) {
                savingId = null;
                reply(id, false, String.valueOf(e.getMessage()));
            }
        });
    }

    /** The place that was chosen for the file, or null. */
    void saveTo(Uri target) {
        String id = savingId;
        File file = saving;
        savingId = null;
        if (id == null) return;
        if (target == null) {
            reply(id, true, "cancelled");
            delete(file.getParentFile());
            return;
        }
        worker.execute(() -> {
            try (OutputStream out = activity.getContentResolver().openOutputStream(target, "wt")) {
                if (out == null) throw new IOException("The place cannot be written to");
                Files.copy(file.toPath(), out);
                reply(id, true, "done");
            } catch (IOException | RuntimeException e) {
                reply(id, false, String.valueOf(e.getMessage()));
            } finally {
                delete(file.getParentFile());
            }
        });
    }

    @JavascriptInterface
    public String takeIncoming() {
        return activity.takeIncoming();
    }

    @JavascriptInterface
    public void copyText(String text) {
        activity.runOnUiThread(() -> activity.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Notepad+++", text)));
    }

    /** What was copied in another app: {"text"} or {"data", "type"} for a picture, and "at" in milliseconds. */
    @JavascriptInterface
    public void readClipboard(String id) {
        activity.runOnUiThread(() -> {
            ClipData clip = activity.getSystemService(ClipboardManager.class).getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) { reply(id, true, "{}"); return; }
            ClipData.Item item = clip.getItemAt(0);
            long at = clip.getDescription().getTimestamp();
            worker.execute(() -> {
                try {
                    JSONObject out = new JSONObject().put("at", at);
                    String type = item.getUri() == null ? null : activity.getContentResolver().getType(item.getUri());
                    if (type != null && type.startsWith("image/")) {
                        java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                        try (java.io.InputStream in = activity.getContentResolver().openInputStream(item.getUri())) {
                            byte[] part = new byte[65536];
                            for (int n; in != null && (n = in.read(part)) > 0; ) {
                                bytes.write(part, 0, n);
                                if (bytes.size() > 30_000_000) throw new IOException("The picture is too large");
                            }
                        }
                        out.put("type", type).put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                    } else {
                        CharSequence text = item.coerceToText(activity);
                        out.put("text", text == null ? "" : text.toString());
                    }
                    reply(id, true, out.toString());
                } catch (Exception e) {
                    reply(id, false, String.valueOf(e.getMessage()));
                }
            });
        });
    }

    @JavascriptInterface
    public void setLight(boolean light) {
        activity.runOnUiThread(() -> activity.setLight(light));
    }

    @JavascriptInterface
    public void openWeb(String address) {
        Uri uri = Uri.parse(address);
        if (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme())) return; // only the web, no other apps
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (RuntimeException ignored) { /* no browser */ }
        });
    }

    @JavascriptInterface
    public void shareText(String title, String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text);
        activity.runOnUiThread(() -> activity.startActivity(Intent.createChooser(send, null)));
    }

    // Handwriting ------------------------------------------------------------------------

    @JavascriptInterface
    public boolean canRecognize() {
        return true;
    }

    @JavascriptInterface
    public String languages() {
        return recognizer.languages();
    }

    @JavascriptInterface
    public void languageReady(String id, String language) {
        recognizer.isReady(id, language);
    }

    @JavascriptInterface
    public void downloadLanguage(String id, String language) {
        recognizer.download(id, language);
    }

    @JavascriptInterface
    public void recognize(String id, String language, String strokes, float height) {
        recognizer.recognize(id, language, strokes, height);
    }
}
