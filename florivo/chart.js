import { el, local, say, shift, today, toUtc } from "./time.js";

const W = 340, LEFT = 30, RIGHT = 6, TOP = 8, BOTTOM = 18;
const SOURCE = { garmin: ["Garmin", "var(--garmin)"], whoop: ["WHOOP", "var(--whoop)"] };

export function svg(tag, attributes, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

// lines: [{ source, points: [[x, y], ...] }] on one scale. ticks: [[x, text], ...]. A pause longer than gap is left empty.
// shade: [[from, to], ...] is coloured behind the line.
// band is the usual level, marks are moments of hand movement at the foot, steps draws a level for each hour with its number,
// and a line may carry raw points, shown as dots behind it.
// bars draws columns instead of a line. Touching the chart shows the value under the finger.
export function plot({ name, unit = "", lines, from, to, ticks, min, max, step = 10, height = 104, gap = Infinity, bars = false, label, number = Math.round, shade = [], scale = true, band = null, marks = [], steps = 0 }) {
  const inside = p => p[1] !== null && p[0] >= from && p[0] <= to;
  lines = lines.map(l => ({ ...l, points: l.points.filter(inside), raw: (l.raw ?? []).filter(inside) })).filter(l => l.points.length);
  if (!lines.length) return null;
  const values = [...lines.flatMap(l => [...l.points, ...l.raw].map(p => p[1])), ...(band ?? [])];
  // A fixed scale still widens when a value falls outside it.
  const under = Math.floor(Math.min(...values) / step) * step, low = Math.min(min ?? under, under), high = max !== undefined && Math.max(...values) <= max ? max : Math.max(low + step, Math.ceil(Math.max(...values) / step) * step);
  const x = t => LEFT + (t - from) / (to - from) * (W - LEFT - RIGHT), y = v => TOP + (high - v) / (high - low) * (height - TOP - BOTTOM);
  const root = svg("svg", { viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": `${name}: від ${number(Math.min(...values))} до ${number(Math.max(...values))}${unit}` });
  for (const [a, b] of shade) root.append(svg("rect", { x: x(Math.max(a, from)), width: Math.max(1, x(Math.min(b, to)) - x(Math.max(a, from))), y: TOP, height: height - TOP - BOTTOM, class: "asleep" }));
  if (band) root.append(svg("rect", { x: LEFT, width: W - LEFT - RIGHT, y: y(band[1]), height: Math.max(2, y(band[0]) - y(band[1])), class: "usual" }));
  for (const t of marks.filter(t => t >= from && t < to)) root.append(svg("rect", { x: x(t), width: 3, y: height - BOTTOM - 5, height: 5, class: "mark" }));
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
    for (const [t, v] of line.raw) root.append(svg("circle", { cx: x(t), cy: y(v), r: 1.6, class: "raw", style: `fill:${color}` }));
    if (steps) {
      const end = t => x(Math.min(to, t + steps)) - 1;
      root.append(svg("path", { style: `stroke:${color}`, d: line.points.map(([t, v]) => `M${x(t) + 1} ${y(v)}H${Math.max(x(t) + 1, end(t))}`).join("") }));
      for (const [t, v] of line.points) if (end(t) - x(t) > 16) root.append(svg("text", { x: (x(t) + end(t)) / 2, y: y(v) - 5, "text-anchor": "middle" }, number(v)));
    } else root.append(svg("path", { style: `stroke:${color}`, d: line.points.map((p, i) => `${i && p[0] - line.points[i - 1][0] <= gap ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("") }));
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
  const legend = lines.length > 1 || band ? el("p", { className: "legend" }, ...lines.map(l => key(...SOURCE[l.source])), band ? key("звичний рівень", "var(--usual)") : null) : null;
  return el("div", {}, el("div", { className: "chartHead" }, el("span", { textContent: name }), value), legend, root);
}

export function key(name, color) {
  const mark = el("i");
  mark.style.background = color;
  return el("span", {}, mark, name);
}

export const clock = t => local(t * 1000).time;
export const start = day => Date.parse(toUtc(day, "00:00")) / 1000;
export const pair = (garmin, whoop) => [{ source: "garmin", points: garmin }, { source: "whoop", points: whoop }];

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
  // Hourly oxygen of the evening before belongs to the same night.
  return { day, night: night.data, battery: g("body_battery"), pulse: g("heart_rate"), nightPulse: [...g("heart_rate", shift(day, -1)), ...g("heart_rate")], hrv: [...g("hrv", shift(day, -1)), ...g("hrv")], oxygen: [...g("spo2_hourly", shift(day, -1)), ...g("spo2_hourly")], whoopPulse: w("heart_rate"), whoopHrv: w("hrv_rmssd") };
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

export const hours = m => m >= 60 ? `${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ""}` : `${m} хв`;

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
