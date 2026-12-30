import { clock } from "./chart.js";
import { local, shift } from "./time.js";

// Tense stretches of a day: the hand is still, yet the pulse stays far above the night's. The numbers are those of the
// day's notifications (hl_still_pulse_v1 and hl_day_alert_due_v1 on the server); change them together.
const BIN = 300, WINDOW = 8, STILL = 0.028, ASLEEP = 0.01, ABOVE = 27, SHORTEST = 1200;
const median = v => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };

export async function loadTense(db, day) {
  const { data, error } = await db.from("hl_signal_day_v1").select("day,signal,points").in("day", [shift(day, -2), shift(day, -1), day])
    .eq("source", "whoop").in("signal", ["heart_rate", "movement"]).in("method", ["MEAN_5M", "MEAN_ABS_DIFF_5M"]);
  return error ? [] : tense(data, day);
}

export function tense(rows, day) {
  const bins = d => {
    const move = new Map(rows.find(r => r.day === d && r.signal === "movement")?.points.map(p => [p[0], p[1]]));
    return (rows.find(r => r.day === d && r.signal === "heart_rate")?.points ?? []).filter(p => move.has(p[0])).map(p => ({ t: p[0], hr: p[1], move: move.get(p[0]), hour: Number(local(p[0] * 1000).time.slice(0, 2)) }));
  };
  // The last night with at least two hours of calm sleep before 5 o'clock.
  const nights = [day, shift(day, -1), shift(day, -2)].map(d => bins(d).filter(b => b.hour < 5 && b.move < ASLEEP).map(b => b.hr));
  const night = median(nights.find(n => n.length >= 24) ?? []);
  if (night === null) return [];
  const at = new Map(bins(day).map(b => [b.t, b])), found = new Set();
  for (const { t, hour } of at.values()) {
    if (hour < 7 || hour > 21) continue;
    const still = Array.from({ length: WINDOW }, (_, i) => at.get(t - i * BIN)).filter(b => b && b.move < STILL);
    if (still.length >= 3 && median(still.map(b => b.hr)) - night >= ABOVE) still.filter(b => b.hr - night >= ABOVE).forEach(b => found.add(b));
  }
  // Short moves or calmer minutes in between do not split a stretch.
  const out = [];
  for (const b of [...found].sort((a, c) => a.t - c.t)) {
    const last = out.at(-1);
    if (last && b.t - last.to <= 900) { last.to = b.t + BIN; last.hr.push(b.hr); }
    else out.push({ from: b.t, to: b.t + BIN, hr: [b.hr] });
  }
  return out.filter(s => s.to - s.from >= SHORTEST).map(s => {
    const low = Math.round(Math.min(...s.hr)), high = Math.round(Math.max(...s.hr));
    return { at: s.from, time: `${clock(s.from)}–${clock(s.to)}`, title: "Напружений відрізок", detail: `WHOOP · рука в спокої, пульс ${low === high ? low : `${low}–${high}`}, уночі ${Math.round(night)}`, day, tab: "day", tense: true };
  });
}
