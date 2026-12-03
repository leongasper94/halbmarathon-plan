// sync.js – Abgleich mit Supabase über einen Geheimlink (#k=<uuid>).
// Die Tabelle ist per RLS gesperrt; nur die zwei Funktionen get_plan/save_plan sind erreichbar.
const Sync = (() => {
  const cfg = globalThis.SYNC_CONFIG || {};
  const KEY_LS = "hm-sync-key";

  // Schlüssel aus dem Link (#k=...) holen und merken. Der Link bleibt in der Adresszeile,
  // damit "Zum Home-Bildschirm" auf dem iPhone ihn mitnimmt.
  function getKey() {
    const m = location.hash.match(/k=([0-9a-f-]{36})/i);
    if (m) localStorage.setItem(KEY_LS, m[1].toLowerCase());
    return localStorage.getItem(KEY_LS);
  }

  function link(key) {
    return location.origin + location.pathname + "#k=" + key;
  }

  const enabled = () => Boolean(cfg.url && cfg.key);

  async function rpc(fn, body) {
    const r = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
    return r.json();
  }

  // null = Schlüssel unbekannt
  const pull = (key) => rpc("get_plan", { p_id: key });
  const push = (key, data) => rpc("save_plan", { p_id: key, p_data: data });

  // Zwei Stände zusammenführen: pro Einheit, pro Wochennotiz und für die Einstellungen
  // gewinnt jeweils der neuere Zeitstempel (t / wt / ct). So geht nichts verloren,
  // wenn beide Handys unterschiedliche Dinge ändern.
  function merge(a, b) {
    b = b || {};
    const out = { ...a, l: { ...(a.l || {}) }, wn: { ...(a.wn || {}) }, wt: { ...(a.wt || {}) } };
    if ((b.ct || 0) > (a.ct || 0)) { out.start = b.start; out.base = b.base; out.ct = b.ct; }
    for (const [id, e] of Object.entries(b.l || {})) {
      if (!out.l[id] || (e.t || 0) > (out.l[id].t || 0)) out.l[id] = e;
    }
    for (const [w, t] of Object.entries(b.wt || {})) {
      if (t > (out.wt[w] || 0)) {
        out.wt[w] = t;
        if (b.wn && b.wn[w]) out.wn[w] = b.wn[w]; else delete out.wn[w];
      }
    }
    out.upd = Math.max(a.upd || 0, b.upd || 0);
    return out;
  }

  // JSON mit sortierten Schlüsseln, damit Vergleiche nicht an der Reihenfolge scheitern
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (v && typeof v === "object")
      return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
    return JSON.stringify(v);
  }

  return { enabled, getKey, link, pull, push, merge, stable };
})();

if (typeof module !== "undefined") module.exports = Sync;
