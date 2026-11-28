/* Reine Inventar-Logik (ohne DOM): Bestand, Aktionen, Undo. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.InvCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const ACTIONS = {
    "ovp+":      { label: "+1 OVP",                 d: { ovp: +1 } },
    "gebrauch+": { label: "+1 In Gebrauch",         d: { gebrauch: +1 } },
    "ovp-":      { label: "−1 OVP",                 d: { ovp: -1 } },
    "gebrauch-": { label: "−1 In Gebrauch",         d: { gebrauch: -1 } },
    "umbuchen":  { label: "OVP → In Gebrauch",      d: { ovp: -1, gebrauch: +1 } },
    "zurueck":   { label: "In Gebrauch → OVP",      d: { gebrauch: -1, ovp: +1 } },
  };
  /** Wendet Aktion an. Gibt {ok, items, undo, msg}. Bestand wird nie negativ. */
  function apply(items, nr, action, serial, lager) {
    nr = normNr(nr); const a = ACTIONS[action];
    if (!nr || !a) return { ok: false, items, msg: "Ungültige Eingabe" };
    const next = items.map(x => ({ ...x }));
    let it = next.find(x => x.nr === nr);
    const before = it ? { ...it } : null;
    if (!it) { it = { nr, gebrauch: 0, ovp: 0, geaendert: null, lager: "" }; next.push(it); }
    const g = (it.gebrauch || 0) + (a.d.gebrauch || 0), o = (it.ovp || 0) + (a.d.ovp || 0);
    if (g < 0 || o < 0) return { ok: false, items, msg: "Bestand wäre negativ (" + a.label + ")" };
    it.gebrauch = g; it.ovp = o; it.geaendert = serial;
    if (lager) it.lager = lager;
    return { ok: true, items: next, undo: { nr, before }, msg: a.label };
  }
  function undo(items, u) {
    const rest = items.filter(x => x.nr !== u.nr);
    return u.before ? rest.concat([u.before]) : rest;
  }
  /** Code 39 liefert i.d.R. "101475"; manche Scanner/Etiketten liefern "*101475*" */
  function normNr(s) { return String(s ?? "").trim().replace(/^\*+|\*+$/g, "").trim(); }
  /** Spielt gespeicherte Aktionen [{nr, action, t}] auf einen Bestand ab (Aktionen, die negativ würden, werden übersprungen). */
  function replay(items, ops) {
    let cur = items.map(x => ({ ...x })), skipped = [];
    for (const o of ops) { const r = apply(cur, o.nr, o.action, o.t); if (r.ok) cur = r.items; else skipped.push({ ...o, msg: r.msg }); }
    return { items: cur, skipped };
  }
  const menge = it => (it.gebrauch || 0) + (it.ovp || 0);
  return { ACTIONS, apply, undo, replay, normNr, menge };
});
