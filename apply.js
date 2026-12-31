const fs = require("fs");

// 1. Link pro-style.css & pro-features.js in index.html
if (fs.existsSync("index.html")) {
  let html = fs.readFileSync("index.html", "utf8");
  if (!html.includes("pro-style.css")) {
    html = html.replace("</head>", '  <link rel="stylesheet" href="pro-style.css">\n</head>');
  }
  if (!html.includes("pro-features.js")) {
    html = html.replace("</body>", '  <script src="pro-features.js"></script>\n</body>');
  }
  fs.writeFileSync("index.html", html);
  console.log("✅ index.html linked");
}

// 2. Ensure GitHub Actions apk.yml copies pro-features.js & pro-style.css into APK assets
const ymlPath = ".github/workflows/apk.yml";
if (fs.existsSync(ymlPath)) {
  let y = fs.readFileSync(ymlPath, "utf8");
  if (y.includes("cp index.html app.js style.css icon.svg") && !y.includes("pro-features.js")) {
    y = y.replace(
      "cp index.html app.js style.css icon.svg",
      "cp index.html app.js style.css icon.svg pro-features.js pro-style.css"
    );
    fs.writeFileSync(ymlPath, y);
    console.log("✅ apk.yml updated to bundle pro assets");
  } else {
    console.log("ℹ️ apk.yml already includes pro assets");
  }
}

// 3. Ensure AndroidManifest.xml has REQUEST_INSTALL_PACKAGES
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

// 4. Patch MainActivity.java (Back button + In-App Updater)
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

// 5. Patch app.js (Direct players, Back hook, Settings Pro row, In-App Updater UI)
if (fs.existsSync("app.js")) {
  let js = fs.readFileSync("app.js", "utf8");

  // 5a. Clean up any old extra player buttons
  js = js.replace(/tools\.push\(btn\('Gallery Pro',[^)]+\),\s*btn\('Rotate'/g, "tools.push(btn('Rotate'");
  js = js.replace(/if\s*\(m\.type\s*===\s*'video'\)\s*tools\.push\(btn\('MX Player'[\s\S]*?\)\);\s*/g, "");

  // 5b. Back button handles Pro overlays first
  if (js.includes("window.goBack = () => {") && !js.includes("window.__closeProOverlay")) {
    js = js.replace(
      "window.goBack = () => {",
      "window.goBack = () => {\n  if (window.__closeProOverlay && window.__closeProOverlay()) return true;"
    );
  }

  // 5c. Direct Gallery Pro Photo Viewer
  const photoAnchor = "if (m.type === 'photo') {";
  if (js.includes(photoAnchor) && !js.includes("SindukPro.openPhotoViewer(currentURL, m.name")) {
    js = js.replace(
      photoAnchor,
      `${photoAnchor}\n          if (window.SindukPro && SindukPro.openPhotoViewer) { const _u = currentURL, _n = m.name; closeViewer(); SindukPro.openPhotoViewer(_u, _n, { onDownload: () => download(m), onShare: () => share([m]) }); return; }`
    );
    console.log("✅ Photos set to open directly in Gallery Pro Viewer");
  }

  // 5d. Direct MX Player-style Video Viewer
  const videoAnchor = "const p = el(m.type, { src: currentURL, controls: true, autoplay: true, playsInline: true });";
  if (js.includes(videoAnchor) && !js.includes("SindukPro.openVideoPlayer(currentURL, m.name")) {
    js = js.replace(
      videoAnchor,
      `if (m.type === 'video' && window.SindukPro && SindukPro.openVideoPlayer) { const _u = currentURL, _n = m.name; closeViewer(); SindukPro.openVideoPlayer(_u, _n, { onDownload: () => download(m), onShare: () => share([m]) }); return; }\n          ${videoAnchor}`
    );
    console.log("✅ Videos set to open directly in MX Player-style Viewer");
  }

  // 5e. Pro Features & Themes inside Settings
  const settingsAnchor = "row('dice', 'Password generator', passwordTool), secure,";
  if (js.includes(settingsAnchor) && !js.includes("Pro features & Themes")) {
    js = js.replace(
      settingsAnchor,
      `${settingsAnchor}\n    row('shield', 'Pro features & Themes', () => { closeSheet(); window.SindukPro && SindukPro.openProHub(); }),`
    );
    console.log("✅ Pro features & Themes added to Settings");
  }

  fs.writeFileSync("app.js", js);
}

console.log("🎉 Sinduk Pro v2 upgrade applied cleanly!");
