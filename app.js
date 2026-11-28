(function () {
  const $ = id => document.getElementById(id);
  const C = InvCore, X = XlsxInventar;
  const store = JSON.parse(localStorage.getItem("pcinv") || "null") || { base: [], ops: [], mode: "ovp+" };
  let catalog = {}, fileBytes = null, view = [], lastScan = { nr: "", t: 0 }, lagerCodes = [];
  const persist = () => localStorage.setItem("pcinv", JSON.stringify(store));
  const fmt = n => (n || 0).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
  const info = nr => { const c = catalog[nr]; return c ? { name: c[0], price: c[1] || 0, typ: c[2], img: c[3] } : { name: "nicht im Katalog", price: 0, typ: "", img: "" }; };

  function toast(msg, err) { const t = $("toast"); t.textContent = msg; t.className = err ? "err" : ""; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2500); }
  function beep(ok = true) {
    try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(); o.frequency.value = ok ? 880 : 220; o.connect(a.destination); o.start(); o.stop(a.currentTime + .12); } catch (e) {}
    if (navigator.vibrate) navigator.vibrate(ok ? 40 : [60, 40, 60]);
  }

  function recompute() { view = C.replay(store.base, store.ops).items; }
  function render() {
    recompute(); persist();
    $("status").textContent = (store.ops.length ? store.ops.length + " ungespeicherte Änderung(en)" : "alles gespeichert") + (GraphFile.signedIn() ? " · OneDrive ✓" : "");
    $("modes").innerHTML = "";
    for (const [k, a] of Object.entries(C.ACTIONS)) {
      const b = document.createElement("button"); b.textContent = a.label; b.className = k === store.mode ? "on" : "";
      b.onclick = () => { store.mode = k; render(); }; $("modes").appendChild(b);
    }
    const q = $("q").value.trim().toLowerCase();
    const rows = view.filter(it => !q || it.nr.toLowerCase().includes(q) || info(it.nr).name.toLowerCase().includes(q))
                     .sort((a, b) => info(a.nr).name.localeCompare(info(b.nr).name, "de"));
    let qty = 0, val = 0; for (const it of view) { qty += C.menge(it); val += C.menge(it) * info(it.nr).price; }
    $("sum").textContent = `Gesamtmenge ${qty} · Gesamtwert ${fmt(val)} · ${view.length} Artikel`;
    const list = $("list"); list.innerHTML = "";
    for (const it of rows) {
      const i = info(it.nr), d = document.createElement("div"); d.className = "row";
      d.innerHTML = `<img src="${i.img || ""}" alt=""><div class="t"><b>${esc(i.name)}</b>${esc(it.nr)}${it.lager ? " · " + esc(it.lager) : ""} · ${fmt(i.price)} · Menge ${C.menge(it)}</div>` +
        stepper("In Gebrauch", it.gebrauch, "gebrauch") + stepper("OVP", it.ovp, "ovp");
      d.querySelectorAll("button").forEach(b => b.onclick = () => act(it.nr, b.dataset.a));
      list.appendChild(d);
    }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const stepper = (lbl, v, f) => `<div class="step">${lbl}<div><button data-a="${f}-">−</button>${v || 0}<button data-a="${f}+">+</button></div></div>`;

  function act(nrRaw, action, fromScan) {
    const nr = C.normNr(nrRaw);
    if (!/^[A-Za-z0-9]{2,12}$/.test(nr)) { toast("Ungültige Artikelnummer: " + nrRaw, true); beep(false); return false; }
    const lager = ($("lager") && $("lager").value) || "";
    const r = C.apply(view, nr, action, X.toSerial(new Date()), lager);
    if (!r.ok) { toast(`${nr}: ${r.msg}`, true); beep(false); return false; }
    store.ops.push({ nr, action, t: X.toSerial(new Date()), lager });
    render(); showResult(nr, C.ACTIONS[action].label); beep(true);
    if (!catalog[nr]) toast(`${nr} ist nicht im Katalog (ausgelaufen?) – wurde trotzdem gebucht`);
    return true;
  }
  function showResult(nr, label) {
    const i = info(nr), it = view.find(x => x.nr === nr) || { gebrauch: 0, ovp: 0 };
    $("result").hidden = false; $("rimg").src = i.img || "";
    $("rname").textContent = i.name; $("rsub").textContent = `${nr} · ${fmt(i.price)} · ${label}`;
    $("rcnt").textContent = `In Gebrauch ${it.gebrauch || 0} · OVP ${it.ovp || 0} · Menge ${C.menge(it)}` + (it.lager ? ` · Lager ${it.lager}` : "");
  }
  $("btnUndo").onclick = () => { const o = store.ops.pop(); if (o) { render(); toast("Rückgängig: " + o.nr + " " + C.ACTIONS[o.action].label); $("result").hidden = true; } };
  $("btnNr").onclick = () => { if (act($("nr").value, store.mode)) $("nr").value = ""; };
  $("nr").addEventListener("keydown", e => { if (e.key === "Enter") $("btnNr").click(); });
  $("q").oninput = render;

  function fillLager() {
    const sel = $("lager"), bar = $("lagerbar");
    if (!sel || !bar) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">– keins –</option>';
    for (const x of lagerCodes) {
      const o = document.createElement("option");
      o.value = x.code;
      o.textContent = x.beschreibung ? (x.code + " – " + x.beschreibung) : x.code;
      sel.appendChild(o);
    }
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    bar.hidden = lagerCodes.length === 0;
  }

  // ---------- Dateien ----------
  $("btnLoad").onclick = () => $("file").click();
  $("file").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { fileBytes = new Uint8Array(await f.arrayBuffer()); store.base = await X.read(JSZip, fileBytes, DOMParser); lagerCodes = await X.readLagerCodes(JSZip, fileBytes, DOMParser); fillLager(); render(); toast(`Geladen: ${store.base.length} Artikel im Inventar`); }
    catch (err) { toast("Datei nicht lesbar: " + err.message, true); }
    e.target.value = "";
  };
  $("btnGraph").onclick = async () => {
    try {
      if (!GraphFile.signedIn()) return GraphFile.signIn();
      const cur = await GraphFile.download(); store.base = await X.read(JSZip, cur.bytes, DOMParser); lagerCodes = await X.readLagerCodes(JSZip, cur.bytes, DOMParser); fillLager(); render(); toast(`OneDrive geladen: ${store.base.length} Artikel`);
    } catch (err) { toast(err.message, true); }
  };
  async function transform(bytes) {
    const items = await X.read(JSZip, bytes, DOMParser), r = C.replay(items, store.ops);
    store.skipped = r.skipped; store._next = r.items;
    return X.write(JSZip, bytes, r.items, DOMParser, XMLSerializer);
  }
  $("btnSave").onclick = async () => {
    if (!store.ops.length) return toast("Nichts zu speichern");
    try {
      if (GraphFile.signedIn()) {
        await GraphFile.saveWith(transform);
      } else {
        if (!fileBytes) return toast("Erst „xlsx laden“ (Datei aus OneDrive wählen)", true);
        const out = await transform(fileBytes);
        const file = new File([out], "PC catalog.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "PC catalog.xlsx" });
        else { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = "PC catalog.xlsx"; a.click(); }
        fileBytes = out;
      }
      store.base = store._next; store.ops = []; render();
      toast(GraphFile.signedIn() ? "In OneDrive gespeichert ✓" : "Datei erzeugt – in OneDrive ersetzen (bestehende Datei überschreiben)");
    } catch (err) {
      if (err.name === "AbortError") return toast("Abgebrochen – Änderungen bleiben gespeichert");
      toast(err.locked ? "Datei ist gerade in Excel geöffnet/gesperrt – später erneut speichern" : "Speichern fehlgeschlagen: " + err.message, true);
    }
  };

  // ---------- Kamera / Scan ----------
  let stream = null, timer = null, detector = null, zxReady = false;
  async function startCam() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
    } catch (e) { return toast("Kamera nicht verfügbar (HTTPS/Berechtigung?): " + e.message, true); }
    const v = $("video"); v.srcObject = stream; await v.play();
    $("cam").classList.add("live"); $("btnCam").textContent = "⏹ Scannen beenden";
    if ("BarcodeDetector" in window) { try { detector = new BarcodeDetector({ formats: ["code_39"] }); } catch (e) { detector = null; } }
    if (!detector && !zxReady) {
      ZXingWASM.setZXingModuleOverrides({ locateFile: (p, pre) => p.endsWith(".wasm") ? "vendor/zxing_reader.wasm" : pre + p }); zxReady = true;
    }
    loop();
  }
  function stopCam() { clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $("cam").classList.remove("live"); $("btnCam").textContent = "📷 Scannen starten"; }
  $("btnCam").onclick = () => stream ? stopCam() : startCam();
  async function decodeFrame() {
    const v = $("video"); if (!v.videoWidth) return null;
    if (detector) { const r = await detector.detect(v); return r[0] ? r[0].rawValue : null; }
    const w = Math.min(1280, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
    const cv = decodeFrame.cv || (decodeFrame.cv = document.createElement("canvas")); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(v, 0, 0, w, h);
    const r = await ZXingWASM.readBarcodes(cx.getImageData(0, 0, w, h), { formats: ["Code39"], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 1 });
    return r[0] && r[0].isValid !== false ? r[0].text : null;
  }
  async function loop() {
    if (!stream) return;
    try {
      const raw = await decodeFrame();
      if (raw) {
        const nr = C.normNr(raw), now = Date.now();
        if (/^[A-Za-z0-9]{2,12}$/.test(nr) && !(nr === lastScan.nr && now - lastScan.t < 2500)) { lastScan = { nr, t: now }; act(nr, store.mode, true); }
        else if (nr === lastScan.nr) lastScan.t = now;   // gleicher Code bleibt im Bild -> nicht erneut buchen
      }
    } catch (e) { console.warn(e); }
    timer = setTimeout(loop, 120);
  }
  window.__pcinv = { act, store, get view() { return view; }, decodeFrame };   // für Tests

  // ---------- Start ----------
  (async function () {
    try { catalog = await (await fetch("catalog.json")).json(); } catch (e) { toast("Katalog nicht geladen", true); }
    if (await GraphFile.init()) $("btnGraph").hidden = false;
    render();
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  })();
})();
