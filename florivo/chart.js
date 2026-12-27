import { el, local, say, shift, today, toUtc } from "./time.js";

const W = 340, LEFT = 30, RIGHT = 6, TOP = 8, BOTTOM = 18;
const SOURCE = { garmin: ["Garmin", "var(--garmin)"], whoop: ["WHOOP", "var(--whoop)"] };

function svg(tag, attributes, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

// lines: [{ source, points: [[x, y], ...] }] on one scale. ticks: [[x, text], ...]. A pause longer than gap is left empty.
// shade: [[from, to], ...] is coloured behind the line.
// bars draws columns instead of a line. Touching the chart shows the value under the finger.
export function plot({ name, unit = "", lines, from, to, ticks, min, max, step = 10, height = 104, gap = Infinity, bars = false, label, number = Math.round, shade = [], scale = true }) {
  lines = lines.map(l => ({ ...l, points: l.points.filter(p => p[1] !== null && p[0] >= from && p[0] <= to) })).filter(l => l.points.length);
  if (!lines.length) return null;
  const values = lines.flatMap(l => l.points.map(p => p[1]));
  // A fixed scale still widens when a value falls outside it.
  const under = Math.floor(Math.min(...values) / step) * step, low = Math.min(min ?? under, under), high = max !== undefined && Math.max(...values) <= max ? max : Math.max(low + step, Math.ceil(Math.max(...values) / step) * step);
  const x = t => LEFT + (t - from) / (to - from) * (W - LEFT - RIGHT), y = v => TOP + (high - v) / (high - low) * (height - TOP - BOTTOM);
  const root = svg("svg", { viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": `${name}: від ${number(Math.min(...values))} до ${number(Math.max(...values))}${unit}` });
  for (const [a, b] of shade) root.append(svg("rect", { x: x(Math.max(a, from)), width: Math.max(1, x(Math.min(b, to)) - x(Math.max(a, from))), y: TOP, height: height - TOP - BOTTOM, class: "asleep" }));
  for (const v of scale ? [low, (low + high) / 2, high] : []) root.append(svg("line", { x1: LEFT, x2: W - RIGHT, y1: y(v), y2: y(v), class: "rule" }), svg("text", { x: LEFT - 5, y: y(v) + 3.5, "text-anchor": "end" }, String(Math.round(v * 10) / 10).replace(".", ",")));
  ticks.forEach(([t, text]) => root.append(svg("text", { x: Math.min(x(t), W - (String(text).length > 2 ? 15 : 12)), y: height - 4, "text-anchor": "middle" }, text)));
  const cursor = svg("line", { y1: TOP, y2: height - BOTTOM, class: "cursor", visibility: "hidden" });
  root.append(cursor);
  for (const line of lines) {
    const color = SOURCE[line.source][1];
    if (bars) {
      const w = Math.min(14, (W - LEFT - RIGHT) / (to - from) - 2), base = height - BOTTOM;
      for (const [t, v] of line.points) root.append(svg("path", { class: "bar", style: `fill:${color}`, d: `M${x(t) - w / 2} ${base}V${y(v) + 3}q0-3 3-3h${w - 6}q3 0 3 3V${base}z` }));
      continue;
    }
    root.append(svg("path", { style: `stroke:${color}`, d: line.points.map((p, i) => `${i && p[0] - line.points[i - 1][0] <= gap ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("") }));
    root.append(line.dot = svg("circle", { r: 4, style: `fill:${color}`, visibility: "hidden" }));
  }
  const value = el("output");
  const show = at => {
    const picked = lines.map(l => [l, l.points.reduce((a, b) => Math.abs(b[0] - (at ?? Infinity)) < Math.abs(a[0] - (at ?? Infinity)) ? b : a, l.points.at(-1))]);
    const main = at === null ? Math.max(...picked.map(([, p]) => p[0])) : picked.reduce((a, b) => Math.abs(b[1][0] - at) < Math.abs(a[1][0] - at) ? b : a)[1][0];
    // A source without data near this moment is left out rather than shown with an old value.
    const near = picked.filter(([, p]) => Math.abs(p[0] - main) <= (gap === Infinity ? 0 : gap));
    value.textContent = `${label(main)}  ${near.map(([l, p]) => `${lines.length > 1 ? `${SOURCE[l.source][0]} ` : ""}${number(p[1])}`).join(" · ")}${unit}`;
    for (const [l, p] of picked) if (l.dot) { l.dot.setAttribute("visibility", at !== null && near.some(n => n[0] === l) ? "visible" : "hidden"); l.dot.setAttribute("cx", x(p[0])); l.dot.setAttribute("cy", y(p[1])); }
    cursor.setAttribute("visibility", at === null ? "hidden" : "visible");
    cursor.setAttribute("x1", x(main)); cursor.setAttribute("x2", x(main));
  };
  root.onpointermove = root.onpointerdown = e => {
    const box = root.getBoundingClientRect();
    show(from + ((e.clientX - box.left) / box.width * W - LEFT) / (W - LEFT - RIGHT) * (to - from));
  };
  root.onpointerleave = () => show(null);
  show(null);
  const legend = lines.length > 1 ? el("p", { className: "legend" }, ...lines.map(l => key(...SOURCE[l.source]))) : null;
  return el("div", {}, el("div", { className: "chartHead" }, el("span", { textContent: name }), value), legend, root);
}

function key(name, color) {
  const mark = el("i");
  mark.style.background = color;
  return el("span", {}, mark, name);
}

export const clock = t => local(t * 1000).time;
const start = day => Date.parse(toUtc(day, "00:00")) / 1000;
const pair = (garmin, whoop) => [{ source: "garmin", points: garmin }, { source: "whoop", points: whoop }];

// Everything about one day. Our WHOOP HRV counts only by method V0_2: the older one is too high.
export async function loadDay(db, day) {
  const [garmin, whoop, night] = await Promise.all([
    db.from("garmin_series_v1").select("day,metric,points").in("day", [shift(day, -1), day]),
    db.from("hl_signal_day_v1").select("day,signal,points").in("day", [shift(day, -1), day]).eq("source", "whoop").in("method", ["MEAN_5M", "HL_HRV_V0_2"]),
    db.from("garmin_morning_night_v1").select("*").eq("night_date", day).maybeSingle(),
  ]);
  const error = garmin.error || whoop.error || night.error;
  if (error) throw new Error(error.message);
  const g = (metric, on = day) => garmin.data.find(x => x.metric === metric && x.day === on)?.points ?? [];
  const w = signal => whoop.data.filter(x => x.signal === signal).sort((a, b) => a.day.localeCompare(b.day)).flatMap(x => x.points);
  return { day, night: night.data, battery: g("body_battery"), pulse: g("heart_rate"), nightPulse: [...g("heart_rate", shift(day, -1)), ...g("heart_rate")], hrv: g("hrv"), oxygen: g("spo2_hourly"), whoopPulse: w("heart_rate"), whoopHrv: w("hrv_rmssd") };
}

export function dayCharts(d, only = "") {
  const from = start(d.day), to = start(shift(d.day, 1));
  const axis = { from, to, ticks: [0, 6, 12, 18, 24].map(h => [from + h * 3600, h]), label: clock, gap: 1800 };
  if (only === "whoop") return [
    plot({ ...axis, name: "Пульс, WHOOP", unit: " уд/хв", lines: pair([], d.whoopPulse) }),
    plot({ ...axis, name: "HRV, WHOOP", unit: " мс", lines: pair([], d.whoopHrv) }),
  ].filter(Boolean);
  return [
    plot({ ...axis, name: "Body Battery", min: 0, max: 100, lines: [{ source: "garmin", points: d.battery }] }),
    plot({ ...axis, name: "Пульс", unit: " уд/хв", lines: pair(d.pulse, d.whoopPulse) }),
  ].filter(Boolean);
}

const STAGES = [["deep_minutes", "глибокий", "#338ced"], ["light_minutes", "легкий", "#00a888"], ["rem_minutes", "REM", "#9887ef"], ["awake_minutes", "без сну", "#d28e05"]];
export const hours = m => m >= 60 ? `${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ""}` : `${m} хв`;
export function nightCharts(d) {
  const n = d.night, out = [];
  if (n?.sleep_minutes) {
    const bar = el("div", { className: "stages", role: "img", ariaLabel: `Сон ${hours(n.sleep_minutes)}` });
    const list = el("p", { className: "legend" });
    for (const [field, name, color] of STAGES) {
      if (!n[field]) continue;
      const part = el("i");
      part.style.cssText = `flex:${n[field]};background:${color}`;
      bar.append(part);
      list.append(key(`${name} ${hours(n[field])}`, color));
    }
    out.push(el("div", {}, el("div", { className: "chartHead" }, el("span", { textContent: "Сон за Garmin" }), el("output", { textContent: hours(n.sleep_minutes) })), bar, list));
    const facts = [["Оцінка сну", n.sleep_score], ["HRV", n.hrv_night, " мс"], ["Пульс спокою", n.resting_heart_rate], ["Стрес уві сні", n.sleep_stress], ["Сатурація", n.night_average, "%"], ["Найнижча", n.night_minimum, "%"]];
    out.push(el("dl", { className: "facts" }, ...facts.filter(f => f[1] !== null).map(([name, v, unit = ""]) => el("div", {}, el("dt", { textContent: name }), el("dd", { textContent: `${Math.round(v)}${unit}` })))));
  }
  const all = [...d.hrv, ...d.oxygen];
  const from = all.length ? Math.min(...all.map(p => p[0])) : start(d.day), to = all.length ? Math.max(...all.map(p => p[0])) : from + 6 * 3600;
  const ticks = [];
  for (let t = start(d.day) - 12 * 3600; t <= to; t += 7200) if (t >= from) ticks.push([t, clock(t)]);
  const axis = { from, to: Math.max(to, from + 3600), ticks, label: clock };
  out.push(plot({ ...axis, name: "HRV уночі", unit: " мс", lines: pair(d.hrv, d.whoopHrv), gap: 1800 }),
    plot({ ...axis, name: "Пульс уночі", unit: " уд/хв", lines: pair(d.nightPulse, d.whoopPulse), gap: 1800 }),
    plot({ ...axis, name: "Сатурація, середня за годину", unit: "%", min: 80, max: 100, lines: [{ source: "garmin", points: d.oxygen }], gap: 5400 }));
  return out.filter(Boolean);
}

export async function trendCharts(db) {
  const first = shift(today(), -29);
  const { data, error } = await db.from("garmin_morning_night_v1").select("night_date,sleep_minutes,hrv_night,resting_heart_rate,night_minimum,sleep_score").gte("night_date", first).order("night_date");
  if (error) throw new Error(error.message);
  if (!data.length) return [];
  const index = day => Math.round((Date.parse(day) - Date.parse(data[0].night_date)) / 86400000), last = index(data.at(-1).night_date);
  const name = i => say(shift(data[0].night_date, i), { day: "numeric", month: "numeric" });
  const every = Math.max(1, Math.ceil((last + 1) / 5)), ticks = [];
  for (let i = last; i >= 0; i -= every) ticks.unshift([i, name(i)]);
  const axis = { from: -0.6, to: last + 0.6, ticks, label: name };
  const points = f => data.map(x => [index(x.night_date), x[f] === null ? null : Number(x[f])]);
  const line = f => [{ source: "garmin", points: points(f) }];
  return [
    plot({ ...axis, name: "Сон, годин", bars: true, min: 0, max: 12, number: v => v.toFixed(1).replace(".", ","), lines: [{ source: "garmin", points: points("sleep_minutes").map(([i, v]) => [i, v === null ? null : v / 60]) }] }),
    plot({ ...axis, name: "HRV за ніч", unit: " мс", lines: line("hrv_night") }),
    plot({ ...axis, name: "Пульс спокою", unit: " уд/хв", lines: line("resting_heart_rate") }),
    plot({ ...axis, name: "Найнижча сатурація", unit: "%", min: 80, max: 100, lines: line("night_minimum") }),
  ].filter(Boolean);
}

// The charts under an answer in the chat.
export async function drawChart(db, box, { day, source }) {
  try {
    const d = await loadDay(db, day), charts = dayCharts(d, source);
    if (!charts.length) { box.textContent = "Для графіка ще немає даних."; return; }
    box.replaceChildren(el("p", { textContent: day === today() ? "Сьогодні" : say(day, { day: "numeric", month: "long" }) }), ...charts);
  } catch (error) {
    box.textContent = `Графік не завантажився: ${error.message}`;
  }
}
