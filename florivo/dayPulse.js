import { clock, hours } from "./chart.js";
import { shift } from "./time.js";

// The WHOOP pulse and hand movement of a day, 5 minutes a point, shared by everything the calendar works out from them.
// Two days back for the night to compare with, one day on for a late meal.
const BIN = 300;
export const STILL = 0.028;

export async function loadPulse(db, day) {
  const { data, error } = await db.from("hl_signal_day_v1").select("day,signal,points").in("day", [shift(day, -2), shift(day, -1), day, shift(day, 1)])
    .eq("source", "whoop").in("signal", ["heart_rate", "movement"]).in("method", ["MEAN_5M", "MEAN_ABS_DIFF_5M"]);
  return error ? [] : data;
}
export const median = v => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };

// The pulse of a still, awake hand in the hour before a meal and in the 2 hours after it (from minute 10, or until the next meal).
// Moving minutes are left out on both sides: walking raises the pulse more than food does. Null when either side has under 15 such minutes.
export function mealPulse(rows, meals, sleeps) {
  const points = signal => rows.filter(r => r.signal === signal).flatMap(r => r.points), move = new Map(points("movement").map(p => [p[0], p[1]]));
  const calm = points("heart_rate").filter(p => (move.get(p[0]) ?? 1) < STILL && !sleeps.some(s => p[0] + BIN > s.from && p[0] < s.to));
  const between = (from, to) => { const v = calm.filter(p => p[0] >= from && p[0] + BIN <= to).map(p => p[1]); return v.length >= 3 ? Math.round(median(v)) : null; };
  const out = new Map();
  let last = -Infinity;
  const starts = meals.map(m => [m.id, Date.parse(m.start_at) / 1000]).sort((a, b) => a[1] - b[1]);
  for (const [id, t] of starts) {
    // Dishes noted within half an hour are one meal, and it is shown at the first of them.
    if (t - last < 1800) continue;
    last = t;
    const next = starts.find(m => m[1] - t >= 1800)?.[1] ?? Infinity;
    const before = between(t - 3600, t), after = between(t + 600, Math.min(t + 7200, next));
    if (before !== null && after !== null) out.set(id, `пульс у спокої ${before} → ${after}`);
  }
  return out;
}

// How long the hand moved in a day, and in which hour the most. This is hand movement, not steps.
export function motion(rows, day) {
  const points = rows.find(r => r.day === day && r.signal === "movement")?.points ?? [];
  if (points.length < 72) return null;
  const moved = points.filter(p => p[1] >= STILL).map(p => p[0]), sum = from => moved.filter(t => t >= from && t < from + 3600).length;
  if (!moved.length) return null;
  const best = moved.reduce((a, t) => sum(t) > sum(a) ? t : a), end = points.at(-1)[0] + BIN, whole = end - points[0][0] >= 23 * 3600;
  return { time: "день", title: "Рух за день", detail: ["WHOOP", `рука в русі ${hours(moved.length * 5)}`, `найбільше ${clock(best)}–${clock(best + 3600)}`, !whole && `дані до ${clock(end)}`].filter(Boolean).join(" · "), day, tab: "day" };
}
