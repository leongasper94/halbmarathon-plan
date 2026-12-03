// app.js – Zustand (localStorage) laden/speichern und die Seite zeichnen.
// Alle Nutzertexte werden per textContent/value gesetzt, nie als HTML (Schutz vor XSS).
(() => {
  const KEY = "hm-plan-v1";
  const $ = (sel) => document.querySelector(sel);

  // ---------- Zustand ----------
  // t / wt / ct sind Zeitstempel für den Sync (wer zuletzt geändert hat, gewinnt – pro Eintrag)
  const defaults = () => ({ start: Plan.DEFAULT_START, base: Plan.DEFAULT_BASE, ct: 0, l: {}, wn: {}, wt: {}, upd: 0 });

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === "object") return { ...defaults(), ...s, l: s.l || {}, wn: s.wn || {}, wt: s.wt || {} };
    } catch (e) { /* kaputte Daten -> Standard */ }
    return defaults();
  }

  let state = load();

  const persist = () => localStorage.setItem(KEY, JSON.stringify(state));

  function save() {
    state.upd = Date.now();
    persist();
    scheduleSync();
  }

  const log = (id) => state.l[id] || {};

  // Ändert die Einträge einer Einheit; leere Werte fliegen raus.
  // Der Zeitstempel t bleibt immer stehen, damit auch "wieder offen" synchronisiert wird.
  function patchLog(id, patch) {
    const cur = { ...log(id), ...patch, t: Date.now() };
    for (const k of Object.keys(cur)) {
      if (cur[k] === "" || cur[k] == null || cur[k] === false) delete cur[k];
    }
    state.l[id] = cur;
    save();
  }

  // ---------- Sync ----------
  const syncKey = Sync.enabled() ? Sync.getKey() : null;
  let syncTimer = null, syncing = false, syncAgain = false, renderPending = false;
  let syncMsg = !Sync.enabled() ? "Sync nicht eingerichtet" : syncKey ? "Verbinde …" : "Nur auf diesem Gerät gespeichert";
  let syncErr = false;

  function setStatus(msg, err = false) {
    syncMsg = msg; syncErr = err;
    for (const n of document.querySelectorAll(".sync-status")) {
      n.textContent = msg;
      n.classList.toggle("err", err);
    }
  }

  function scheduleSync(delay = 1200) {
    if (!syncKey) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, delay);
  }

  async function syncNow() {
    if (!syncKey) return;
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    try {
      const remote = await Sync.pull(syncKey);
      if (remote === null) { setStatus("Sync-Link ungültig", true); return; }
      const merged = Sync.merge(state, remote);
      const localChanged = Sync.stable(merged) !== Sync.stable(state);
      if (Sync.stable(merged) !== Sync.stable(remote)) await Sync.push(syncKey, merged);
      state = merged;
      persist();
      if (localChanged) softRender();
      const now = new Date();
      setStatus(`Synchronisiert ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    } catch (e) {
      setStatus(navigator.onLine ? "Sync fehlgeschlagen, neuer Versuch folgt" : "Offline – wird später synchronisiert", true);
    } finally {
      syncing = false;
      if (syncAgain) { syncAgain = false; scheduleSync(300); }
    }
  }

  // Neu zeichnen, aber nicht während jemand tippt (sonst springt der Cursor)
  function softRender() {
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) { renderPending = true; return; }
    render();
  }
  document.addEventListener("focusout", () => {
    if (renderPending) setTimeout(() => {
      const a = document.activeElement;
      if (!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"))) { renderPending = false; render(); }
    }, 0);
  });

  // Klick-Aktionen: speichern und alles neu zeichnen
  function update(id, patch) { patchLog(id, patch); render(); }

  // ---------- Hilfen ----------
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k in n && !k.includes("-")) n[k] = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return n;
  }

  function svg(tag, attrs = {}) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  }

  function todayIso() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  const fmtKm = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
  const num = (v) => { const n = parseFloat(String(v).replace(",", ".")); return n > 0 ? n : null; };

  // Welche Wochen/Eintrage-Felder offen sind (nur im Speicher, nicht gespeichert)
  const openWeeks = new Set();
  const openEntries = new Set();
  let firstRender = true;

  // ---------- Berechnete Werte ----------
  function compute() {
    const plan = Plan.buildPlan(state.start, state.base);
    const cw = Plan.currentWeek(state.start, todayIso());
    let reqTotal = 0, reqDone = 0, kmPlan = 0, kmRun = 0;
    const weeks = plan.map((w) => {
      let run = 0, wReq = 0, wDone = 0;
      for (const s of w.sessions) {
        const L = log(s.id);
        if (!s.optional) { wReq++; if (L.done) wDone++; }
        if (s.kind === "run" && L.done) run += L.km > 0 ? L.km : s.km;
      }
      reqTotal += wReq; reqDone += wDone; kmPlan += w.plannedKm; kmRun += run;
      return { ...w, runKm: run, req: wReq, reqDone: wDone };
    });
    let next = null;
    if (cw <= 16) {
      for (const w of weeks.slice(Math.max(1, cw) - 1)) {
        const s = w.sessions.find((s) => !s.optional && !log(s.id).done && !log(s.id).skip);
        if (s) { next = { week: w, s }; break; }
      }
    }
    return { weeks, cw, reqTotal, reqDone, kmPlan, kmRun, next };
  }

  // ---------- Übersicht ----------
  function ring(pct) {
    const r = 42, c = 2 * Math.PI * r;
    const s = svg("svg", { viewBox: "0 0 100 100", class: "ring", "aria-hidden": "true" });
    s.append(svg("circle", { cx: 50, cy: 50, r, class: "ring-bg" }));
    s.append(svg("circle", { cx: 50, cy: 50, r, class: "ring-fg",
      "stroke-dasharray": `${(c * pct) / 100} ${c}`, transform: "rotate(-90 50 50)" }));
    return el("div", { class: "ring-wrap", role: "img", "aria-label": `${pct} Prozent der Pflichteinheiten erledigt` },
      s, el("div", { class: "ring-label" }, el("strong", { text: pct + " %" }), el("span", { text: "erledigt" })));
  }

  function tile(label, value, sub) {
    return el("div", { class: "tile" },
      el("span", { class: "tile-label", text: label }),
      el("strong", { class: "tile-value", text: value }),
      el("span", { class: "tile-sub", text: sub }));
  }

  function renderOverview(d) {
    const pct = d.reqTotal ? Math.round((d.reqDone / d.reqTotal) * 100) : 0;
    const weekVal = d.cw === 0 ? "0" : String(Math.min(d.cw, 16));
    const weekSub = d.cw === 0 ? `von 16 · Start ${Plan.fmtDate(state.start)}` : d.cw > 16 ? "geschafft" : "von 16";

    const head = el("div", { class: "card overview" },
      ring(pct),
      el("div", { class: "tiles" },
        tile("Woche", weekVal, weekSub),
        tile("Kilometer", fmtKm(d.kmRun), `von ${fmtKm(d.kmPlan)} geplant`),
        tile("Einheiten", String(d.reqDone), `von ${d.reqTotal}`)));

    let next;
    if (d.next) {
      const { week, s } = d.next;
      next = el("div", { class: "card next" },
        el("p", { class: "eyebrow", text: `Als Nächstes · Woche ${week.week}` }),
        el("h2", { text: s.title }),
        el("p", { class: "muted small", text: s.day === "Sonntag" ? `Sonntag, ${Plan.fmtDate(week.sun)}` : `Diese Woche (${Plan.fmtDate(week.mon)}–${Plan.fmtDate(week.sun)}), Tag frei wählbar` }),
        el("p", { text: s.text }),
        el("div", { class: "row" },
          el("button", { class: "btn", type: "button", onclick: () => update(s.id, { done: true, skip: false }) }, "Erledigt"),
          el("button", { class: "btn ghost", type: "button", onclick: () => goToWeek(week.week, s.id) }, "Eintragen")));
    } else {
      next = el("div", { class: "card next" },
        el("p", { class: "eyebrow", text: "Als Nächstes" }),
        el("h2", { text: d.cw > 16 ? "Plan abgeschlossen" : "Alles erledigt" }),
        el("p", { class: "muted", text: "Keine offenen Pflichteinheiten mehr." }));
    }
    $("#overview").replaceChildren(head, next);
  }

  function goToWeek(w, sessionId) {
    openWeeks.add(w);
    if (sessionId) openEntries.add(sessionId);
    render();
    const target = document.getElementById(sessionId ? "s-" + sessionId : "week-" + w);
    if (target) target.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  // ---------- Chart ----------
  function renderChart(d) {
    const max = Math.max(...d.weeks.map((w) => Math.max(w.plannedKm, w.runKm)));
    const cols = d.weeks.map((w) => {
      const hp = (w.plannedKm / max) * 100, hr = (Math.min(w.runKm, max) / max) * 100;
      const ran = w.runKm > 0;
      return el("div", { class: "col" + (w.week === d.cw ? " current" : ""), title: `Woche ${w.week}: ${fmtKm(w.runKm)} von ${fmtKm(w.plannedKm)} km` },
        el("div", { class: "track" },
          el("div", { class: "bar-plan", style: `height:${hp}%` }),
          el("div", { class: "bar-run", style: `height:${hr}%` }),
          el("span", { class: "val" + (ran ? " ran" : ""), style: `bottom:calc(${Math.max(hp, hr)}% + 2px)`, text: fmtKm(ran ? w.runKm : w.plannedKm) })),
        el("span", { class: "wk", text: w.week }));
    });
    $("#chart").replaceChildren(el("div", { class: "card" },
      el("h2", { text: "Kilometer pro Woche" }),
      el("div", { class: "chart", role: "img", "aria-label": "Balkendiagramm geplante und gelaufene Kilometer je Woche" }, cols),
      el("div", { class: "legend" },
        el("span", {}, el("i", { class: "sw plan" }), "geplant"),
        el("span", {}, el("i", { class: "sw run" }), "gelaufen"),
        el("span", { class: "muted", text: "Zahl: gelaufen, sonst geplant" }))));
  }

  // ---------- Wochen ----------
  function field(label, input) {
    return el("label", { class: "field" }, el("span", { text: label }), input);
  }

  function sessionEl(s) {
    const L = log(s.id);
    const isRun = s.kind === "run";
    const pace = isRun && L.done ? Plan.avgPace(L.km || s.km, L.min) : null;
    const status = L.done ? "erledigt" : L.skip ? "übersprungen" : "";

    const meta = [s.day, isRun ? `${fmtKm(s.km)} km geplant` : null, status].filter(Boolean).join(" · ");

    // Eingaben speichern beim Tippen, ohne die Seite neu zu zeichnen (sonst ginge der Fokus verloren)
    const onField = (key, parse) => (e) => { patchLog(s.id, { [key]: parse(e.target.value) }); };
    const onFieldDone = () => { const d = compute(); renderOverview(d); renderChart(d); refreshPace(s); };

    const feel = el("div", { class: "feel", role: "group", "aria-label": "Gefühl, 1 schwer bis 5 leicht" },
      [1, 2, 3, 4, 5].map((n) => el("button", {
        type: "button", class: "feel-btn", "aria-pressed": String(L.feel === n), "data-key": `${s.id}-feel${n}`,
        onclick: () => update(s.id, { feel: L.feel === n ? null : n }),
      }, String(n))));

    const entry = el("details", { class: "entry", open: openEntries.has(s.id),
      ontoggle: (e) => { e.target.open ? openEntries.add(s.id) : openEntries.delete(s.id); } },
      el("summary", { text: "Eintragen" }),
      el("div", { class: "entry-grid" },
        isRun ? field("Kilometer", el("input", { type: "number", inputMode: "decimal", min: 0, step: 0.1, placeholder: fmtKm(s.km),
          value: L.km ?? "", "data-key": `${s.id}-km`, oninput: onField("km", num), onchange: onFieldDone })) : null,
        field("Minuten", el("input", { type: "number", inputMode: "decimal", min: 0, step: 1,
          value: L.min ?? "", "data-key": `${s.id}-min`, oninput: onField("min", num), onchange: onFieldDone })),
      ),
      el("div", { class: "field" }, el("span", { text: "Gefühl (1 schwer bis 5 leicht)" }), feel),
      field("Notiz", el("textarea", { rows: 2, value: L.note ?? "", "data-key": `${s.id}-note`,
        oninput: onField("note", (v) => v) })),
      el("button", { class: "btn ghost small", type: "button", "data-key": `${s.id}-skip`,
        onclick: () => update(s.id, { skip: !L.skip, done: false }) },
        L.skip ? "Nicht mehr überspringen" : "Überspringen"));

    return el("article", { class: `sess${L.done ? " done" : ""}${L.skip ? " skip" : ""}`, id: "s-" + s.id },
      el("div", { class: "sess-head" },
        el("button", { class: "check", type: "button", "aria-pressed": String(!!L.done), "data-key": `${s.id}-check`,
          "aria-label": `${s.title}: ${L.done ? "als offen markieren" : "als erledigt markieren"}`,
          onclick: () => update(s.id, { done: !L.done, skip: false }) }, L.done ? "✓" : ""),
        el("div", { class: "sess-main" },
          el("h3", {}, s.title, s.optional ? el("span", { class: "chip soft", text: "optional" }) : null),
          el("p", { class: "meta", text: meta }),
          el("p", { class: "pace", id: "pace-" + s.id, hidden: !pace, text: pace ? `Ø ${Plan.fmtPace(pace)} min/km` : "" }))),
      el("p", { class: "sess-text", text: s.text }),
      s.lines ? el("ul", { class: "lines" }, s.lines.map((t) => el("li", { text: t }))) : null,
      entry);
  }

  function refreshPace(s) {
    const L = log(s.id), node = document.getElementById("pace-" + s.id);
    if (!node) return;
    const pace = s.kind === "run" && L.done ? Plan.avgPace(L.km || s.km, L.min) : null;
    node.hidden = !pace;
    node.textContent = pace ? `Ø ${Plan.fmtPace(pace)} min/km` : "";
  }

  function weekEl(w, cw) {
    const chips = [];
    if (w.tag) chips.push(el("span", { class: "chip", text: w.tag }));
    if (w.week === cw) chips.push(el("span", { class: "chip now", text: "Diese Woche" }));
    const pct = w.req ? (w.reqDone / w.req) * 100 : 0;

    return el("details", { class: "card week" + (w.week === cw ? " is-now" : ""), id: "week-" + w.week, open: openWeeks.has(w.week),
      ontoggle: (e) => { e.target.open ? openWeeks.add(w.week) : openWeeks.delete(w.week); } },
      el("summary", {},
        el("div", { class: "week-head" },
          el("div", {},
            el("h2", { text: `Woche ${w.week}` }),
            el("p", { class: "muted small", text: `Mo ${Plan.fmtDate(w.mon)} – So ${Plan.fmtDate(w.sun)}` }),
            chips.length ? el("div", { class: "chips" }, chips) : null),
          el("div", { class: "week-stats" },
            el("strong", { text: `${fmtKm(w.plannedKm)} km` }),
            el("span", { class: "muted small", text: `${w.reqDone}/${w.req} erledigt` }))),
        el("div", { class: "bar", "aria-hidden": "true" }, el("i", { style: `width:${pct}%` }))),
      el("div", { class: "week-body" },
        w.sessions.map(sessionEl),
        field("Notiz zur Woche", el("textarea", { rows: 2, value: state.wn[w.week] ?? "", "data-key": `wn-${w.week}`,
          oninput: (e) => {
            const v = e.target.value;
            if (v) state.wn[w.week] = v; else delete state.wn[w.week];
            state.wt[w.week] = Date.now();
            save();
          } }))));
  }

  function renderWeeks(d) {
    $("#weeks").replaceChildren(el("h2", { class: "section-title", text: "Wochenplan" }), ...d.weeks.map((w) => weekEl(w, d.cw)));
  }

  // ---------- Infos und Einstellungen ----------
  function infoBox(title, ...kids) {
    return el("details", { class: "card info" }, el("summary", {}, el("h2", { text: title })), el("div", { class: "info-body" }, kids));
  }

  function renderInfo() {
    const z = Plan.zones(state.base);
    const [ta, tb] = Plan.raceTime(state.base);
    const msg = el("p", { class: "msg", role: "status" });

    const startIn = el("input", { type: "date", value: state.start, "data-key": "set-start" });
    const baseIn = el("input", { type: "text", inputMode: "decimal", value: Plan.fmtPace(state.base), placeholder: "6:45", "data-key": "set-base" });

    const form = el("form", { class: "settings", onsubmit: (e) => {
      e.preventDefault();
      const base = Plan.parsePace(baseIn.value);
      const start = startIn.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { msg.textContent = "Bitte ein Startdatum wählen."; return; }
      if (new Date(start + "T00:00:00Z").getUTCDay() !== 1) { msg.textContent = "Das Startdatum muss ein Montag sein."; return; }
      if (!base) { msg.textContent = "Tempo bitte als m:ss eingeben, z. B. 6:45 (zwischen 4:00 und 12:00)."; return; }
      state.start = start; state.base = base; state.ct = Date.now(); save();
      openWeeks.clear(); firstRender = true;
      render();
      $("#set-msg-anchor")?.scrollIntoView({ block: "center" });
    } },
      field("Startdatum (Montag)", startIn),
      field("Wohlfühltempo (min/km)", baseIn),
      el("button", { class: "btn", type: "submit" }, "Speichern"),
      msg);

    const reset = el("button", { class: "btn ghost small danger", type: "button", onclick: () => {
      if (confirm("Alle Einträge und Notizen löschen? Das lässt sich nicht rückgängig machen.")) {
        // Statt zu löschen: alles mit neuem Zeitstempel leeren, damit der Sync das Zurücksetzen übernimmt
        const now = Date.now();
        for (const id of Object.keys(state.l)) state.l[id] = { t: now };
        for (const w of Object.keys(state.wn)) state.wt[w] = now;
        state.wn = {};
        state.start = Plan.DEFAULT_START; state.base = Plan.DEFAULT_BASE; state.ct = now;
        save(); openWeeks.clear(); openEntries.clear(); firstRender = true; render();
      }
    } }, "Alle Daten zurücksetzen");

    const syncBox = el("div", { class: "sync-box" },
      el("p", {}, "Status: ", el("span", { class: "sync-status" + (syncErr ? " err" : ""), text: syncMsg })),
      syncKey
        ? el("button", { class: "btn ghost small", type: "button", onclick: async (e) => {
            const url = Sync.link(syncKey);
            try { await navigator.clipboard.writeText(url); e.target.textContent = "Link kopiert"; }
            catch { prompt("Persönlichen Link kopieren:", url); }
          } }, "Persönlichen Link kopieren")
        : el("p", { class: "muted small", text: "Öffne die App über den persönlichen Link (mit #k=…), damit die Daten synchronisiert werden." }),
      syncKey ? el("p", { class: "muted small", text: "Diesen Link nur mit dir selbst teilen. Wer ihn hat, kann die Daten sehen und ändern." }) : null);

    $("#info").replaceChildren(
      el("h2", { class: "section-title", text: "Infos" }),
      infoBox("Tempo und Regeln",
        el("dl", { class: "zones" },
          el("dt", { text: "Locker" }), el("dd", { text: `${Plan.fmtRange(z.easy)} min/km` }),
          el("dt", { text: "Renntempo" }), el("dd", { text: `${Plan.fmtRange(z.race)} min/km` }),
          el("dt", { text: "Flott" }), el("dd", { text: `${Plan.fmtRange(z.fast)} min/km` }),
          el("dt", { text: "Orientierung HM" }), el("dd", { text: `${Plan.fmtDuration(ta)} bis ${Plan.fmtDuration(tb)} (keine Vorgabe)` })),
        el("ul", {},
          el("li", { text: "Kein Beintraining am Tag vor dem langen Lauf und vor Blöcken." }),
          el("li", { text: "Schmerz, der beim Laufen stärker wird oder in Ruhe bleibt: Pause und abklären lassen." }),
          el("li", { text: "Verpasste Einheit nicht nachholen." }),
          el("li", { text: "Mehr als 2 Wochen Pause: die Woche davor wiederholen." }))),
      infoBox("Ernährung kurz",
        el("ul", {},
          el("li", { text: "Fettabbau nur mit kleinem Defizit (ca. 300 kcal pro Tag), keine Crash-Diät." }),
          el("li", { text: "Eiweiß 1,6 bis 2 g pro kg Körpergewicht." }),
          el("li", { text: "Krafttraining beibehalten." }),
          el("li", { text: "Am Tag des langen Laufs und am Tag davor nicht im Defizit." }),
          el("li", { text: "Ab ca. 90 Min. 30 bis 60 g Kohlenhydrate pro Stunde, vorher im Training ausprobieren." }))),
      el("span", { id: "set-msg-anchor" }),
      infoBox("Einstellungen", form, el("h3", { class: "sub", text: "Synchronisation" }), syncBox, reset));
  }

  // ---------- Alles zeichnen ----------
  function render() {
    const focusKey = document.activeElement?.dataset?.key;
    const d = compute();
    if (firstRender) { openWeeks.add(Math.min(Math.max(d.cw, 1), 16)); firstRender = false; }

    const race = Plan.weekDates(state.start, 16).sun;
    $("#race-date").textContent = `Halbmarathon am Sonntag, ${Plan.fmtDate(race)}${race.slice(0, 4)}`;

    renderOverview(d);
    renderChart(d);
    renderWeeks(d);
    renderInfo();
    setStatus(syncMsg, syncErr);

    if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  render();

  // Sync: beim Start, beim Zurückkehren in die App, wenn wieder online, und jede Minute
  if (syncKey) {
    syncNow();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(); });
    addEventListener("online", () => syncNow());
    setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, 60000);
  }

  // Offline-Fähigkeit und "Zum Home-Bildschirm"
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
