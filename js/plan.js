// plan.js – reine Funktionen: Plandaten und Tempo-Berechnung.
// "Rein" heißt: gleiche Eingabe -> gleiches Ergebnis, kein Zugriff auf Seite oder Speicher.
// Alles steckt in einem Objekt "Plan", damit nichts mit anderen Namen kollidiert.

const Plan = (() => {
  const DEFAULT_START = "2026-12-07"; // Montag
  const DEFAULT_BASE = 405;           // 6:45 min/km in Sekunden
  const HM_KM = 21.0975;

  // ---------- Tempo ----------

  // 405 -> "6:45"
  function fmtPace(sec) {
    const s = Math.round(sec);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  // "6:45" oder "6.45" -> 405; ungültig -> null
  function parsePace(text) {
    const m = String(text).trim().match(/^(\d{1,2})[:.](\d{2})$/);
    if (!m) return null;
    const min = Number(m[1]), sec = Number(m[2]);
    if (sec > 59) return null;
    const total = min * 60 + sec;
    return total >= 240 && total <= 720 ? total : null; // 4:00 bis 12:00 erlaubt
  }

  // Alle Tempobereiche aus dem Wohlfühltempo (Sekunden pro km)
  function zones(base) {
    return {
      easy: [base + 30, base + 60],
      race: [base + 5, base + 15],
      fast: [base - 20, base - 5],
    };
  }

  // [435, 465] -> "7:15–7:45"
  function fmtRange([a, b]) {
    return fmtPace(a) + "–" + fmtPace(b);
  }

  // 8650 -> "2:24 h"
  function fmtDuration(sec) {
    const m = Math.round(sec / 60);
    return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") + " h";
  }

  // Orientierungszeit = 21,0975 km × Renntempo-Spanne
  function raceTime(base) {
    const [a, b] = zones(base).race;
    return [HM_KM * a, HM_KM * b];
  }

  // Durchschnitts-Pace aus km und Minuten; null wenn nicht berechenbar
  function avgPace(km, min) {
    return km > 0 && min > 0 ? (min * 60) / km : null;
  }

  // ---------- Datum ----------
  // Wir rechnen mit "YYYY-MM-DD" in UTC, damit die Zeitumstellung nichts verschiebt.

  function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  // "2026-12-07" -> "7.12."
  function fmtDate(iso) {
    const [, m, d] = iso.split("-");
    return Number(d) + "." + Number(m) + ".";
  }

  // Montag und Sonntag der Woche w (1–16)
  function weekDates(start, w) {
    const mon = addDays(start, (w - 1) * 7);
    return { mon, sun: addDays(mon, 6) };
  }

  // Aktuelle Woche: 0 = vor dem Start, 1–16, 17 = vorbei
  function currentWeek(start, todayIso) {
    const days = Math.floor((Date.parse(todayIso) - Date.parse(start)) / 86400000);
    if (days < 0) return 0;
    return Math.min(17, Math.floor(days / 7) + 1);
  }

  // ---------- Plandaten ----------
  // r1 = flexibler Lauf, long = langer Lauf am Sonntag.
  // type: easy | strides | blocks | race;  zone: fast | race;  rpEnd = letzte 3 km Renntempo
  const WEEKS = [
    { r1: { km: 6, type: "easy" }, long: { km: 10 } },
    { r1: { km: 6, type: "easy" }, long: { km: 11 } },
    { r1: { km: 7, type: "strides" }, long: { km: 12 } },
    { tag: "Entlastung", r1: { km: 5, type: "easy" }, long: { km: 10 } },
    { r1: { km: 7, type: "blocks", n: 3, min: 6, zone: "fast" }, long: { km: 13 } },
    { r1: { km: 8, type: "strides" }, long: { km: 14 } },
    { r1: { km: 8, type: "blocks", n: 3, min: 8, zone: "fast" }, long: { km: 16 } },
    { tag: "Entlastung", r1: { km: 6, type: "easy" }, long: { km: 11 } },
    { r1: { km: 8, type: "blocks", n: 2, min: 15, zone: "race" }, long: { km: 16, rpEnd: true } },
    { r1: { km: 9, type: "blocks", n: 3, min: 8, zone: "fast" }, long: { km: 17 } },
    { r1: { km: 9, type: "blocks", n: 1, min: 20, zone: "race" }, long: { km: 18, rpEnd: true } },
    { tag: "Entlastung", r1: { km: 6, type: "easy" }, long: { km: 12 } },
    { tag: "Höhepunkt", r1: { km: 9, type: "blocks", n: 1, min: 25, zone: "race" }, long: { km: 19, rpEnd: true } },
    { r1: { km: 8, type: "strides" }, long: { km: 16 } },
    { tag: "Tapering", r1: { km: 6, type: "easy" }, long: { km: 10 } },
    { tag: "Renn-Woche", r1: { km: 5, type: "strides" }, long: { km: 21.1, race: true } },
  ];
  const LIGHT_WEEKS = [4, 8, 12, 15]; // weniger Sätze im Gym

  // ---------- Texte ----------

  function easyText(z) {
    return `Locker laufen, ${fmtRange(z.easy)} min/km. Du solltest in ganzen Sätzen sprechen können.`;
  }

  function run1Text(r, z) {
    if (r.type === "easy") return easyText(z);
    if (r.type === "strides")
      return easyText(z) + " Zum Schluss 4 × 20 Sek. zügig steigern, dazwischen 60 Sek. gehen.";
    // Blöcke
    const what = r.zone === "fast"
      ? `flott (${fmtRange(z.fast)} min/km)`
      : `im Renntempo (${fmtRange(z.race)} min/km)`;
    const pause = r.n > 1 ? ", dazwischen je 3 Min. locker traben" : "";
    return `1,5 km locker einlaufen, dann ${r.n} × ${r.min} Min. ${what}${pause}, danach locker auslaufen.`;
  }

  function run1Title(r) {
    if (r.type === "easy") return `${r.km} km locker`;
    if (r.type === "strides") return `${r.km} km locker mit Steigerungen`;
    return `${r.km} km, ${r.n} × ${r.min} Min. ${r.zone === "fast" ? "flott" : "Renntempo"}`;
  }

  function longText(l, z, base) {
    let t;
    if (l.race) {
      const [a, b] = raceTime(base);
      t = `Erste 3 km ruhig (${fmtRange(z.easy)} min/km), dann Renntempo (${fmtRange(z.race)} min/km). ` +
          `Ziel: gesund ankommen. Orientierung: ${fmtDuration(a)} bis ${fmtDuration(b)}, keine Vorgabe.`;
    } else {
      t = easyText(z);
      if (l.rpEnd) t += ` Die letzten 3 km im Renntempo (${fmtRange(z.race)} min/km).`;
    }
    if (l.km >= 13) t += " Unterwegs trinken, ab ca. 90 Min. Kohlenhydrate mitnehmen (Gel oder Banane).";
    return t;
  }

  function gymA(w) {
    const s = LIGHT_WEEKS.includes(w) ? 2 : 3;
    return {
      title: "Kraft A · Beine und Rumpf",
      text: `${s} Sätze, ca. 2 Wiederholungen Reserve. Nicht am Tag vor dem langen Lauf.`,
      lines: [
        `Kniebeuge oder Goblet Squat: ${s} × 8–10`,
        `Rumänisches Kreuzheben: ${s} × 8–10`,
        `Ausfallschritte: ${s} × 8 je Seite`,
        `Wadenheben: ${s} × 12–15`,
        `Plank: ${s} × 40 Sek.`,
      ],
    };
  }

  function gymB(w) {
    if (w === 16) {
      return {
        title: "Kraft B leicht · Oberkörper",
        text: "Nur bis Mittwoch, kein Beintraining.",
        lines: ["Latzug oder Klimmzug: 2 × 8–10", "Schrägbankdrücken: 2 × 8–10", "Rudern: 2 × 8–10", "Schulterdrücken: 2 × 10"],
      };
    }
    const s = LIGHT_WEEKS.includes(w) ? 2 : 3;
    return {
      title: "Kraft B · Oberkörper und Rumpf",
      text: "Optional.",
      lines: [
        `Latzug oder Klimmzug: ${s} × 8–10`,
        `Schrägbankdrücken: ${s} × 8–10`,
        `Rudern: ${s} × 8–10`,
        "Schulterdrücken: 2 × 10",
        "Farmer's Walk: 3 × 30 m",
      ],
    };
  }

  // ---------- Gesamtplan ----------
  // Liefert 16 Wochen mit Datum, Hinweis, geplanten km und allen Einheiten.
  function buildPlan(start = DEFAULT_START, base = DEFAULT_BASE) {
    const z = zones(base);
    return WEEKS.map((wk, i) => {
      const w = i + 1;
      const sessions = [];
      sessions.push({ id: `w${w}-r1`, kind: "run", optional: false, km: wk.r1.km,
        title: "Lauf 1 · " + run1Title(wk.r1), day: "flexibel", text: run1Text(wk.r1, z) });
      if (w <= 15) sessions.push({ id: `w${w}-g1`, kind: "gym", optional: false, ...gymA(w), day: "flexibel" });
      sessions.push({ id: `w${w}-r2`, kind: "run", optional: false, km: wk.long.km,
        title: wk.long.race ? "Halbmarathon · 21,1 km" : `Langer Lauf · ${wk.long.km} km`,
        day: "Sonntag", text: longText(wk.long, z, base) });
      sessions.push({ id: `w${w}-g2`, kind: "gym", optional: true, ...gymB(w), day: w === 16 ? "bis Mittwoch" : "flexibel" });
      return { week: w, tag: wk.tag || null, ...weekDates(start, w), plannedKm: wk.r1.km + wk.long.km, sessions };
    });
  }

  return {
    DEFAULT_START, DEFAULT_BASE, HM_KM,
    fmtPace, parsePace, zones, fmtRange, fmtDuration, raceTime, avgPace,
    addDays, fmtDate, weekDates, currentWeek, buildPlan,
  };
})();

// Damit Node.js (für die Tests) die Datei auch laden kann. Im Browser wird das übersprungen.
if (typeof module !== "undefined") module.exports = Plan;
