package app.notepadppp.tablet;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.PermissionRequest;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Collections;
import java.util.Set;

/** Shows the app, which is a local web page, and gives it files from the tablet. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net"; // reserved for pages inside of apps
    private static final String START = "https://" + HOST + "/app/index.html";
    private static final int OLDEST_WEBVIEW = 100;
    private static final int PICK = 1, SAVE = 2, PHOTO = 3, MICROPHONE = 4;

    private WebView web;
    private Shell shell;
    private ValueCallback<Uri[]> picking;
    private Uri photo; // where the camera puts its picture
    private PermissionRequest listening;
    private boolean loaded;
    private static long lastCrash = -60_000;
    private final List<Uri> incoming = new ArrayList<>();
    private int taken; // how many of the incoming files the page knows about

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        WetInk.Frame frame = new WetInk.Frame(this, web);
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);
        shell = new Shell(this, web, frame.ink);
        web.setBackgroundColor(0xFF000000);
        web.addJavascriptInterface(shell, "NppShell");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        if (state == null) receive(getIntent());
        if (tooOld()) return;
        web.loadUrl(START);
    }

    /** The highest refresh rate of the screen at its present size, so that ink and page follow sooner. */
    void quickScreen(boolean on) {
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode now = display.getMode(), best = now;
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == now.getPhysicalWidth() && mode.getPhysicalHeight() == now.getPhysicalHeight() && mode.getRefreshRate() > best.getRefreshRate()) best = mode;
        }
        WindowManager.LayoutParams wanted = getWindow().getAttributes();
        wanted.preferredDisplayModeId = on ? best.getModeId() : 0;
        getWindow().setAttributes(wanted);
    }

    /** Bars of the system in the colors of the app. */
    void setLight(boolean light) {
        int color = light ? 0xFFFFFFFF : 0xFF000000;
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        int bars = light ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0;
        getWindow().getDecorView().setSystemUiVisibility(bars);
    }

    private boolean tooOld() {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        try {
            if (info != null && Integer.parseInt(info.versionName.split("\\.")[0]) >= OLDEST_WEBVIEW) return false;
        } catch (NumberFormatException e) {
            return false; // an unusual build: try it
        }
        sorry("An update is needed", "Please update \"Android System WebView\" and Chrome in the Play Store, then start Notepad+++ again.");
        return true;
    }

    private void sorry(String title, String text) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(text).setPositiveButton("Close", (dialog, which) -> finish()).setCancelable(false).show();
    }

    private void removePage() {
        if (web == null) return;
        shell.close();
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        web = null;
    }

    /** Only files from inside of this app are ever loaded; nothing comes from the internet. */
    private class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if ("https".equals(url.getScheme()) && HOST.equals(url.getHost()) && path != null) {
                try {
                    if (path.startsWith("/app/")) {
                        String name = path.substring(5);
                        return answer(200, "OK", typeOf(name), getAssets().open("www/" + name));
                    }
                    if (path.startsWith("/incoming/")) {
                        Uri file;
                        synchronized (incoming) { file = incoming.get(Integer.parseInt(path.substring(10))); }
                        return answer(200, "OK", "application/octet-stream", getContentResolver().openInputStream(file));
                    }
                } catch (IOException | RuntimeException e) {
                    return answer(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
                }
            }
            return answer(403, "Forbidden", "text/plain", new ByteArrayInputStream(new byte[0]));
        }

        private WebResourceResponse answer(int status, String reason, String type, java.io.InputStream body) {
            return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, status, reason, Collections.singletonMap("Cache-Control", "no-store"), body);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.getUrl().toString().equals(START);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            loaded = true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Usually too little memory: start the page again, notes are saved all the time.
            // If that happens again right away, starting over does not help.
            loaded = false;
            long now = SystemClock.elapsedRealtime();
            boolean again = now - lastCrash < 60_000;
            lastCrash = now;
            removePage();
            if (again) sorry("Notepad+++ had to stop", "Please update \"Android System WebView\" in the Play Store, or restart the tablet. Your notes are still there.");
            else recreate();
            return true;
        }
    }

    static String typeOf(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    // Choosing files -------------------------------------------------------------------

    private class Files extends WebChromeClient {
        /** Recording sound: the page may, if the user allows it to the app. */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (!HOST.equals(request.getOrigin().getHost()) || !Arrays.equals(request.getResources(), new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE})) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(request.getResources());
            } else {
                listening = request;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MICROPHONE);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = callback;
            if (params.isCaptureEnabled()) return takePhoto();
            Set<String> types = new LinkedHashSet<>();
            for (String entry : params.getAcceptTypes()) {
                for (String type : entry.split(",")) if (type.contains("/")) types.add(type.trim());
            }
            if (types.contains("application/zip")) types.add("application/x-zip-compressed");
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(types.size() == 1 ? types.iterator().next() : "*/*");
            if (types.size() > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(intent, PICK);
            } catch (RuntimeException e) {
                picking = null;
                return false;
            }
            return true;
        }
    }

    private boolean takePhoto() {
        try {
            photo = ShareProvider.newPhoto(this);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo);
            intent.setClipData(ClipData.newRawUri("photo", photo));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, PHOTO);
            return true;
        } catch (IOException | RuntimeException e) {
            picking = null;
            return false;
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != MICROPHONE || listening == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) listening.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else listening.deny();
        listening = null;
    }

    void askWhereToSave(String name, String type) {
        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_TITLE, name), SAVE);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        List<Uri> files = result == RESULT_OK ? filesOf(data) : new ArrayList<>();
        if (request == PICK && picking != null) {
            picking.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            picking = null;
        } else if (request == PHOTO && picking != null) {
            picking.onReceiveValue(result == RESULT_OK ? new Uri[]{photo} : null);
            picking = null;
        } else if (request == SAVE) {
            shell.saveTo(files.isEmpty() ? null : files.get(0));
        }
    }

    private static List<Uri> filesOf(Intent intent) {
        List<Uri> files = new ArrayList<>();
        if (intent == null) return files;
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) files.add(clip.getItemAt(i).getUri());
        }
        if (files.isEmpty() && intent.getData() != null) files.add(intent.getData());
        return files;
    }

    // Files from other apps ---------------------------------------------------------------

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (receive(intent) && loaded) web.evaluateJavascript("window.nppIncoming && nppIncoming()", null);
    }

    private boolean receive(Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return false;
        List<Uri> files = filesOf(intent);
        if (files.isEmpty() && intent.getParcelableExtra(Intent.EXTRA_STREAM) instanceof Uri) files.add(intent.getParcelableExtra(Intent.EXTRA_STREAM));
        synchronized (incoming) {
            // Only what another app really handed over, never this app's own private files
            for (Uri file : files) if ("content".equals(file.getScheme()) && !(getPackageName() + ".share").equals(file.getAuthority())) incoming.add(file);
        }
        return !files.isEmpty();
    }

    String takeIncoming() {
        JSONArray list = new JSONArray();
        synchronized (incoming) {
            for (; taken < incoming.size(); taken++) {
                Uri file = incoming.get(taken);
                String type = getContentResolver().getType(file), name = "Document";
                try (Cursor cursor = getContentResolver().query(file, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) name = cursor.getString(0);
                } catch (RuntimeException ignored) { /* the other app does not tell the name */ }
                try {
                    list.put(new JSONObject().put("url", "https://" + HOST + "/incoming/" + taken).put("name", name).put("type", type == null ? "" : type));
                } catch (JSONException ignored) { /* cannot happen with plain texts */ }
            }
        }
        return list.toString();
    }

    // Leaving --------------------------------------------------------------------------------

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!loaded) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("Boolean(window.nppBack && nppBack())", handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
    }

    @Override
    protected void onPause() {
        if (loaded) web.evaluateJavascript("window.npp && npp.saveAll()", null);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        removePage();
        super.onDestroy();
    }
}
