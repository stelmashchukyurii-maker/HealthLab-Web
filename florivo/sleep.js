import { clock, hours, plot } from "./chart.js";
import { el, local, shift, today, toUtc } from "./time.js";

const HOUR = 3600;

// All sleeps from 15:00 the day before to 15:00 of this day, found by our own algorithm from WHOOP.
// Today also shows what came after 15:00, which the table already counts to tomorrow.
// The simple view keeps the list and leaves the curves to the detailed one.
export async function sleepCharts(db, day, simple) {
  const isToday = day === today();
  const [found, signals, night] = await Promise.all([
    db.from("hl_sleep_v1").select("night_date,sleeps,data_until").in("night_date", isToday ? [day, shift(day, 1)] : [day]).order("night_date"),
    db.from("hl_signal_day_v1").select("day,signal,points").in("day", [shift(day, -1), day]).eq("source", "whoop").in("signal", ["heart_rate", "movement"]).in("method", ["MEAN_5M", "MEAN_ABS_DIFF_5M"]).order("day"),
    db.from("garmin_morning_night_v1").select("sleep_score").eq("night_date", day).maybeSingle(),
  ]);
  const error = found.error || signals.error;
  if (error) throw new Error(error.message);
  const sleeps = found.data.flatMap(r => r.sleeps).sort((a, b) => a[0] - b[0]);
  if (!sleeps.length) return [];
  const until = Math.max(...found.data.map(r => Date.parse(r.data_until) / 1000));
  // A sleep that reaches the last received minute may still be going on.
  const open = s => s[1] >= until - 60;
  const from = Math.floor((sleeps[0][0] - 1800) / HOUR) * HOUR, to = Math.ceil((sleeps.at(-1)[1] + 1800) / HOUR) * HOUR;
  const every = [1, 2, 3, 4, 6].find(n => (to - from) / HOUR / n <= 7) ?? 6, ticks = [];
  for (let t = from; t <= to; t += HOUR) if (Number(clock(t).slice(0, 2)) % every === 0) ticks.push([t, clock(t)]);
  const axis = { from, to, ticks, label: clock, gap: 1800, shade: sleeps };
  const line = signal => [{ source: "whoop", points: signals.data.filter(x => x.signal === signal).flatMap(x => x.points) }];
  const byDay = ([a, b]) => { const h = Number(local((a + b) * 500).time.slice(0, 2)); return h >= 9 && h < 21; };
  const on = s => local(s[0] * 1000).day, date = d => `${d.slice(8)}.${d.slice(5, 7)}`;
  // Garmin scores only the night, so the score stands on the longest sleep.
  const main = sleeps.reduce((a, b) => b[1] - b[0] > a[1] - a[0] ? b : a), score = night.data?.sleep_score ?? null;
  const minutes = s => Math.round((s[1] - s[0]) / 60);

  const charts = [
    el("div", {},
      el("div", { className: "chartHead" }, el("span", { textContent: "Разом за добу" }), el("output", { textContent: `близько ${hours(Math.round(sleeps.reduce((n, s) => n + minutes(s), 0) / 5) * 5)}` })),
      el("ol", { className: "sleeps" }, ...sleeps.map(s => el("li", {},
        el("strong", { textContent: open(s) ? `з ${clock(s[0])}` : `${clock(s[0])} – ${clock(s[1])}` }), el("span", { textContent: open(s) ? `вже ${hours(minutes(s))}` : hours(minutes(s)) }),
        el("small", { textContent: `${byDay(s) ? `Удень${on(s) === day ? "" : ` ${date(on(s))}`}, ймовірно` : "Уночі"}${open(s) ? ", ще триває?" : ""}` }), el("small", { textContent: `${s === main && score !== null ? `оцінка ${Number(score)}, ` : ""}пульс ${Math.round(s[2])}` }))))),
    plot({ ...axis, name: "Пульс", unit: " уд/хв", lines: line("heart_rate"), height: 130 }),
    plot({ ...axis, name: "Рух руки", lines: line("movement"), min: 0, step: 0.01, scale: false, height: 80, number: v => v < 0.003 ? "спокій" : "рух" }),
    el("p", { className: "none" }, `Синє тло: сон. Час може відрізнятися приблизно на 10 хв. Удень спокійне лежання може виглядати як сон. Графік оновлюється щогодини, дані WHOOP є до ${clock(until)}${isToday && local(until * 1000).day !== day ? ` ${date(local(until * 1000).day)}` : ""}.`),
  ].filter(Boolean);
  return simple ? charts.slice(0, 1) : charts;
}
