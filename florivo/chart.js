import { el, local, say, today, toUtc } from "./time.js";

// One small chart per curve under each other: the two have different scales.
const CURVES = { body_battery: { name: "Body Battery", unit: "", min: 0, max: 100, color: "var(--sleep)" }, heart_rate: { name: "Пульс", unit: " уд/хв", color: "var(--med)" } };
const W = 340, H = 96, LEFT = 30, RIGHT = 6, TOP = 8, BOTTOM = 18, GAP = 1800;

function svg(tag, attributes, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function curve(points, { name, unit, min, max, color }, start) {
  const values = points.map(p => p[1]);
  const low = min ?? Math.floor(Math.min(...values) / 10) * 10;
  const high = max ?? Math.max(low + 10, Math.ceil(Math.max(...values) / 10) * 10);
  const x = t => LEFT + (t - start) / 86400 * (W - LEFT - RIGHT);
  const y = v => TOP + (high - v) / (high - low) * (H - TOP - BOTTOM);
  const plot = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${name}: від ${Math.min(...values)} до ${Math.max(...values)}, останнє ${values.at(-1)}${unit}` });
  for (const v of [low, (low + high) / 2, high]) plot.append(svg("line", { x1: LEFT, x2: W - RIGHT, y1: y(v), y2: y(v), class: "rule" }), svg("text", { x: LEFT - 5, y: y(v) + 3.5, "text-anchor": "end" }, Math.round(v)));
  for (const h of [0, 6, 12, 18, 24]) plot.append(svg("text", { x: x(start + h * 3600), y: H - 4, "text-anchor": h === 24 ? "end" : "middle" }, h));
  // A pause of more than half an hour is left empty, not joined with a line.
  const d = points.map((p, i) => `${i && p[0] - points[i - 1][0] <= GAP ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("");
  plot.append(svg("path", { d, style: `stroke:${color}` }));
  const line = svg("line", { y1: TOP, y2: H - BOTTOM, class: "cursor", visibility: "hidden" }), dot = svg("circle", { r: 4, style: `fill:${color}`, visibility: "hidden" });
  plot.append(line, dot);
  const value = el("output");
  const show = (p, chosen) => {
    value.textContent = `${local(p[0] * 1000).time}  ${Math.round(p[1])}${unit}`;
    for (const mark of [line, dot]) mark.setAttribute("visibility", chosen ? "visible" : "hidden");
    line.setAttribute("x1", x(p[0])); line.setAttribute("x2", x(p[0]));
    dot.setAttribute("cx", x(p[0])); dot.setAttribute("cy", y(p[1]));
  };
  const last = points.at(-1);
  plot.onpointermove = plot.onpointerdown = e => {
    const box = plot.getBoundingClientRect(), at = start + ((e.clientX - box.left) / box.width * W - LEFT) / (W - LEFT - RIGHT) * 86400;
    show(points.reduce((a, b) => Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a), true);
  };
  plot.onpointerleave = () => show(last, false);
  show(last, false);
  return el("div", {}, el("div", { className: "chartHead" }, el("span", { textContent: name }), value), plot);
}

export async function drawChart(db, box, { day, metrics }) {
  const { data, error } = await db.from("garmin_series_v1").select("metric,points").eq("day", day).in("metric", metrics);
  if (error) { box.textContent = `Графік не завантажився: ${error.message}`; return; }
  const start = Date.parse(toUtc(day, "00:00")) / 1000;
  const found = metrics.filter(m => CURVES[m]).map(m => [m, data.find(x => x.metric === m)?.points ?? []]).filter(([, p]) => p.length > 1);
  if (!found.length) { box.textContent = "Для графіка ще немає даних Garmin."; return; }
  const end = Math.max(...found.map(([, p]) => p.at(-1)[0]));
  box.replaceChildren(el("p", { textContent: `Garmin, ${day === today() ? "сьогодні" : say(day, { day: "numeric", month: "long" })}, дані до ${local(end * 1000).time}` }), ...found.map(([m, p]) => curve(p, CURVES[m], start)));
}
