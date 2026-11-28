/* Liest/schreibt das Blatt "Inventar" in "PC catalog.xlsx" per ZIP-/XML-Eingriff (JSZip), ohne den Rest
   der Datei (Katalog, Fotos, Tabellen) anzufassen. Nur die Eingabespalten Artikelnummer, In Gebrauch, OVP,
   zuletzt geändert werden geschrieben; Formelspalten werden aus der Vorlagenzeile (Zeile 4) kopiert und
   von Excel beim Öffnen neu berechnet (fullCalcOnLoad). Läuft im Browser und in Node (DOMParser übergeben). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.XlsxInventar = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const SHEET = "Inventar", LAGER_SHEET = "Lager", FIRST = 4, COLS = "ABCDEFGHIJK";
  const COL = { nr: "A", gebrauch: "F", ovp: "G", geaendert: "J", lager: "K" };
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  function parse(DP, s) { return new DP().parseFromString(s, "application/xml"); }
  function ser(XS, doc) {
    let s = new XS().serializeToString(doc);
    if (!/^<\?xml/.test(s)) s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s;
    return s;
  }
  const kids = (el, name) => Array.from(el.childNodes).filter(n => n.nodeType === 1 && (n.localName || n.nodeName) === name);
  const colOf = ref => ref.replace(/\d+/g, "");
  const rowOf = ref => parseInt(ref.replace(/\D+/g, ""), 10);
  function normTarget(base, t) { // -> Pfad im ZIP
    if (t.startsWith("/")) return t.slice(1);
    const parts = (base + t).split("/"); const out = [];
    for (const p of parts) { if (p === "..") out.pop(); else if (p !== ".") out.push(p); }
    return out.join("/");
  }

  async function locateSheet(zip, DP, name) {
    const wbXml = await zip.file("xl/workbook.xml").async("string");
    const wb = parse(DP, wbXml);
    const sheets = Array.from(wb.getElementsByTagName("sheet"));
    const sh = sheets.find(s => s.getAttribute("name") === name);
    if (!sh) return null;
    const rid = sh.getAttributeNS(REL, "id") || sh.getAttribute("r:id");
    const rels = parse(DP, await zip.file("xl/_rels/workbook.xml.rels").async("string"));
    const rel = Array.from(rels.getElementsByTagName("Relationship")).find(r => r.getAttribute("Id") === rid);
    const sheetPath = normTarget("xl/", rel.getAttribute("Target"));
    const relPath = sheetPath.replace(/([^/]+)$/, "_rels/$1.rels");
    let tablePath = null;
    if (zip.file(relPath)) {
      const sr = parse(DP, await zip.file(relPath).async("string"));
      const tr = Array.from(sr.getElementsByTagName("Relationship")).find(r => /\/table$/.test(r.getAttribute("Type")));
      if (tr) tablePath = normTarget(sheetPath.replace(/[^/]+$/, ""), tr.getAttribute("Target"));
    }
    return { sheetPath, tablePath, wbDoc: wb };
  }
  async function locate(zip, DP) {
    const found = await locateSheet(zip, DP, SHEET);
    if (!found) throw new Error("Blatt 'Inventar' nicht gefunden");
    return found;
  }

  async function sharedStrings(zip, DP) {
    const f = zip.file("xl/sharedStrings.xml"); if (!f) return [];
    const d = parse(DP, await f.async("string"));
    return Array.from(d.getElementsByTagName("si")).map(si => Array.from(si.getElementsByTagName("t")).map(t => t.textContent).join(""));
  }
  function cellValue(c, ss) {
    const t = c.getAttribute("t");
    const v = kids(c, "v")[0];
    if (t === "inlineStr") { const is = kids(c, "is")[0]; return is ? Array.from(is.getElementsByTagName("t")).map(x => x.textContent).join("") : ""; }
    if (!v || v.textContent === "") return null;
    if (t === "s") return ss[parseInt(v.textContent, 10)];
    if (t === "str" || t === "e") return v.textContent;
    if (t === "b") return v.textContent === "1";
    return parseFloat(v.textContent);
  }

  /** -> [{nr, gebrauch, ovp, geaendert(Excel-Seriennummer)}] */
  async function read(JSZip, bytes, DP) {
    const zip = await JSZip.loadAsync(bytes);
    const { sheetPath } = await locate(zip, DP);
    const ss = await sharedStrings(zip, DP);
    const doc = parse(DP, await zip.file(sheetPath).async("string"));
    const out = [];
    for (const row of Array.from(doc.getElementsByTagName("row"))) {
      const r = parseInt(row.getAttribute("r"), 10); if (r < FIRST) continue;
      const g = {}; for (const c of kids(row, "c")) g[colOf(c.getAttribute("r"))] = cellValue(c, ss);
      const nr = g[COL.nr] == null ? "" : String(g[COL.nr]).trim();
      const lager = g[COL.lager] == null ? "" : String(g[COL.lager]).trim();
      if (!nr && g[COL.gebrauch] == null && g[COL.ovp] == null && !lager) continue;
      out.push({ nr, gebrauch: g[COL.gebrauch] ?? 0, ovp: g[COL.ovp] ?? 0, geaendert: g[COL.geaendert] ?? null, lager });
    }
    return out;
  }

  function setNumber(c, v) {
    for (const k of kids(c, "v").concat(kids(c, "is"), kids(c, "f"))) c.removeChild(k);
    c.removeAttribute("t");
    if (v === null || v === undefined || v === "") return;
    const el = c.ownerDocument.createElementNS(c.namespaceURI, "v"); el.textContent = String(v); c.appendChild(el);
  }
  function setText(c, s) {
    for (const k of kids(c, "v").concat(kids(c, "is"), kids(c, "f"))) c.removeChild(k);
    if (!s) { c.removeAttribute("t"); return; }
    c.setAttribute("t", "inlineStr");
    const is = c.ownerDocument.createElementNS(c.namespaceURI, "is"), t = c.ownerDocument.createElementNS(c.namespaceURI, "t");
    t.textContent = s; is.appendChild(t); c.appendChild(is);
  }

  /** items: [{nr, gebrauch, ovp, geaendert}] -> neue xlsx-Bytes (Uint8Array) */
  async function write(JSZip, bytes, items, DP, XS, type = "uint8array") {
    const zip = await JSZip.loadAsync(bytes);
    const { sheetPath, tablePath } = await locate(zip, DP);
    const doc = parse(DP, await zip.file(sheetPath).async("string"));
    const sd = doc.getElementsByTagName("sheetData")[0];
    const rows = kids(sd, "row");
    const tmpl = rows.find(r => parseInt(r.getAttribute("r"), 10) === FIRST);
    if (!tmpl) throw new Error("Vorlagenzeile 4 fehlt");
    const tmplClone = tmpl.cloneNode(true);
    for (const r of rows) if (parseInt(r.getAttribute("r"), 10) >= FIRST) sd.removeChild(r);
    const list = items.length ? items : [{ nr: "", gebrauch: null, ovp: null, geaendert: null, lager: "" }];
    list.forEach((it, i) => {
      const r = FIRST + i, row = tmplClone.cloneNode(true);
      row.setAttribute("r", String(r));
      const have = {}; for (const c of kids(row, "c")) { const col = colOf(c.getAttribute("r")); c.setAttribute("r", col + r); have[col] = c; }
      for (const col of COLS) if (!have[col]) { // fehlende Zelle ergänzen (an richtiger Stelle)
        const c = doc.createElementNS(row.namespaceURI, "c"); c.setAttribute("r", col + r);
        const after = kids(row, "c").find(x => COLS.indexOf(colOf(x.getAttribute("r"))) > COLS.indexOf(col));
        row.insertBefore(c, after || null); have[col] = c;
      }
      for (const c of kids(row, "c")) { // Formelzellen: Cache entfernen
        if (kids(c, "f").length) for (const v of kids(c, "v")) c.removeChild(v);
      }
      setText(have[COL.nr], it.nr);
      setNumber(have[COL.gebrauch], it.gebrauch);
      setNumber(have[COL.ovp], it.ovp);
      setNumber(have[COL.geaendert], it.geaendert);
      if (have[COL.lager]) setText(have[COL.lager], it.lager || "");
      sd.appendChild(row);
    });
    const last = FIRST + list.length - 1;
    const dim = doc.getElementsByTagName("dimension")[0];
    if (dim) dim.setAttribute("ref", dim.getAttribute("ref").replace(/:([A-Z]+)\d+$/, ":$1" + last));
    // Summenzeile (Zeile 2): Cache entfernen
    for (const row of kids(sd, "row")) if (parseInt(row.getAttribute("r"), 10) < FIRST)
      for (const c of kids(row, "c")) if (kids(c, "f").length) for (const v of kids(c, "v")) c.removeChild(v);
    zip.file(sheetPath, ser(XS, doc));
    if (tablePath) {
      const td = parse(DP, await zip.file(tablePath).async("string"));
      const t = td.documentElement;
      const fix = ref => ref.replace(/(\d+)$/, String(last));
      t.setAttribute("ref", fix(t.getAttribute("ref")));
      const af = t.getElementsByTagName("autoFilter")[0]; if (af) af.setAttribute("ref", fix(af.getAttribute("ref")));
      zip.file(tablePath, ser(XS, td));
    }
    const wbPath = "xl/workbook.xml";
    const wb = parse(DP, await zip.file(wbPath).async("string"));
    let cp = wb.getElementsByTagName("calcPr")[0];
    if (!cp) { cp = wb.createElementNS(wb.documentElement.namespaceURI, "calcPr"); wb.documentElement.appendChild(cp); }
    cp.setAttribute("fullCalcOnLoad", "1");
    zip.file(wbPath, ser(XS, wb));
    return zip.generateAsync({ type, compression: "DEFLATE", compressionOptions: { level: 6 } });
  }

  /** Liest Codes aus dem Blatt "Lager" der geladenen Datei. Keine fest einprogrammierten Orte. */
  async function readLagerCodes(JSZip, bytes, DP) {
    const zip = await JSZip.loadAsync(bytes);
    const found = await locateSheet(zip, DP, LAGER_SHEET);
    if (!found) return [];
    const ss = await sharedStrings(zip, DP);
    const doc = parse(DP, await zip.file(found.sheetPath).async("string"));
    let codeCol = null, descCol = null, headerR = null;
    for (const row of Array.from(doc.getElementsByTagName("row"))) {
      const r = parseInt(row.getAttribute("r"), 10);
      for (const c of kids(row, "c")) {
        const v = cellValue(c, ss);
        if (v == null) continue;
        const t = String(v).trim();
        if (t === "Code") { codeCol = colOf(c.getAttribute("r")); headerR = r; }
        if (t === "Beschreibung") descCol = colOf(c.getAttribute("r"));
      }
      if (headerR) break;
    }
    if (!codeCol) return [];
    const out = [];
    for (const row of Array.from(doc.getElementsByTagName("row"))) {
      const r = parseInt(row.getAttribute("r"), 10);
      if (r <= headerR) continue;
      const g = {}; for (const c of kids(row, "c")) g[colOf(c.getAttribute("r"))] = cellValue(c, ss);
      const code = g[codeCol] == null ? "" : String(g[codeCol]).trim();
      if (!code) continue;
      out.push({ code, beschreibung: descCol && g[descCol] != null ? String(g[descCol]).trim() : "" });
    }
    return out;
  }

  const toSerial = d => 25569 + (d.getTime() - d.getTimezoneOffset() * 60000) / 86400000;
  return { read, write, readLagerCodes, toSerial, SHEET, FIRST };
});
