// app.js – Zustand (localStorage) laden/speichern und die Oberfläche zeichnen.
// Alle Nutzertexte werden per textContent/value gesetzt, nie als HTML (Schutz vor XSS).
(() => {
  const KEY = "hm-plan-v1";
  const $ = (sel) => document.querySelector(sel);

  // ---------- Zustand ----------
  // t / wt / ct sind Zeitstempel für den Sync (wer zuletzt geändert hat, gewinnt – pro Eintrag).
  // d (optional) = Tag, an dem eine Einheit abgehakt wurde (für die Punkte in der Wochenleiste).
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

  const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"); };

  // Neu zeichnen, aber nicht während jemand tippt (sonst springt der Cursor)
  function softRender() {
    if (typing()) { renderPending = true; return; }
    render();
  }
  document.addEventListener("focusout", () => {
    if (renderPending) setTimeout(() => { if (!typing()) { renderPending = false; render(); } }, 0);
  });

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

  // Strich-Icon aus einem oder mehreren Pfaden
  function icon(paths, cls = "ico") {
    const s = svg("svg", { viewBox: "0 0 24 24", class: cls, "aria-hidden": "true", fill: "none", stroke: "currentColor",
      "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" });
    for (const d of [].concat(paths)) s.append(svg("path", { d }));
    return s;
  }
  const ICON = {
    check: "M5 12.5l4.5 4.5L19 7.5",
    chevron: "M9 6l6 6-6 6",
    left: "M15 6l-6 6 6 6",
    right: "M9 6l6 6-6 6",
    close: ["M6 6l12 12", "M18 6L6 18"],
    today: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4", "M12 14.5h.01"],
    plan: ["M9 6h11", "M9 12h11", "M9 18h11", "M4.5 6h.01", "M4.5 12h.01", "M4.5 18h.01"],
    progress: ["M5 20v-8", "M12 20V5", "M19 20v-5"],
    info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v6", "M12 7.5h.01"],
    runner: ["M15 3.5a1.6 1.6 0 1 0 0.01 0", "M7 11.5l3-3 4 .8 2.2 3 2.8.7", "M13.5 9.5l-2 5.5 3.5 2.5-1 4", "M11.5 15l-2.5 3.5H5"],
    flag: ["M5 21V4", "M5 4h11l-2 4 2 4H5"],
    star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
    half: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 3v18"],
    lock: ["M6 11h12v9H6z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"],
    gym: ["M6.5 7v10", "M17.5 7v10", "M3.5 9.5v5", "M20.5 9.5v5", "M6.5 12h11"],
    dash: "M7 12h10",
    minus: "M6 12h12",
    plus: ["M12 6v12", "M6 12h12"],
  };
  const FACE = ["M8 16.8q4-3.6 8 0", "M8.5 16.2q3.5-2 7 0", "M8.5 15.5h7", "M8.5 14.6q3.5 2.6 7 0", "M7.8 14q4.2 4.8 8.4 0"];
  const faceIcon = (n) => icon(["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M9 10h.01", "M15 10h.01", FACE[n - 1]], "ico face");

  const NAME = "Yvi";
  const MOTTOS = [
    "Jeder Kilometer zählt, auch die langsamen.",
    "Locker ist das neue Schnell.",
    "Du musst nicht schnell sein, nur dranbleiben.",
    "Kleine Schritte, großes Ziel.",
    "Atmen, lächeln, weiterlaufen.",
    "Dein Ich vom 28. März klatscht jetzt schon.",
    "Stark ist, wer anfängt. Und du hast angefangen.",
    "Ein Lauf, den du machst, schlägt jeden perfekten Plan.",
    "Heute ein bisschen, im März ganz viel.",
    "Gute Laune läuft mit.",
  ];

  // ---------- Kleine Effekte ----------
  const CONF = ["--accent", "--done", "--warm", "--sun", "--violet"];
  function burst(x, y, n = 16) {
    if (reduceMotion()) return;
    const box = el("div", { class: "pop-burst", "aria-hidden": "true", style: `left:${x}px;top:${y}px` },
      Array.from({ length: n }, (_, i) => el("i", { style:
        `--a:${(i * 360) / n + Math.random() * 18}deg;--d:${30 + Math.random() * 30}px;--c:var(${CONF[i % CONF.length]})` })));
    document.body.append(box);
    setTimeout(() => box.remove(), 900);
  }
  function rain() {
    if (reduceMotion()) return;
    const box = el("div", { class: "confetti", "aria-hidden": "true" },
      Array.from({ length: 70 }, (_, i) => el("i", { style:
        `left:${Math.random() * 100}%;--dl:${Math.random() * 0.6}s;--dur:${1.8 + Math.random() * 1.4}s;` +
        `--r:${Math.random() * 720 - 360}deg;--x:${Math.random() * 80 - 40}px;--c:var(${CONF[i % CONF.length]})` })));
    document.body.append(box);
    setTimeout(() => box.remove(), 3800);
  }
  const buzz = () => { try { navigator.vibrate && navigator.vibrate(12); } catch { /* egal */ } };
  const centerOf = (e) => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

  // Zahlen hochzählen lassen (nur beim Öffnen eines Bereichs)
  function countUp(root) {
    if (reduceMotion()) return;
    for (const n of root.querySelectorAll("[data-count]")) {
      const target = parseFloat(n.dataset.count);
      if (!(target > 0)) continue;
      const dec = n.dataset.count.includes(".");
      const t0 = performance.now(), dur = 900;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur), v = target * (1 - Math.pow(1 - p, 3));
        n.textContent = dec ? fmtKm(v) : String(Math.round(v));
        if (p < 1) requestAnimationFrame(step);
      };
      n.dataset.final = n.textContent;
      n.textContent = "0";
      requestAnimationFrame(step);
    }
  }

  const isoOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const todayIso = () => isoOf(new Date());
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  const fmtKm = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
  const num = (v) => { const n = parseFloat(String(v).replace(",", ".")); return n > 0 ? n : null; };
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

  // Tag, an dem eine Einheit erledigt wurde (alte Einträge ohne d: Tag der letzten Änderung)
  function doneDate(L) {
    if (!L.done) return null;
    if (L.d) return L.d;
    return L.t ? isoOf(new Date(L.t)) : null;
  }

  // ---------- Ansicht-Zustand (nur im Speicher) ----------
  const TABS = [
    { id: "today", label: "Heute" },
    { id: "plan", label: "Plan" },
    { id: "progress", label: "Fortschritt" },
    { id: "info", label: "Infos" },
  ];
  let tab = TABS.some((t) => t.id === sessionStorage.getItem("hm-tab")) ? sessionStorage.getItem("hm-tab") : "today";
  let selWeek = null;     // in der Wochenleiste gewählte Woche
  let sheetId = null;     // Einheit, die im Eintrage-Panel offen ist
  const openWeeks = new Set();
  let firstRender = true;

  // ---------- Berechnete Werte ----------
  // Es zählen nur die Läufe aus dem Plan. Kraft ist ein eigener Gym-Tracker pro Woche
  // (Eintrag "w<n>-gym" mit days: [ISO-Daten]); Ziel: mindestens 1× pro Woche in Woche 1–15.
  const gymId = (w) => `w${w}-gym`;
  const gymDaysOf = (w) => (Array.isArray(log(gymId(w)).days) ? log(gymId(w)).days : []);

  function compute() {
    const plan = Plan.buildPlan(state.start, state.base);
    const cw = Plan.currentWeek(state.start, todayIso());
    let reqTotal = 0, reqDone = 0, kmPlan = 0, kmRun = 0, paceKm = 0, paceMin = 0, longest = 0, skipped = 0,
      fullWeeks = 0, runsDone = 0, gymTotal = 0, gymWeeks = 0;
    const weeks = plan.map((w) => {
      const runs = w.sessions.filter((s) => s.kind === "run");
      let run = 0, rDone = 0;
      for (const s of runs) {
        const L = log(s.id);
        if (L.skip) skipped++;
        if (L.done) {
          rDone++;
          const km = L.km > 0 ? L.km : s.km;
          run += km;
          longest = Math.max(longest, km);
          if (L.min > 0) { paceKm += km; paceMin += L.min; }
        }
      }
      const gymDays = gymDaysOf(w.week);
      const gymGoal = w.week <= 15;
      const gymOk = gymDays.length >= 1;
      const wReq = runs.length + (gymGoal ? 1 : 0);
      const wDone = rDone + (gymGoal && gymOk ? 1 : 0);
      reqTotal += wReq; reqDone += wDone; kmPlan += w.plannedKm; kmRun += run; runsDone += rDone;
      gymTotal += gymDays.length; if (gymOk && gymGoal) gymWeeks++;
      if (wReq && wDone === wReq) fullWeeks++;
      return { ...w, sessions: runs, runKm: run, req: wReq, reqDone: wDone, runsDone: rDone, gymDays, gymGoal };
    });
    let next = null;
    if (cw <= 16) {
      for (const w of weeks.slice(Math.max(1, cw) - 1)) {
        const s = w.sessions.find((s) => !log(s.id).done && !log(s.id).skip);
        if (s) { next = { week: w, s }; break; }
      }
    }
    const avgPace = Plan.avgPace(paceKm, paceMin);
    return { weeks, cw, reqTotal, reqDone, kmPlan, kmRun, next, avgPace, longest, skipped, fullWeeks, runsDone, gymTotal, gymWeeks };
  }

  const weekOf = (id) => parseInt(id.slice(1), 10);
  function weekComplete(w) {
    const wk = compute().weeks[w - 1];
    return wk.req > 0 && wk.reqDone === wk.req;
  }
  function findSession(id) {
    const w = Plan.buildPlan(state.start, state.base)[weekOf(id) - 1];
    return { w, s: w.sessions.find((s) => s.id === id) };
  }

  // Klick-Aktionen: speichern, neu zeichnen, ggf. feiern
  let justChecked = null;
  function update(id, patch, origin) {
    const w = weekOf(id);
    const before = weekComplete(w);
    if (patch.done === true && !patch.d) patch.d = todayIso();
    else if (patch.done === false) patch.d = null;
    patchLog(id, patch);
    if (patch.done === true) justChecked = id;
    render();
    justChecked = null;
    if (patch.done === true) { buzz(); if (origin) burst(origin.x, origin.y); }
    if (!before && weekComplete(w)) setTimeout(() => celebrate(w), patch.done && origin ? 350 : 0);
  }

  // Gym-Tag an- oder abhaken
  function toggleGym(w, iso, origin) {
    const before = weekComplete(w);
    const days = new Set(gymDaysOf(w));
    const adding = !days.has(iso);
    if (adding) days.add(iso); else days.delete(iso);
    patchLog(gymId(w), { days: days.size ? [...days].sort() : null });
    render();
    if (adding) { buzz(); if (origin) burst(origin.x, origin.y, 12); }
    if (!before && weekComplete(w)) setTimeout(() => celebrate(w), 350);
  }

  // "45" -> 45, "1:05" -> 65 (Stunden:Minuten), "52,5" -> 52.5
  function parseDur(v) {
    const t = String(v).trim();
    const m = t.match(/^(\d{1,2})[:.](\d{2})$/);
    if (m && t.includes(":")) return Number(m[1]) * 60 + Number(m[2]);
    return num(t);
  }
  const fmtMin = (min) => min >= 60 ? `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")} h` : `${String(Math.round(min * 10) / 10).replace(".", ",")} min`;
  const wdOf = (iso) => WD[(new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7];

  function motto(d) {
    if (d.cw === 0) return "Bald geht’s los. Die Schuhe warten schon.";
    if (d.cw > 16) return "Du hast es geschafft. Halbmarathon-Finisherin!";
    const w = d.weeks[d.cw - 1];
    if (w.req && w.reqDone === w.req) return "Diese Woche ist im Kasten. Genieß die Pause!";
    const day = Math.floor(Date.parse(todayIso()) / 86400000);
    return MOTTOS[day % MOTTOS.length];
  }

  // ---------- Bausteine ----------
  const runTitle = (s) => s.title.replace(/^Lauf 1 · /, "");
  const isEasyRun = (s) => s.text.startsWith("Locker laufen");

  // Kleine Ziel-Chips: wann, wie weit, welches Tempo
  function targetChips(s, w) {
    const z = Plan.zones(state.base);
    const c = [el("span", { class: "tchip", text: s.day === "Sonntag" ? `So ${Plan.fmtDate(w.sun)}` : `frei ${Plan.fmtDate(w.mon)}–${Plan.fmtDate(w.sun)}` }),
      el("span", { class: "tchip km", text: `${fmtKm(s.km)} km` })];
    if (isEasyRun(s)) c.push(el("span", { class: "tchip easy", text: `locker ${Plan.fmtRange(z.easy)}` }));
    else if (s.text.includes("flott (")) c.push(el("span", { class: "tchip fast", text: `Blöcke flott ${Plan.fmtRange(z.fast)}` }));
    else c.push(el("span", { class: "tchip race", text: `Renntempo ${Plan.fmtRange(z.race)}` }));
    if (s.text.includes("Die letzten 3 km")) c.push(el("span", { class: "tchip race", text: "letzte 3 km Renntempo" }));
    return c;
  }

  // Eine Lauf-Zeile: ein Tipp öffnet immer das Eintragen (kein reines Abhaken)
  function sessionRow(s) {
    const L = log(s.id);
    const pace = L.done ? Plan.avgPace(L.km || s.km, L.min) : null;
    let meta;
    if (L.done) {
      meta = [`${fmtKm(L.km || s.km)} km`, L.min ? fmtMin(L.min) : null,
        pace ? `${Plan.fmtPace(pace)}/km` : null].filter(Boolean).join(" · ");
    } else if (L.skip) meta = "ausgelassen";
    else meta = s.day === "Sonntag" ? `Sonntag, ${Plan.fmtDate(Plan.addDays(state.start, (weekOf(s.id) - 1) * 7 + 6))}` : "Tag frei wählbar";

    return el("button", { type: "button", class: `srow${L.done ? " done" : ""}${L.skip ? " skip" : ""}${justChecked === s.id ? " pop" : ""}`,
      id: "s-" + s.id, "data-key": `${s.id}-open`, onclick: () => openSheet(s.id),
      "aria-label": `${runTitle(s)}: ${L.done ? `gelaufen${L.d ? " am " + Plan.fmtDate(L.d) : ""}, ${meta}. Bearbeiten` : L.skip ? "ausgelassen. Öffnen" : meta + ". Lauf eintragen"}` },
      el("span", { class: "status", "aria-hidden": "true" }, icon(L.done ? ICON.check : L.skip ? ICON.dash : ICON.runner)),
      el("span", { class: "srow-text", "aria-hidden": "true" },
        L.done && L.d ? el("span", { class: "srow-date", text: `${wdOf(L.d)} ${Plan.fmtDate(L.d)}` }) : null,
        el("strong", { class: "srow-title", text: L.done ? runTitle(s).replace(/ · [\d,.]+ km$/, "") : runTitle(s) }),
        el("span", { class: "srow-meta", text: meta })),
      L.done && L.feel ? el("span", { class: `srow-face f${L.feel}`, "aria-hidden": "true" }, faceIcon(L.feel)) : null,
      L.done || L.skip ? icon(ICON.chevron, "ico chev") : el("span", { class: "cta", "aria-hidden": "true" }, icon(ICON.plus)));
  }

  // Gym: Tage der Woche antippen, an denen sie im Gym war
  function gymBox(w) {
    const n = w.gymDays.length;
    const today = todayIso();
    return el("div", { class: "gymbox" + (n ? " ok" : "") },
      el("div", { class: "gym-head" },
        el("span", { class: "gym-ico", "aria-hidden": "true" }, icon(n ? ICON.check : ICON.gym)),
        el("div", { class: "gym-titles" },
          el("strong", { text: n ? `${n}× im Gym` : "Gym" }),
          el("span", { class: "muted small", text: w.gymGoal
            ? (n ? "Wochenziel geschafft" : "Ziel 1× pro Woche – Tag antippen")
            : "Renn-Woche: optional, kein Beintraining" }))),
      el("div", { class: "gym-days", role: "group", "aria-label": `Gym-Tage Woche ${w.week}` },
        Array.from({ length: 7 }, (_, i) => {
          const iso = Plan.addDays(w.mon, i);
          const on = w.gymDays.includes(iso);
          return el("button", { type: "button", class: "gym-day" + (iso === today ? " today" : ""), "aria-pressed": String(on),
            "data-key": `gym-${w.week}-${iso}`, "aria-label": `${WD[i]} ${Plan.fmtDate(iso)}: ${on ? "im Gym, antippen zum Entfernen" : "im Gym eintragen"}`,
            onclick: (e) => toggleGym(w.week, iso, centerOf(e)) },
            el("span", { class: "gd-wd", text: WD[i] }),
            on ? icon(ICON.check) : el("span", { class: "gd-num", text: String(Number(iso.slice(8))) }));
        })));
  }

  function weekNote(w) {
    return el("label", { class: "field" }, el("span", { text: "Notiz zur Woche" }),
      el("textarea", { rows: 2, value: state.wn[w] ?? "", "data-key": `wn-${w}`, placeholder: "Wie lief die Woche?",
        oninput: (e) => {
          const v = e.target.value;
          if (v) state.wn[w] = v; else delete state.wn[w];
          state.wt[w] = Date.now();
          save();
        } }));
  }

  function chips(w, cw) {
    const c = [];
    if (w.week === cw) c.push(el("span", { class: "chip now", text: "Diese Woche" }));
    if (w.tag) c.push(el("span", { class: "chip", text: w.tag }));
    return c.length ? el("span", { class: "chips" }, c) : null;
  }

  function progressDots(w) {
    return el("span", { class: "pdots", "aria-hidden": "true" },
      w.sessions.map((s) => el("i", { class: log(s.id).done ? "on" : log(s.id).skip ? "skip" : "" })),
      w.gymGoal ? el("i", { class: "g" + (w.gymDays.length ? " on" : "") }) : null);
  }

  // ---------- Heute ----------
  function renderToday(d) {
    const race = d.weeks[15].sun;
    const today = todayIso();
    const toRace = daysBetween(today, race);

    let heroNum, heroText, heroSub;
    if (d.cw === 0) {
      const toStart = daysBetween(today, state.start);
      heroNum = String(toStart); heroText = toStart === 1 ? "Tag bis zum Start" : "Tage bis zum Start";
      heroSub = `Los geht’s am Montag, ${Plan.fmtDate(state.start)} · Rennen am ${Plan.fmtDate(race)}${race.slice(0, 4)}`;
    } else if (toRace > 0) {
      heroNum = String(toRace); heroText = toRace === 1 ? "Tag bis zum Halbmarathon" : "Tage bis zum Halbmarathon";
      heroSub = `Woche ${Math.min(d.cw, 16)} von 16 · Rennen am Sonntag, ${Plan.fmtDate(race)}${race.slice(0, 4)}`;
    } else if (toRace === 0) {
      heroNum = "0"; heroText = "Heute ist Renntag"; heroSub = "Erste 3 km ruhig. Ziel: gesund ankommen.";
    } else {
      heroNum = String(d.fullWeeks); heroText = "von 16 Wochen komplett"; heroSub = `Halbmarathon war am ${Plan.fmtDate(race)}${race.slice(0, 4)}`;
    }
    const pct = d.reqTotal ? Math.round((d.reqDone / d.reqTotal) * 100) : 0;
    const hero = el("section", { class: "hero", "aria-label": "Countdown" },
      el("p", { class: "motto", text: motto(d) }),
      el("div", { class: "hero-card" },
        el("span", { class: "blob b1", "aria-hidden": "true" }), el("span", { class: "blob b2", "aria-hidden": "true" }),
        el("div", { class: "hero-top" },
          el("strong", { class: "hero-num", "data-count": heroNum, text: heroNum }),
          el("div", {}, el("p", { class: "hero-text", text: heroText }), el("p", { class: "hero-sub", text: heroSub }))),
        el("div", { class: "trail", role: "img", "aria-label": `${pct} Prozent des Plans geschafft` },
          el("div", { class: "trail-line" }, el("i", { class: "trail-fill", style: `--p:${pct}%` })),
          el("span", { class: "runner", style: `--p:${pct}%` }, icon(ICON.runner)),
          el("span", { class: "goal" }, icon(ICON.flag))),
        el("div", { class: "trail-ends" },
          el("span", { text: "Start" }), el("strong", { text: `${pct} % geschafft` }), el("span", { text: "Ziel" }))));

    // Als Nächstes
    let next;
    if (d.next) {
      const { week, s } = d.next;
      next = el("section", { class: "card next", "aria-labelledby": "next-title" },
        el("p", { class: "eyebrow", text: `Nächster Lauf · Woche ${week.week}` }),
        el("h2", { id: "next-title", text: runTitle(s) }),
        el("div", { class: "targets" }, targetChips(s, week)),
        el("p", { class: "next-text", text: s.text }),
        el("button", { class: "btn wide", type: "button", "data-key": "next-open", onclick: () => openSheet(s.id) },
          icon(ICON.runner), "Lauf eintragen"));
    } else {
      next = el("section", { class: "card next" },
        el("p", { class: "eyebrow", text: "Nächster Lauf" }),
        el("h2", { text: d.cw > 16 ? "Plan abgeschlossen" : "Alle Läufe eingetragen" }),
        el("p", { class: "muted", text: "Keine offenen Läufe mehr." }));
    }

    // Wochenleiste: 16 Seiten zum Wischen, je 7 Tage mit Punkten für erledigte Einheiten
    const pages = d.weeks.map((w) => {
      const days = [];
      for (let i = 0; i < 7; i++) {
        const iso = Plan.addDays(w.mon, i);
        const runsHere = w.sessions.filter((s) => {
          let dd = doneDate(log(s.id));
          if (!dd) return false;
          if (dd < w.mon) dd = w.mon; else if (dd > w.sun) dd = w.sun;
          return dd === iso;
        });
        const gymHere = w.gymDays.includes(iso);
        const longOpen = i === 6 && !log(`w${w.week}-r2`).done;
        const bits = [];
        if (runsHere.length) bits.push(runsHere.length === 1 ? "1 Lauf" : `${runsHere.length} Läufe`);
        if (gymHere) bits.push("Gym");
        if (longOpen) bits.push("langer Lauf geplant");
        const label = `${WD[i]} ${Plan.fmtDate(iso)}: ${bits.length ? bits.join(", ") : "frei"}`;
        days.push(el("div", { class: "day" + (iso === today ? " today" : "") + (iso < today ? " past" : ""), role: "listitem", "aria-label": label },
          el("span", { class: "day-wd", text: WD[i] }),
          el("span", { class: "day-num", text: String(Number(iso.slice(8))) }),
          el("span", { class: "day-dots", "aria-hidden": "true" },
            runsHere.map(() => el("i", { class: "dot run" })),
            gymHere ? el("i", { class: "dot gym" }) : null,
            longOpen ? el("i", { class: "dot plan" }) : null)));
      }
      return el("div", { class: "strip-page", role: "list", "aria-label": `Woche ${w.week}` }, days);
    });
    const scroller = el("div", { class: "strip" }, pages);
    const label = el("div", { class: "strip-label", "aria-live": "polite" });
    const prev = el("button", { class: "icon-btn", type: "button", "aria-label": "Vorherige Woche", "data-key": "strip-prev",
      onclick: () => goWeek(selWeek - 1) }, icon(ICON.left));
    const nextBtn = el("button", { class: "icon-btn", type: "button", "aria-label": "Nächste Woche", "data-key": "strip-next",
      onclick: () => goWeek(selWeek + 1) }, icon(ICON.right));
    const weekBox = el("div", { id: "week-box" });

    function goWeek(n) {
      n = Math.max(1, Math.min(16, n));
      scroller.scrollTo({ left: (n - 1) * scroller.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" });
      if (reduceMotion()) setWeek(n);
    }
    function setWeek(n) {
      selWeek = n;
      const w = d.weeks[n - 1];
      prev.disabled = n === 1; nextBtn.disabled = n === 16;
      label.replaceChildren(
        el("strong", { text: `Woche ${n}` }),
        el("span", { class: "muted small", text: ` ${Plan.fmtDate(w.mon)}–${Plan.fmtDate(w.sun)}` }),
        chips(w, d.cw) || "");
      weekBox.replaceChildren(el("section", { class: "card week-card", "aria-label": `Woche ${n}` },
        el("div", { class: "week-sum" },
          el("span", {}, el("strong", { text: `${w.reqDone} von ${w.req}` }), " Wochenzielen"),
          el("span", { class: "muted", text: `${fmtKm(w.runKm)} / ${fmtKm(w.plannedKm)} km` })),
        el("div", { class: "bar", "aria-hidden": "true" }, el("i", { style: `width:${w.req ? (w.reqDone / w.req) * 100 : 0}%` })),
        el("div", { class: "srows" }, w.sessions.map(sessionRow)),
        gymBox(w),
        weekNote(n)));
    }
    let t = null;
    scroller.addEventListener("scroll", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const n = Math.round(scroller.scrollLeft / scroller.clientWidth) + 1;
        if (n !== selWeek && n >= 1 && n <= 16) setWeek(n);
      }, 90);
    }, { passive: true });

    $("#view").replaceChildren(hero, next,
      el("section", { class: "card strip-card", "aria-label": "Wochenleiste" },
        el("div", { class: "strip-head" }, prev, label, nextBtn), scroller,
        el("p", { class: "strip-hint muted small" }, el("i", { class: "dot run" }), " Lauf ", el("i", { class: "dot gym" }), " Gym ",
          el("i", { class: "dot plan" }), " langer Lauf geplant")),
      weekBox);
    setWeek(selWeek);
    scroller.scrollLeft = (selWeek - 1) * scroller.clientWidth;
  }

  // ---------- Plan ----------
  function renderPlan(d) {
    const list = d.weeks.map((w) => el("details", { class: "card week" + (w.week === d.cw ? " is-now" : ""), id: "week-" + w.week,
      open: openWeeks.has(w.week), ontoggle: (e) => { e.target.open ? openWeeks.add(w.week) : openWeeks.delete(w.week); } },
      el("summary", {},
        el("span", { class: "wnum", text: String(w.week) }),
        el("span", { class: "week-main" },
          el("span", { class: "week-dates", text: `Mo ${Plan.fmtDate(w.mon)} – So ${Plan.fmtDate(w.sun)}` }),
          el("span", { class: "week-line" }, progressDots(w), el("span", { class: "muted small", text: `${w.reqDone}/${w.req} · ${fmtKm(w.plannedKm)} km` })),
          chips(w, d.cw)),
        icon(ICON.chevron, "ico chev")),
      el("div", { class: "week-body" }, el("div", { class: "srows" }, w.sessions.map(sessionRow)), gymBox(w), weekNote(w.week))));
    $("#view").replaceChildren(el("p", { class: "muted lead", text: "16 Wochen mit je 2 Läufen. Dazu mindestens 1× pro Woche ins Gym." }), ...list);
  }

  // ---------- Fortschritt ----------
  function ring(pct) {
    const r = 42, c = 2 * Math.PI * r;
    const s = svg("svg", { viewBox: "0 0 100 100", class: "ring", "aria-hidden": "true" });
    s.append(svg("circle", { cx: 50, cy: 50, r, class: "ring-bg" }));
    s.append(svg("circle", { cx: 50, cy: 50, r, class: "ring-fg", "stroke-dasharray": `${c} ${c}`,
      style: `--c:${c};--off:${c * (1 - pct / 100)}`, transform: "rotate(-90 50 50)" }));
    return el("div", { class: "ring-wrap", role: "img", "aria-label": `${pct} Prozent der Wochenziele erledigt` },
      s, el("div", { class: "ring-label" }, el("strong", {}, el("span", { "data-count": String(pct), text: String(pct) }), " %"),
        el("span", { text: "der Ziele" })));
  }

  function tile(label, value, sub, count) {
    return el("div", { class: "tile" },
      el("span", { class: "tile-label", text: label }),
      el("strong", { class: "tile-value", text: value, "data-count": count }),
      el("span", { class: "tile-sub", text: sub }));
  }

  function badges(d) {
    const list = [
      { t: "Erster Lauf", ok: d.runsDone >= 1, ic: ICON.runner },
      { t: "Woche komplett", ok: d.fullWeeks >= 1, ic: ICON.star },
      { t: "50 km gesamt", ok: d.kmRun >= 50, txt: "50" },
      { t: "15 km am Stück", ok: d.longest >= 15, txt: "15" },
      { t: "10× Gym", ok: d.gymTotal >= 10, ic: ICON.gym },
      { t: "100 km gesamt", ok: d.kmRun >= 100, txt: "100" },
      { t: "Halbzeit", ok: d.reqTotal > 0 && d.reqDone >= d.reqTotal / 2, ic: ICON.half },
      { t: "Finisherin", ok: !!log("w16-r2").done, ic: ICON.flag },
    ];
    const got = list.filter((b) => b.ok).length;
    return el("section", { class: "card", "aria-labelledby": "badge-title" },
      el("div", { class: "card-head" }, el("h2", { id: "badge-title", text: "Abzeichen" }),
        el("span", { class: "muted small", text: `${got} von ${list.length}` })),
      el("ul", { class: "badges" }, list.map((b, i) => el("li", { class: "badge" + (b.ok ? " ok" : ""), style: `--i:${i}`,
        "aria-label": `${b.t}: ${b.ok ? "freigeschaltet" : "noch offen"}` },
        el("span", { class: "medal", "aria-hidden": "true" }, b.ok ? (b.txt ? el("b", { text: b.txt }) : icon(b.ic)) : icon(ICON.lock)),
        el("span", { class: "badge-t", text: b.t })))));
  }

  function renderChart(d) {
    const max = Math.max(...d.weeks.map((w) => Math.max(w.plannedKm, w.runKm)));
    const cols = d.weeks.map((w) => {
      const hp = (w.plannedKm / max) * 100, hr = (Math.min(w.runKm, max) / max) * 100;
      const ran = w.runKm > 0;
      return el("div", { class: "col" + (w.week === d.cw ? " current" : ""), style: `--i:${w.week}`, title: `Woche ${w.week}: ${fmtKm(w.runKm)} von ${fmtKm(w.plannedKm)} km` },
        el("div", { class: "track" },
          el("div", { class: "bar-plan", style: `height:${hp}%` }),
          el("div", { class: "bar-run", style: `height:${hr}%` }),
          el("span", { class: "val" + (ran ? " ran" : ""), style: `bottom:calc(${Math.max(hp, hr)}% + 2px)`, text: fmtKm(ran ? w.runKm : w.plannedKm) })),
        el("span", { class: "wk", text: w.week }));
    });
    return el("section", { class: "card" },
      el("h2", { text: "Kilometer pro Woche" }),
      el("div", { class: "chart", role: "img", "aria-label": `Balkendiagramm: ${fmtKm(d.kmRun)} von ${fmtKm(d.kmPlan)} geplanten Kilometern gelaufen` }, cols),
      el("div", { class: "legend" },
        el("span", {}, el("i", { class: "sw plan" }), "geplant"),
        el("span", {}, el("i", { class: "sw run" }), "gelaufen"),
        el("span", {}, el("i", { class: "sw now" }), "aktuelle Woche")),
      el("p", { class: "muted small", text: "Zahl über dem Balken: gelaufen, sonst geplant." }));
  }

  function renderProgress(d) {
    const pct = d.reqTotal ? Math.round((d.reqDone / d.reqTotal) * 100) : 0;
    const weekVal = d.cw === 0 ? "0" : String(Math.min(d.cw, 16));
    const weekSub = d.cw === 0 ? `von 16 · Start ${Plan.fmtDate(state.start)}` : d.cw > 16 ? "geschafft" : "von 16";
    const race = d.weeks[15].sun;

    const head = el("section", { class: "card overview" },
      ring(pct),
      el("div", { class: "tiles" },
        tile("Woche", weekVal, weekSub, weekVal),
        tile("Kilometer", fmtKm(d.kmRun), `von ${fmtKm(d.kmPlan)} geplant`, String(Math.round(d.kmRun * 10) / 10)),
        tile("Läufe", String(d.runsDone), "von 32", String(d.runsDone))));

    // Weg bis zum Renntag: 16 Abschnitte
    const road = el("section", { class: "card", "aria-labelledby": "road-title" },
      el("h2", { id: "road-title", text: "Weg bis zum Renntag" }),
      el("p", { class: "muted small", text: `${d.fullWeeks} von 16 Wochen komplett` }),
      el("div", { class: "road", role: "img", "aria-label": `${d.fullWeeks} von 16 Wochen komplett, aktuell Woche ${Math.min(Math.max(d.cw, 0), 16)}` },
        d.weeks.map((w) => el("span", {
          class: "seg" + (w.week === d.cw ? " now" : "") + (w.req && w.reqDone === w.req ? " full" : "") + (w.week === 16 ? " race" : ""),
          style: `--p:${w.req ? (w.reqDone / w.req) * 100 : 0}%` }))),
      el("div", { class: "road-ends" },
        el("span", {}, el("strong", { text: "Start" }), " " + Plan.fmtDate(state.start)),
        el("span", {}, el("strong", { text: "Halbmarathon" }), " " + Plan.fmtDate(race))),
      el("ul", { class: "milestones" }, d.weeks.filter((w) => w.tag).map((w) =>
        el("li", { class: w.week < d.cw ? "past" : "" }, el("span", { class: "ms-w", text: `W${w.week}` }), el("span", { text: w.tag })))));

    const extra = el("section", { class: "card stats" },
      tile("Ø Pace", d.avgPace ? Plan.fmtPace(d.avgPace) : "–", d.avgPace ? "min/km, Läufe mit Zeit" : "Minuten eintragen"),
      tile("Längster Lauf", d.longest ? fmtKm(d.longest) : "–", "km"),
      tile("Gym", String(d.gymTotal), `Besuche · ${d.gymWeeks} von 15 Wochen`));

    $("#view").replaceChildren(head, badges(d), road, renderChart(d), extra);
  }

  // ---------- Infos und Einstellungen ----------
  function infoBox(title, open, ...kids) {
    return el("details", { class: "card info", open }, el("summary", {}, el("h2", { text: title }), icon(ICON.chevron, "ico chev")),
      el("div", { class: "info-body" }, kids));
  }
  function field(label, input) {
    return el("label", { class: "field" }, el("span", { text: label }), input);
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
      openWeeks.clear(); firstRender = true; selWeek = null;
      render();
      const m = document.querySelector(".settings .msg");
      if (m) m.textContent = "Gespeichert.";
    } },
      field("Startdatum (Montag)", startIn),
      field("Wohlfühltempo (min/km)", baseIn),
      el("button", { class: "btn", type: "submit" }, "Speichern"),
      msg);

    const reset = el("button", { class: "btn ghost danger", type: "button", onclick: () => {
      if (confirm("Alle Einträge und Notizen löschen? Das lässt sich nicht rückgängig machen.")) {
        // Statt zu löschen: alles mit neuem Zeitstempel leeren, damit der Sync das Zurücksetzen übernimmt
        const now = Date.now();
        for (const id of Object.keys(state.l)) state.l[id] = { t: now };
        for (const w of Object.keys(state.wn)) state.wt[w] = now;
        state.wn = {};
        state.start = Plan.DEFAULT_START; state.base = Plan.DEFAULT_BASE; state.ct = now;
        save(); openWeeks.clear(); firstRender = true; selWeek = null; render();
      }
    } }, "Alle Daten zurücksetzen");

    const syncBox = el("div", { class: "sync-box" },
      el("p", { class: "sync-line" }, el("i", { class: "sync-dot" + (syncKey ? "" : " off") }), el("span", { class: "sync-status" + (syncErr ? " err" : ""), text: syncMsg })),
      syncKey
        ? el("button", { class: "btn ghost", type: "button", onclick: async (e) => {
            const url = Sync.link(syncKey);
            try { await navigator.clipboard.writeText(url); e.currentTarget.textContent = "Link kopiert"; }
            catch { prompt("Persönlichen Link kopieren:", url); }
          } }, "Persönlichen Link kopieren")
        : el("p", { class: "muted small", text: "Öffne die App über den persönlichen Link (mit #k=…), damit die Daten synchronisiert werden." }),
      syncKey ? el("p", { class: "muted small", text: "Diesen Link nur mit dir selbst teilen. Wer ihn hat, kann die Daten sehen und ändern." }) : null);

    $("#view").replaceChildren(
      infoBox("Tempo und Regeln", true,
        el("dl", { class: "zones" },
          el("div", {}, el("dt", { text: "Locker" }), el("dd", { text: `${Plan.fmtRange(z.easy)} min/km` })),
          el("div", {}, el("dt", { text: "Renntempo" }), el("dd", { text: `${Plan.fmtRange(z.race)} min/km` })),
          el("div", {}, el("dt", { text: "Flott" }), el("dd", { text: `${Plan.fmtRange(z.fast)} min/km` })),
          el("div", {}, el("dt", { text: "Orientierung HM" }), el("dd", { text: `${Plan.fmtDuration(ta)} bis ${Plan.fmtDuration(tb)} (keine Vorgabe)` }))),
        el("ul", {},
          el("li", { text: "Kein Beintraining am Tag vor dem langen Lauf und vor Blöcken." }),
          el("li", { text: "Schmerz, der beim Laufen stärker wird oder in Ruhe bleibt: Pause und abklären lassen." }),
          el("li", { text: "Verpasste Einheit nicht nachholen." }),
          el("li", { text: "Mehr als 2 Wochen Pause: die Woche davor wiederholen." }))),
      infoBox("Ernährung kurz", false,
        el("ul", {},
          el("li", { text: "Fettabbau nur mit kleinem Defizit (ca. 300 kcal pro Tag), keine Crash-Diät." }),
          el("li", { text: "Eiweiß 1,6 bis 2 g pro kg Körpergewicht." }),
          el("li", { text: "Krafttraining beibehalten." }),
          el("li", { text: "Am Tag des langen Laufs und am Tag davor nicht im Defizit." }),
          el("li", { text: "Ab ca. 90 Min. 30 bis 60 g Kohlenhydrate pro Stunde, vorher im Training ausprobieren." }))),
      infoBox("Einstellungen", false, form, el("h3", { class: "sub", text: "Synchronisation" }), syncBox,
        el("h3", { class: "sub", text: "Zurücksetzen" }), reset));
  }

  // ---------- Eintrage-Panel (von unten) ----------
  // Entwurf im Panel: wird erst mit "Lauf speichern" übernommen
  let draft = null;
  function openSheet(id) {
    sheetId = id;
    const { w, s } = findSession(id);
    const L = log(id);
    const t = todayIso();
    const defDay = s.day === "Sonntag" && t > w.sun ? w.sun : t < w.mon ? w.mon : t > w.sun ? w.sun : t;
    draft = {
      d: L.d || defDay,
      km: L.km != null ? String(L.km).replace(".", ",") : fmtKm(s.km),
      min: L.min != null ? String(L.min).replace(".", ",") : "",
      feel: L.feel || null,
      note: L.note || "",
    };
    renderSheet();
    const dlg = $("#sheet");
    if (!dlg.open) dlg.showModal();
    const body = dlg.querySelector(".sheet-body");
    if (body) body.scrollTop = 0;
  }
  function closeSheet() {
    const dlg = $("#sheet");
    if (dlg.open) dlg.close();
  }
  $("#sheet").addEventListener("close", () => {
    const id = sheetId;
    if (id == null) return; // schon von saveRun erledigt
    sheetId = null; draft = null;
    render();
    document.querySelector(`[data-key="${CSS.escape(id + "-open")}"]`)?.focus({ preventScroll: true });
  });

  // Bestwerte aller gelaufenen Läufe (ohne den gerade bearbeiteten)
  function bests(skipId) {
    let longest = 0, best = Infinity, runs = 0;
    for (const w of compute().weeks) for (const s of w.sessions) {
      const L = log(s.id);
      if (!L.done || s.id === skipId) continue;
      runs++;
      const km = L.km || s.km;
      longest = Math.max(longest, km);
      const p = km >= 5 && L.min ? Plan.avgPace(km, L.min) : null;
      if (p && p < best) best = p;
    }
    return { longest, best, runs };
  }

  // Kleiner Hinweis unten (z. B. neuer Rekord)
  const toastEl = el("div", { class: "toast", role: "status", "aria-live": "polite" });
  document.body.append(toastEl);
  let toastT;
  function toast(text) {
    toastEl.replaceChildren(icon(ICON.star), el("span", { text }));
    toastEl.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }

  function saveRun(id, origin) {
    const km = num(draft.km), min = parseDur(draft.min);
    if (!km || !min) return;
    const w = weekOf(id);
    const before = weekComplete(w);
    const b = bests(id);
    const pace = km >= 5 ? Plan.avgPace(km, min) : null;
    const rec = !b.runs ? `Erster Lauf eingetragen – stark, ${NAME}!`
      : km > b.longest ? `Neuer Rekord: ${fmtKm(km)} km am Stück!`
      : pace && b.best < Infinity && pace < b.best ? `Schnellster Lauf bisher: ${Plan.fmtPace(pace)}/km` : null;
    patchLog(id, { done: true, skip: false, d: draft.d, km, min, feel: draft.feel, note: draft.note.trim() });
    sheetId = null; draft = null;
    closeSheet();
    justChecked = id;
    render();
    justChecked = null;
    buzz();
    // Konfetti dort, wo der Lauf in der Liste steht (sonst am Knopf)
    const st = document.querySelector(`#s-${CSS.escape(id)} .status`);
    const r = st && st.getBoundingClientRect();
    if (r && r.top > 0 && r.bottom < innerHeight) burst(r.left + r.width / 2, r.top + r.height / 2, 20);
    else if (origin) burst(origin.x, origin.y, 20);
    document.querySelector(`[data-key="${CSS.escape(id + "-open")}"]`)?.focus({ preventScroll: true });
    if (rec) setTimeout(() => toast(rec), 350);
    if (!before && weekComplete(w)) setTimeout(() => celebrate(w), 400);
  }
  $("#sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeSheet(); });

  function renderSheet() {
    const dlg = $("#sheet");
    const id = sheetId;
    if (!draft) return;
    const { w, s } = findSession(id);
    const L = log(id);
    const z = Plan.zones(state.base);
    const oldBody = dlg.querySelector(".sheet-body");
    const scroll = oldBody ? oldBody.scrollTop : 0;

    // Live-Pace mit Einordnung ins Zieltempo
    const paceOut = el("div", { class: "pace-out", "aria-live": "polite" });
    const saveBtn = el("button", { class: "btn wide", type: "button", "data-key": "sh-save",
      onclick: (e) => saveRun(id, centerOf(e)) }, icon(ICON.check), L.done ? "Änderungen speichern" : "Lauf speichern");
    const hint = el("p", { class: "save-hint muted small" });
    const refresh = () => {
      const km = num(draft.km), min = parseDur(draft.min);
      const p = Plan.avgPace(km, min);
      paceOut.replaceChildren();
      paceOut.className = "pace-out";
      if (p) {
        let verdict = null, cls = "";
        if (isEasyRun(s)) {
          if (p < z.easy[0] - 5) { verdict = "flotter als locker – ruhig langsamer laufen"; cls = "warn"; }
          else if (p <= z.easy[1] + 5) { verdict = "genau im lockeren Bereich"; cls = "good"; }
          else { verdict = "ruhiger als locker – völlig okay"; cls = "good"; }
        }
        paceOut.classList.add(cls || "plain");
        paceOut.append(...[el("span", { class: "pace-label", text: "Ø Pace" }),
          el("strong", { class: "pace-val", text: `${Plan.fmtPace(p)} /km` }),
          min >= 60 ? el("span", { class: "pace-dur", text: `Dauer ${fmtMin(min)}` }) : null,
          verdict ? el("span", { class: "pace-verdict", text: verdict }) : null].filter(Boolean));
      } else {
        paceOut.append(el("span", { class: "pace-label", text: "Ø Pace" }), el("span", { class: "muted", text: "erscheint, sobald die Dauer drinsteht" }));
      }
      const ok = km && min;
      saveBtn.disabled = !ok;
      hint.textContent = ok ? "" : !km ? "Trag die Kilometer ein." : "Trag noch die Dauer ein, z. B. 45 oder 1:05.";
    };

    const kmIn = el("input", { type: "text", inputMode: "decimal", value: draft.km, placeholder: fmtKm(s.km), autocomplete: "off",
      "data-key": "sh-km", "aria-label": "Kilometer", oninput: (e) => { draft.km = e.target.value; refresh(); } });
    const step = (delta) => {
      const v = Math.max(0, Math.round(((num(draft.km) || 0) + delta) * 10) / 10);
      draft.km = v ? fmtKm(v) : ""; kmIn.value = draft.km; refresh();
    };
    const minIn = el("input", { type: "text", inputMode: "text", value: draft.min, placeholder: "45", autocomplete: "off",
      "data-key": "sh-min", "aria-label": "Dauer in Minuten oder Stunden:Minuten", oninput: (e) => { draft.min = e.target.value; refresh(); } });

    // Wann gelaufen?
    const t = todayIso(), y = Plan.addDays(t, -1);
    const dayBtn = (iso, label) => el("button", { type: "button", class: "dchip", "aria-pressed": String(draft.d === iso), "data-key": "sh-d-" + label,
      onclick: () => { draft.d = iso; renderSheet(); } }, label);
    const dateIn = el("input", { type: "date", class: "dinput", value: draft.d, "aria-label": "Datum des Laufs", "data-key": "sh-date",
      onchange: (e) => { if (e.target.value) { draft.d = e.target.value; renderSheet(); } } });
    const whenRow = el("div", { class: "when" }, dayBtn(t, "Heute"), dayBtn(y, "Gestern"),
      el("label", { class: "dchip date" + (draft.d !== t && draft.d !== y ? " on" : "") },
        el("span", { text: draft.d !== t && draft.d !== y ? `${wdOf(draft.d)} ${Plan.fmtDate(draft.d)}` : "Anderer Tag" }), dateIn));

    const feelLabels = ["schwer", "zäh", "okay", "gut", "leicht"];
    const feel = el("div", { class: "feel", role: "group", "aria-label": "Gefühl, 1 schwer bis 5 leicht" },
      [1, 2, 3, 4, 5].map((n) => el("button", {
        type: "button", class: `feel-btn f${n}`, "aria-pressed": String(draft.feel === n), "data-key": `sh-feel${n}`,
        "aria-label": `${n} – ${feelLabels[n - 1]}`,
        onclick: () => { draft.feel = draft.feel === n ? null : n; renderSheet(); } },
        faceIcon(n), el("span", { text: feelLabels[n - 1] }))));

    const status = L.done ? el("span", { class: "chip ok" }, icon(ICON.check), "Gelaufen")
      : L.skip ? el("span", { class: "chip soft", text: "Ausgelassen" }) : null;

    const secondary = L.done
      ? el("button", { class: "link-btn", type: "button", "data-key": "sh-undo",
          onclick: () => { update(id, { done: false }); } }, "Doch nicht gelaufen")
      : el("button", { class: "link-btn", type: "button", "data-key": "sh-skip",
          onclick: () => { update(id, { skip: !L.skip, done: false }); } }, L.skip ? "Nicht mehr auslassen" : "Diesen Lauf auslassen");

    dlg.replaceChildren(
      el("div", { class: "sheet-head" },
        el("span", { class: "grab", "aria-hidden": "true" }),
        el("div", { class: "sheet-titles" },
          el("p", { class: "eyebrow", text: `Woche ${w.week} · ${s.day === "Sonntag" ? "Langer Lauf" : "Lauf 1"}` }),
          el("h2", { id: "sheet-title", text: runTitle(s) }),
          status),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Schließen", "data-key": "sh-x", onclick: closeSheet }, icon(ICON.close))),
      el("div", { class: "sheet-body" },
        el("details", { class: "plan-box" },
          el("summary", {}, el("span", { class: "targets" }, targetChips(s, w)), icon(ICON.chevron, "ico chev")),
          el("p", { class: "sheet-text", text: s.text })),
        el("div", { class: "field" }, el("span", { text: "Wann bist du gelaufen?" }), whenRow),
        el("div", { class: "big-grid" },
          el("div", { class: "big-field" },
            el("span", { class: "big-label", text: "Distanz" }),
            el("span", { class: "big-input" }, kmIn, el("span", { class: "unit", text: "km" })),
            el("span", { class: "stepper" },
              el("button", { type: "button", class: "step", "aria-label": "0,5 km weniger", "data-key": "sh-minus", onclick: () => step(-0.5) }, icon(ICON.minus)),
              el("button", { type: "button", class: "step", "aria-label": "0,5 km mehr", "data-key": "sh-plus", onclick: () => step(0.5) }, icon(ICON.plus)))),
          el("label", { class: "big-field" },
            el("span", { class: "big-label", text: "Dauer" }),
            el("span", { class: "big-input" }, minIn, el("span", { class: "unit", text: "min" })),
            el("span", { class: "muted small", text: "oder h:mm, z. B. 1:05" }))),
        paceOut,
        el("div", { class: "field" }, el("span", { text: "Wie hat es sich angefühlt?" }), feel),
        el("label", { class: "field" }, el("span", { text: "Notiz" }),
          el("textarea", { rows: 2, value: draft.note, "data-key": "sh-note", placeholder: "z. B. Wetter, Strecke, Beine",
            oninput: (e) => { draft.note = e.target.value; } })),
        el("div", { class: "sheet-secondary" }, secondary)),
      el("div", { class: "sheet-foot" }, hint, saveBtn));
    refresh();
    const nb = dlg.querySelector(".sheet-body");
    if (nb) nb.scrollTop = scroll;
  }

  // ---------- Feiermoment ----------
  let celebrateTimer = null;
  function celebrate(w) {
    const box = $("#celebrate");
    const d = compute();
    const wk = d.weeks[w - 1];
    const left = 16 - w;
    const title = w === 16 ? "Halbmarathon-Woche geschafft!" : `Woche ${w} geschafft!`;
    const sub = w === 16 ? "Alle 16 Wochen durchgezogen. Stark." :
      `${fmtKm(wk.runKm)} km gelaufen${wk.gymDays.length ? ` · ${wk.gymDays.length}× Gym` : ""} · noch ${left} ${left === 1 ? "Woche" : "Wochen"} bis zum Rennen`;
    const burst = el("div", { class: "burst", "aria-hidden": "true" },
      Array.from({ length: 14 }, (_, i) => el("i", { style: `--a:${(i * 360) / 14}deg;--d:${i % 2 ? 70 : 95}px` })));
    const hide = () => { box.hidden = true; clearTimeout(celebrateTimer); };
    box.replaceChildren(el("div", { class: "celebrate-card" },
      burst,
      el("span", { class: "celebrate-badge", "aria-hidden": "true" }, icon(ICON.check)),
      el("strong", { class: "celebrate-title", text: title }),
      el("p", { text: sub }),
      el("button", { class: "btn ghost", type: "button", onclick: hide }, "Weiter")));
    box.hidden = false;
    rain();
    box.querySelector(".btn").focus({ preventScroll: true });
    clearTimeout(celebrateTimer);
    celebrateTimer = setTimeout(hide, 6000);
  }

  // ---------- Tabs ----------
  // Wird einmal gebaut; danach wandert nur die Markierung (damit sie gleiten kann)
  function renderTabbar() {
    const bar = $("#tabbar");
    if (!bar.firstChild) {
      bar.append(el("div", { class: "tabbar-in" }, el("span", { class: "tab-ind", "aria-hidden": "true" }), TABS.map((t) =>
        el("button", { type: "button", class: "tab", "data-tab": t.id, "data-key": "tab-" + t.id,
          onclick: () => {
            if (t.id === tab) { window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" }); return; }
            tab = t.id; sessionStorage.setItem("hm-tab", tab); animNext = true;
            render(); window.scrollTo(0, 0);
            $("#view-title").focus({ preventScroll: true });
          } }, icon(ICON[t.id]), el("span", { text: t.label })))));
    }
    bar.querySelector(".tab-ind").style.transform = `translateX(${TABS.findIndex((t) => t.id === tab) * 100}%)`;
    for (const b of bar.querySelectorAll(".tab")) {
      if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    }
  }
  let animNext = true, animToken = null;

  // ---------- Alles zeichnen ----------
  function render() {
    const focusKey = document.activeElement?.dataset?.key;
    const d = compute();
    if (firstRender) { openWeeks.add(Math.min(Math.max(d.cw, 1), 16)); firstRender = false; }
    if (selWeek == null) selWeek = Math.min(Math.max(d.cw, 1), 16);

    $("#today-label").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    const hour = new Date().getHours();
    const greet = `${hour < 11 ? "Guten Morgen" : hour < 18 ? "Hallo" : "Guten Abend"}, ${NAME}!`;
    $("#view-title").textContent = { today: greet, plan: "Wochenplan", progress: "Fortschritt", info: "Infos" }[tab];
    document.title = tab === "today" ? "Halbmarathon-Plan" : `${$("#view-title").textContent} · Halbmarathon-Plan`;

    if (tab === "today") renderToday(d);
    else if (tab === "plan") renderPlan(d);
    else if (tab === "progress") renderProgress(d);
    else renderInfo();
    const view = $("#view");
    view.classList.toggle("anim", animNext && !reduceMotion());
    if (animNext) {
      [...view.children].forEach((c, i) => c.style.setProperty("--i", i));
      countUp(view);
      animNext = false;
      // Sicherheitsnetz: falls der Browser Animationen anhält, nach kurzer Zeit alles sichtbar machen
      const token = (animToken = {});
      setTimeout(() => {
        if (animToken !== token) return;
        view.classList.remove("anim");
        for (const n of view.querySelectorAll("[data-final]")) n.textContent = n.dataset.final;
      }, 1700);
    }
    renderTabbar();
    if (sheetId) renderSheet();
    setStatus(syncMsg, syncErr);

    if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  render();

  // Wochenleiste bei Größenänderung wieder auf die gewählte Woche setzen
  addEventListener("resize", () => {
    const sc = document.querySelector(".strip");
    if (sc) sc.scrollLeft = (selWeek - 1) * sc.clientWidth;
  });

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
