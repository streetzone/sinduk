const fs = require("fs");

// 1. Copy pro-style.css & pro-features.js (already in same folder when extracted)
if (fs.existsSync("index.html")) {
  let html = fs.readFileSync("index.html", "utf8");
  if (!html.includes("pro-style.css")) {
    html = html.replace("</head>", '  <link rel="stylesheet" href="pro-style.css">\n</head>');
  }
  if (!html.includes("pro-features.js")) {
    html = html.replace("</body>", '  <script src="pro-features.js"></script>\n</body>');
  }
  fs.writeFileSync("index.html", html);
  console.log("✅ index.html linked with pro-style.css & pro-features.js");
}

// 2. Fix AndroidManifest.xml (REQUEST_INSTALL_PACKAGES)
const manifestPath = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, "utf8");
  if (!manifest.includes("REQUEST_INSTALL_PACKAGES")) {
    manifest = manifest.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
    );
    fs.writeFileSync(manifestPath, manifest);
    console.log("✅ AndroidManifest.xml updated");
  }
}

// 3. Fix MainActivity.java (Back button + In-App APK Downloader & Installer)
const javaPath = "android/app/src/main/java/io/github/streetzone/sinduk/MainActivity.java";
if (fs.existsSync(javaPath)) {
  let java = fs.readFileSync(javaPath, "utf8");
  const oldBack = /web\.evaluateJavascript\("window\.goBack && goBack\(\)",\s*handled\s*->\s*\{\s*if\s*\(!"true"\.equals\(handled\)\)\s*moveTaskToBack\(true\);\s*\}\);/;
  if (oldBack.test(java)) {
    java = java.replace(
      oldBack,
      `web.evaluateJavascript("(function(){try{return window.goBack?window.goBack():false;}catch(e){return false;}})()", handled -> {
        if (!"true".equals(handled)) moveTaskToBack(true);
    });`
    );
    console.log("✅ MainActivity.java back button fixed");
  }
  if (!java.includes("void downloadUpdate(")) {
    const newMethods = `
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
`;
    java = java.replace(/(@JavascriptInterface\s+public\s+void\s+shareText\s*\()/, newMethods + "        $1");
    console.log("✅ MainActivity.java in-app updater added");
  }
  fs.writeFileSync(javaPath, java);
}

// 4. Patch app.js (goBack + In-App Updater UI)
if (fs.existsSync("app.js")) {
  let js = fs.readFileSync("app.js", "utf8");
  const oldJs = /window\.goBack\s*=\s*\(\)\s*=>\s*\{[\s\S]*?return true;\s*\};/;
  if (oldJs.test(js)) {
    js = js.replace(
      oldJs,
      `window.goBack = () => {
  if (typeof answer !== "undefined" && answer) answer(null);
  else if (!$("sheet").hidden) closeSheet();
  else if (!$("viewer").hidden) closeViewer();
  else if (typeof selecting !== "undefined" && selecting) { selecting = false; selected.clear(); render(); }
  else if ($("search") && $("search").value) { $("search").value = ""; render(); }
  else if (typeof tab !== "undefined" && tab !== null) openTab(null);
  else return false;
  return true;
};`
    );
    console.log("✅ app.js goBack fixed");
  }
  const oldUpdate = /async function checkUpdate\(\) \{[\s\S]*?\n\}/;
  if (oldUpdate.test(js) && !js.includes("downloadUpdate(")) {
    js = js.replace(
      oldUpdate,
      `async function checkUpdate() {
  try {
    const r = await (await fetch("https://api.github.com/repos/streetzone/sinduk/releases/latest", { cache: "no-store" })).json();
    const apk = r.assets[0].browser_download_url;
    if (r.tag_name === "v" + VERSION) return toast("You have the latest version");
    closeSheet();
    if (await dialog("Update available", { text: r.tag_name, ok: "Download" })) {
      if (native && window.Native && window.Native.downloadUpdate) {
        const bar = el("div", { style: "width:100%;height:10px;background:#333;border-radius:5px;overflow:hidden;margin:12px 0;" });
        const fill = el("div", { style: "width:0%;height:100%;background:#4caf50;transition:width .2s;" });
        bar.append(fill);
        const txt = el("small", { textContent: "Downloading... 0%" });
        const instBtn = btn("Install Update", () => window.Native.installUpdate(), "primary");
        instBtn.style.display = "none";
        instBtn.style.marginTop = "10px";
        sheet("Updating " + r.tag_name, bar, txt, instBtn);
        window.onUpdateProgress = (pct, done) => {
          if (pct < 0) { txt.textContent = "Download failed. Please try again."; return; }
          fill.style.width = pct + "%";
          txt.textContent = done ? "Download complete! Ready to install." : "Downloading... " + pct + "%";
          if (done) instBtn.style.display = "block";
        };
        window.Native.downloadUpdate(apk);
      } else {
        native.open(apk);
      }
    }
  } catch { toast("Could not check for updates"); }
}`
    );
    console.log("✅ app.js in-app updater UI added");
  }
  fs.writeFileSync("app.js", js);
}

console.log("🎉 All Sinduk Pro upgrades applied!");
