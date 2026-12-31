package io.github.streetzone.sinduk;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.util.*;

public class MainActivity extends Activity {
  private static final String HOST = "appassets.androidplatform.net";
  private static final int PICK = 1, DELETE = 2;

  private WebView web;
  private FrameLayout root;
  private View fullView;
  private WebChromeClient.CustomViewCallback fullCallback;
  private ValueCallback<Uri[]> chooser;
  private final List<Uri> picked = new ArrayList<>();
  private int removed, failed, pending;

  private OutputStream out;
  private Uri outUri;
  private File outFile;
  private String outMime;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    clearShared();
    applySecure(getPreferences(MODE_PRIVATE).getBoolean("secure", false));
    root = new FrameLayout(this);
    root.setFitsSystemWindows(true);
    web = new WebView(this);
    root.addView(web);
    setContentView(root);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(false);
    web.setBackgroundColor(0xff111315);
    web.addJavascriptInterface(new Bridge(), "Native");

    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!HOST.equals(u.getHost())) return null;
        String path = u.getPath().substring(1);
        if (path.isEmpty()) path = "index.html";
        String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript"
            : path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml"
            : path.endsWith(".png") ? "image/png" : "application/json";
        try {
          return new WebResourceResponse(mime, "utf-8", getAssets().open(path));
        } catch (IOException e) {
          return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
        }
      }
      // Only the bundled pages may load here, so no website can reach the bridge.
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        if (HOST.equals(r.getUrl().getHost())) return false;
        openExternal(r.getUrl().toString());
        return true;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = cb;
        String[] types = p.getAcceptTypes();
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(types.length > 0 && types[0].contains("/") ? types[0] : "*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        try { startActivityForResult(i, PICK); }
        catch (ActivityNotFoundException e) { chooser = null; return false; }
        return true;
      }
      @Override public void onShowCustomView(View v, CustomViewCallback cb) {
        fullView = v; fullCallback = cb;
        root.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setVisibility(View.GONE);
      }
      @Override public void onHideCustomView() { exitFull(); }
    });

    web.loadUrl("https://" + HOST + "/index.html");
  }

  private void exitFull() {
    if (fullView == null) return;
    root.removeView(fullView);
    fullView = null;
    web.setVisibility(View.VISIBLE);
    fullCallback.onCustomViewHidden();
  }

  @Override public void onBackPressed() {
    if (fullView != null) { exitFull(); return; }
    web.evaluateJavascript("(function(){try{return window.goBack?window.goBack():false;}catch(e){return false;}})()", handled -> {
        if (!"true".equals(handled)) moveTaskToBack(true);
    });
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    if (req == PICK && chooser != null) {
      List<Uri> uris = new ArrayList<>();
      if (res == RESULT_OK && data != null) {
        ClipData clip = data.getClipData();
        if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        else if (data.getData() != null) uris.add(data.getData());
      }
      picked.clear();
      picked.addAll(uris);
      chooser.onReceiveValue(uris.toArray(new Uri[0]));
      chooser = null;
    } else if (req == DELETE) {
      if (res == RESULT_OK) removed += pending; else failed += pending;
      report();
    }
  }

  /** Deletes the originals of files that the page has already encrypted and verified. */
  private void removeOriginals(String json) {
    removed = 0; failed = 0; pending = 0;
    List<Uri> media = new ArrayList<>();
    List<Uri> left = new ArrayList<>(picked);
    try {
      JSONArray list = new JSONArray(json);
      for (int n = 0; n < list.length(); n++) {
        JSONObject f = list.getJSONObject(n);
        Uri uri = take(left, f.getString("name"), f.getLong("size"));
        if (uri == null) { failed++; continue; }
        Uri m = asMedia(uri);
        if (m != null && Build.VERSION.SDK_INT >= 30) { media.add(m); continue; }
        try {
          if (DocumentsContract.deleteDocument(getContentResolver(), uri)) removed++; else failed++;
        } catch (Exception e) { failed++; }
      }
      if (!media.isEmpty() && Build.VERSION.SDK_INT >= 30) {
        pending = media.size();
        PendingIntent ask = MediaStore.createDeleteRequest(getContentResolver(), media);
        startIntentSenderForResult(ask.getIntentSender(), DELETE, null, 0, 0, 0);
        return;
      }
    } catch (Exception e) {
      failed += pending == 0 ? media.size() : pending;
    }
    report();
  }

  private Uri take(List<Uri> left, String name, long size) {
    for (Iterator<Uri> it = left.iterator(); it.hasNext();) {
      Uri u = it.next();
      try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
        if (c != null && c.moveToFirst() && name.equals(c.getString(0)) && size == c.getLong(1)) {
          it.remove();
          return u;
        }
      } catch (Exception ignored) { }
    }
    return null;
  }

  private Uri asMedia(Uri uri) {
    try {
      if ("com.android.providers.media.documents".equals(uri.getAuthority())) {
        String[] id = DocumentsContract.getDocumentId(uri).split(":");
        Uri base = id[0].equals("image") ? MediaStore.Images.Media.getContentUri("external")
            : id[0].equals("video") ? MediaStore.Video.Media.getContentUri("external")
            : id[0].equals("audio") ? MediaStore.Audio.Media.getContentUri("external")
            : MediaStore.Files.getContentUri("external");
        return ContentUris.withAppendedId(base, Long.parseLong(id[1]));
      }
      return MediaStore.getMediaUri(this, uri);
    } catch (Exception e) {
      return null;
    }
  }

  private void report() {
    web.evaluateJavascript("onRemoved(" + removed + "," + failed + ")", null);
  }

  private void openExternal(String url) {
    if (!url.startsWith("https://") && !url.startsWith("http://")) return;
    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
    catch (ActivityNotFoundException ignored) { }
  }

  private void applySecure(boolean on) {
    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
  }

  private void clearShared() {
    File[] files = new File(getCacheDir(), "share").listFiles();
    if (files != null) for (File f : files) f.delete();
  }

  private class Bridge {
    @JavascriptInterface public String version() {
      try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
      catch (Exception e) { return ""; }
    }
    @JavascriptInterface public void remove(String json) { runOnUiThread(() -> removeOriginals(json)); }
    @JavascriptInterface public void open(String url) { runOnUiThread(() -> openExternal(url)); }
    @JavascriptInterface public boolean secure() { return getPreferences(MODE_PRIVATE).getBoolean("secure", false); }
    @JavascriptInterface public void setSecure(boolean on) {
      getPreferences(MODE_PRIVATE).edit().putBoolean("secure", on).apply();
      runOnUiThread(() -> applySecure(on));
    }
    @JavascriptInterface public void copy(String text) {
      runOnUiThread(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Sinduk", text)));
    }

    // Files arrive from the page in base64 pieces: to Downloads, or to a private cache for sharing.
    @JavascriptInterface public synchronized boolean begin(String name, String mime, boolean forShare) {
      try {
        String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        outMime = mime; outUri = null; outFile = null;
        if (forShare) {
          File dir = new File(getCacheDir(), "share");
          dir.mkdirs();
          outFile = new File(dir, safe);
          out = new FileOutputStream(outFile);
        } else {
          ContentValues v = new ContentValues();
          v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
          v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
          v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
          outUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
          out = getContentResolver().openOutputStream(outUri);
        }
        return true;
      } catch (Exception e) { return false; }
    }
    @JavascriptInterface public synchronized boolean write(String base64) {
      try { out.write(Base64.decode(base64, Base64.DEFAULT)); return true; }
      catch (Exception e) { return false; }
    }
    @JavascriptInterface public synchronized boolean end() {
      try {
        out.close();
        if (outFile != null) {
          Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", outFile);
          Intent i = new Intent(Intent.ACTION_SEND).setType(outMime).putExtra(Intent.EXTRA_STREAM, u);
          i.setClipData(ClipData.newRawUri("", u));
          i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
          runOnUiThread(() -> startActivity(Intent.createChooser(i, "Share")));
        }
        return true;
      } catch (Exception e) { return false; }
    }
    
        @JavascriptInterface public void downloadUpdate(String urlStr) {
            new Thread(() -> {
                try {
                    java.io.File dir = new java.io.File(getCacheDir(), "share");
                    dir.mkdirs();
                    java.io.File apk = new java.io.File(dir, "update.apk");
                    java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(urlStr).openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.connect();
                    int total = conn.getContentLength();
                    java.io.InputStream in = conn.getInputStream();
                    java.io.FileOutputStream out = new java.io.FileOutputStream(apk);
                    byte[] buf = new byte[8192];
                    int len; long downloaded = 0; int lastPct = -1;
                    while ((len = in.read(buf)) != -1) {
                        out.write(buf, 0, len);
                        downloaded += len;
                        if (total > 0) {
                            int pct = (int) (downloaded * 100 / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                final int fp = pct;
                                runOnUiThread(() -> web.evaluateJavascript("window.onUpdateProgress && window.onUpdateProgress(" + fp + ")", null));
                            }
                        }
                    }
                    out.flush(); out.close(); in.close();
                    runOnUiThread(() -> web.evaluateJavascript("window.onUpdateProgress && window.onUpdateProgress(100, true)", null));
                } catch (Exception e) {
                    runOnUiThread(() -> web.evaluateJavascript("window.onUpdateProgress && window.onUpdateProgress(-1)", null));
                }
            }).start();
        }
        @JavascriptInterface public void installUpdate() {
            runOnUiThread(() -> {
                try {
                    java.io.File apk = new java.io.File(new java.io.File(getCacheDir(), "share"), "update.apk");
                    if (!apk.exists()) return;
                    Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", apk);
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setDataAndType(u, "application/vnd.android.package-archive");
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception e) {}
            });
        }
        @JavascriptInterface public void shareText(String text) {
      Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
      runOnUiThread(() -> startActivity(Intent.createChooser(i, "Share")));
    }
  }
}
