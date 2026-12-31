package app.planmark.demo;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * PlanMark como app de Android (demostración): la web va dentro de la app (assets/www) y se sirve desde
 * https://appassets.androidplatform.net (origen seguro: IndexedDB, módulos, service worker, cámara).
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int REQ_FILES = 1, REQ_PERMS = 2;

    private WebView web;
    private Chrome chrome;
    private WebViewAssetLoader assets;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private FrameLayout root;
    private final Map<Integer, PendingSave> pendingSaves = new ConcurrentHashMap<>();
    private final AtomicInteger nextSaveId = new AtomicInteger(1);

    private static final class PendingSave {
        final OutputStream out;
        final String name;
        final Uri uri;
        final File file;

        PendingSave(OutputStream out, String name, Uri uri, File file) {
            this.out = out;
            this.name = name;
            this.uri = uri;
            this.file = file;
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        assets = new WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/", new WebViewAssetLoader.PathHandler() {
                final WebViewAssetLoader.AssetsPathHandler files = new WebViewAssetLoader.AssetsPathHandler(MainActivity.this);

                @Override
                public WebResourceResponse handle(String path) {
                    // Sin servidor: la API no existe (la app arranca en modo local, como en GitHub Pages)
                    if (path.startsWith("api/")) return notFound();
                    WebResourceResponse r = files.handle("www/" + (path.isEmpty() ? "index.html" : path));
                    if (r != null && path.endsWith(".wasm")) r.setMimeType("application/wasm");
                    if (r != null && (path.endsWith(".mjs") || path.endsWith(".js"))) r.setMimeType("text/javascript");
                    if (r != null && path.endsWith(".webmanifest")) r.setMimeType("application/manifest+json");
                    return r != null ? r : notFound();
                }
            })
            .build();

        root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B1530"));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " PlanMarkAndroid/" + BuildConfigCompat.versionName(this));

        web.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(DOWNLOAD_SHIM, null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // Enlaces externos (correo, WhatsApp, webs): a la app del sistema
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }
        });
        // El service worker también se sirve desde los assets
        if (Build.VERSION.SDK_INT >= 24) {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                    return assets.shouldInterceptRequest(request.getUrl());
                }
            });
        }
        chrome = new Chrome();
        web.setWebChromeClient(chrome);
        web.addJavascriptInterface(new Bridge(), "PlanMarkAndroid");
        // Descargas (copias .zip, PDF, CSV): la web las crea como blob:; el puente de JS las guarda en Descargas por trozos
        web.setDownloadListener((url, ua, disposition, mime, length) -> {
            if (url.startsWith("blob:")) web.evaluateJavascript("window.__pmSaveBlob && window.__pmSaveBlob(" + quote(url) + ", null)", null);
            else if (url.startsWith("data:")) saveDataUrl(url, "archivo");
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                this::handleBack
            );
        }

        if (state != null) web.restoreState(state);
        else web.loadUrl(START);
    }

    /**
     * La web descarga creando un enlace <a download> con un blob: o data: y pulsándolo. En el WebView eso no guarda nada,
     * así que se intercepta el clic, se lee el archivo por trozos de 512 KB (evitando saturar memoria en copias grandes)
     * y se pasa a Android con su nombre.
     */
    private static final String DOWNLOAD_SHIM = "(function(){if(window.__pmSaveBlob)return;"
        + "var CHUNK=524288;"
        + "function b64(buf){var u=new Uint8Array(buf),s='',i=0;for(;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)}"
        + "window.__pmSaveBlob=function(href,name){fetch(href).then(function(r){return r.blob()}).then(async function(b){"
        + "var id=PlanMarkAndroid.beginSave(name||'PlanMark',b.type||'application/octet-stream');if(id<=0)return;"
        + "try{for(var off=0;off<b.size;off+=CHUNK){var ab=await b.slice(off,off+CHUNK).arrayBuffer();"
        + "if(!PlanMarkAndroid.writeChunk(id,b64(ab))){PlanMarkAndroid.abortSave(id);return;}}"
        + "PlanMarkAndroid.finishSave(id)}catch(e){PlanMarkAndroid.abortSave(id)}})};"
        + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');"
        + "if(!a)return;var h=a.href||'';if(h.indexOf('blob:')===0||h.indexOf('data:')===0){e.preventDefault();e.stopPropagation();window.__pmSaveBlob(h,a.getAttribute('download'))}},true)})();";

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    private static String quote(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    private void handleBack() {
        if (fullscreenView != null) {
            chrome.onHideCustomView();
            return;
        }
        // La web usa el historial para cerrar diálogos, cámara, visores… (igual que el botón Atrás de Chrome)
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (fullscreenView != null || web.canGoBack()) handleBack();
        else super.onBackPressed();
    }

    // ---------- Cámara, micrófono, archivos y vídeo a pantalla completa ----------
    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                List<String> need = new ArrayList<>();
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && !granted(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && !granted(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
                }
                if (need.isEmpty()) {
                    request.grant(request.getResources());
                } else {
                    pendingPermission = request;
                    requestPermissions(need.toArray(new String[0]), REQ_PERMS);
                }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                Intent i = params.createIntent();
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                // Android oculta .fbx/.ifc/.zip si se filtra por tipo: con «*/*» se ve todo (la web valida la extensión)
                String[] types = params.getAcceptTypes();
                boolean any = types.length == 0 || types[0].isEmpty() || String.join(",", types).contains("*/*") || String.join(",", types).contains(".");
                if (any) i.setType("*/*");
                startActivityForResult(Intent.createChooser(i, null), REQ_FILES);
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            fullscreenView = view;
            fullscreenCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            immersive(true);
        }

        @Override
        public void onHideCustomView() {
            if (fullscreenView == null) return;
            root.removeView(fullscreenView);
            fullscreenView = null;
            if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
            immersive(false);
        }
    }

    private void immersive(boolean on) {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : 0);
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private boolean granted(String p) {
        return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != REQ_PERMS || pendingPermission == null) return;
        List<String> ok = new ArrayList<>();
        for (String r : pendingPermission.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && granted(Manifest.permission.CAMERA)) ok.add(r);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && granted(Manifest.permission.RECORD_AUDIO)) ok.add(r);
        }
        if (ok.isEmpty()) pendingPermission.deny();
        else pendingPermission.grant(ok.toArray(new String[0]));
        pendingPermission = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILES || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int k = 0; k < uris.length; k++) uris[k] = data.getClipData().getItemAt(k).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[] { data.getData() };
            }
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    // ---------- Guardar descargas en la carpeta Descargas ----------
    private void saveDataUrl(String dataUrl, String name) {
        int comma = dataUrl.indexOf(',');
        String meta = dataUrl.substring(5, comma);
        String mime = meta.split(";")[0];
        save(Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT), name, mime.isEmpty() ? "application/octet-stream" : mime);
    }

    private PendingSave openDownload(String rawName, String rawMime) throws Exception {
        String name = (rawName == null || rawName.isEmpty()) ? "PlanMark" : new File(rawName).getName();
        String mime = (rawMime == null || rawMime.isEmpty()) ? "application/octet-stream" : rawMime;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new IllegalStateException("No se pudo crear el archivo en Descargas");
            OutputStream o = getContentResolver().openOutputStream(uri);
            if (o == null) throw new IllegalStateException("No se pudo abrir el flujo de salida");
            return new PendingSave(o, name, uri, null);
        }
        if (!granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, 3);
        File f = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), name);
        return new PendingSave(new FileOutputStream(f), name, null, f);
    }

    private void closeQuietly(PendingSave ps, boolean deletePartial) {
        try {
            ps.out.close();
        } catch (Exception ignored) {
        }
        if (deletePartial) {
            if (ps.uri != null) {
                try { getContentResolver().delete(ps.uri, null, null); } catch (Exception ignored) {}
            } else if (ps.file != null) {
                ps.file.delete();
            }
        }
    }

    private void save(byte[] bytes, String name, String mime) {
        PendingSave ps = null;
        try {
            ps = openDownload(name, mime);
            ps.out.write(bytes);
            closeQuietly(ps, false);
            String finalName = ps.name;
            runOnUiThread(() -> Toast.makeText(this, "Guardado en Descargas: " + finalName, Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            if (ps != null) closeQuietly(ps, true);
            runOnUiThread(() -> Toast.makeText(this, "No se pudo guardar " + name, Toast.LENGTH_LONG).show());
        }
    }

    @Override
    protected void onDestroy() {
        for (PendingSave ps : pendingSaves.values()) closeQuietly(ps, true);
        pendingSaves.clear();
        super.onDestroy();
    }

    /** Lo que la web puede pedir a Android. */
    public class Bridge {
        @JavascriptInterface
        public int beginSave(String name, String mime) {
            try {
                PendingSave ps = openDownload(name, mime);
                int id = nextSaveId.getAndIncrement();
                pendingSaves.put(id, ps);
                return id;
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "No se pudo guardar " + (name == null ? "archivo" : name), Toast.LENGTH_LONG).show());
                return -1;
            }
        }

        @JavascriptInterface
        public boolean writeChunk(int id, String base64) {
            PendingSave ps = pendingSaves.get(id);
            if (ps == null) return false;
            try {
                if (base64 != null && !base64.isEmpty()) ps.out.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void finishSave(int id) {
            PendingSave ps = pendingSaves.remove(id);
            if (ps == null) return;
            try {
                ps.out.flush();
                closeQuietly(ps, false);
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Guardado en Descargas: " + ps.name, Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                closeQuietly(ps, true);
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "No se pudo guardar " + ps.name, Toast.LENGTH_LONG).show());
            }
        }

        @JavascriptInterface
        public void abortSave(int id) {
            PendingSave ps = pendingSaves.remove(id);
            if (ps == null) return;
            closeQuietly(ps, true);
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "No se pudo guardar " + ps.name, Toast.LENGTH_LONG).show());
        }

        @JavascriptInterface
        public void saveBase64(String base64, String name, String mime) {
            save(Base64.decode(base64, Base64.DEFAULT), name == null || name.isEmpty() ? "PlanMark" : name, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }

    /** versionName sin depender de BuildConfig (desactivado por defecto en AGP 8). */
    static final class BuildConfigCompat {
        static String versionName(Activity a) {
            try {
                return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "?";
            }
        }
    }
}
