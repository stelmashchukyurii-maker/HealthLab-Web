import { clock, hours, loadDay, pair, plot, start } from "./chart.js";
import { STILL, loadPulse, median } from "./dayPulse.js";
import { tense } from "./tense.js";
import { el, say, shift, today } from "./time.js";

// The screens «Ніч», «День» and «Місяць», each in two ways. Simple: a conclusion in words and large numbers beside their
// usual level. Detailed: one time axis where buttons choose the signal.

const NIGHT = "night_date,sleep_minutes,deep_minutes,light_minutes,rem_minutes,awake_minutes,hrv_night,resting_heart_rate,night_average,night_minimum";
const num = v => v === null || v === undefined ? null : Number(v);
const fetched = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const quantile = (v, p) => { const s = [...v].sort((a, b) => a - b), k = (s.length - 1) * p, i = Math.floor(k); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (k - i); };

// The usual level is the middle half of the last 30 nights. Outside it a value is "трохи" off, outside the middle 80 % clearly off.
const values = (nights, field) => nights.map(n => num(n[field])).filter(v => v !== null);
const usual = (nights, field) => { const v = values(nights, field); return v.length < 7 ? null : [0.1, 0.25, 0.75, 0.9].map(p => Math.round(quantile(v, p))); };
const off = (v, u) => v === null || !u ? 0 : v < u[0] ? -2 : v < u[1] ? -1 : v > u[3] ? 2 : v > u[2] ? 1 : 0;

const METRICS = [
  { field: "hrv_night", name: "HRV", tile: "HRV уночі", unit: " мс", good: 1, words: ["HRV % нижче", "HRV % вище"] },
  { field: "resting_heart_rate", name: "пульс спокою", tile: "Пульс спокою", unit: "", good: -1, words: ["пульс спокою % нижчий", "пульс спокою % вищий"] },
  { field: "night_average", name: "середній кисень", tile: "Кисень, середній", unit: "%", good: 1, words: ["середній кисень % нижчий", "середній кисень % вищий"] },
  // The minimum is often one stray measurement, so it is shown but judged by nobody.
  { field: "night_minimum", name: "найнижчий кисень", tile: "Кисень, найнижчий", unit: "%", good: 1, single: true },
];

// The shares of sleep that Garmin itself calls ideal. Its answer gives the same percentages for every night. Time awake has none.
const PHASES = [
  ["rem_minutes", "REM", "#9887ef", 21, 31],
  ["deep_minutes", "Глибокий", "#338ced", 16, 33],
  ["light_minutes", "Легкий", "#00a888", 30, 64],
  ["awake_minutes", "Без сну", "#d28e05"],
];
const ENOUGH = 460;
const capital = t => t[0].toUpperCase() + t.slice(1);
const list = a => a.length > 1 ? `${a.slice(0, -1).join(", ")} і ${a.at(-1)}` : a[0];

const verdict = (title, ...notes) => el("div", { className: "verdict" }, el("h3", { textContent: title }), ...notes.filter(Boolean).map(textContent => el("p", { textContent })));
const note = textContent => el("p", { className: "none", textContent });
function tile(name, value, unit, state, text, warn) {
  return el("li", { className: warn ? "off" : "" }, name, el("strong", {}, String(value), el("small", { textContent: unit })), state ? el("b", { textContent: state }) : null, text ? el("span", { textContent: text }) : null);
}
const STATE = { "-2": "нижче, ніж завжди", "-1": "трохи нижче", 0: "як завжди", 1: "трохи вище", 2: "вище, ніж завжди" };
const range = u => u[1] === u[2] ? `звично ${u[1]}` : `звично ${u[1]}–${u[2]}`;
const metricTile = (m, v, u) => m.single ? tile(m.tile, Math.round(v), m.unit, "", "часто це один замір") : tile(m.tile, Math.round(v), m.unit, u ? STATE[off(v, u)] : "", u ? range(u) : "", off(v, u) * m.good === -2);

function phases(n) {
  return el("ul", { className: "phases" }, ...PHASES.filter(([field]) => num(n[field]) !== null).map(([field, name, color, low, high]) => {
    const minutes = num(n[field]), share = minutes / n.sleep_minutes * 100, ideal = low && [low, high].map(p => hours(Math.round(n.sleep_minutes * p / 100)));
    const mark = el("i"), fill = el("i"), frame = low ? el("u") : null;
    mark.style.background = color;
    fill.style.cssText = `width:${Math.min(100, share)}%;background:${color}`;
    if (frame) frame.style.cssText = `left:${low}%;width:${high - low}%`;
    const state = !low ? "" : Math.round(share) < low ? "замало" : Math.round(share) > high ? "забагато" : "якраз";
    return el("li", { className: low && Math.round(share) < low / 2 ? "off" : "" }, el("strong", {}, mark, name), el("span", { textContent: low ? `${Math.round(share)}%` : "" }), el("b", { textContent: hours(minutes) }),
      el("div", { className: "track", ariaHidden: "true" }, fill, frame), low ? el("small", { textContent: `${state}, ідеально ${ideal[0]} – ${ideal[1]}` }) : null);
  }));
}

function simpleNight(n, past, sleep, battery) {
  const out = [], far = [], near = [], same = [];
  const add = (field, name, words, v) => {
    const u = usual(past, field), o = off(v, u);
    if (v === null || !u) return;
    if (Math.abs(o) === 2) far.push(words[o > 0 ? 1 : 0].replace("% ", ""));
    else if (o) near.push(words[o > 0 ? 1 : 0].replace("%", "трохи"));
    else same.push(name);
  };
  if (n?.sleep_minutes) {
    const deep = num(n.deep_minutes);
    add("sleep_minutes", "тривалість сну", ["сон % коротший", "сон % довший"], n.sleep_minutes);
    if (deep !== null && deep / n.sleep_minutes < 0.08) far.unshift(deep ? `глибокого сну лише ${hours(deep)}` : "глибокого сну не було");
  }
  for (const m of METRICS) if (!m.single) add(m.field, m.name, m.words, num(n?.[m.field]));
  // With no Garmin night yet there is only the length of sleep from WHOOP.
  if (!n?.sleep_minutes) out.push(verdict(sleep ? `Спали близько ${hours(Math.round((sleep[1] - sleep[0]) / 300) * 5)}` : "Сну за цю ніч ще немає", sleep && `WHOOP: з ${clock(sleep[0])} до ${clock(sleep[1])}.`, "Garmin ще не прислав сну за цю ніч: етапи, HRV і кисень з’являться після синхронізації Garmin Connect."));
  else out.push(verdict(far.length ? capital(list(far.slice(0, 2))) : near.length ? "Ніч майже як завжди" : "Ніч як завжди",
    near.length + far.length > 2 || near.length ? `Порівняно зі звичним: ${list([...far.slice(2), ...near])}.` : "", same.length && `Як завжди: ${list(same)}.`));
  if (n?.sleep_minutes) {
    const u = usual(past, "sleep_minutes");
    out.push(el("div", {}, el("div", { className: "chartHead" }, el("span", { textContent: "Сон за Garmin" }), el("output", { textContent: hours(n.sleep_minutes) })),
      el("p", { textContent: [u && `звично ${hours(u[1])} – ${hours(u[2])}`, `ідеально від ${hours(ENOUGH)}`].filter(Boolean).join(", ") })), phases(n));
  }
  const tiles = METRICS.filter(m => num(n?.[m.field]) !== null).map(m => metricTile(m, num(n[m.field]), usual(past, m.field)));
  const charge = sleep && battery.filter(p => p[0] >= sleep[0] && p[0] <= sleep[1] + 3600);
  if (charge?.length) tiles.push(tile("Body Battery на ранок", Math.max(...charge.map(p => p[1])), "", "", `спочатку було ${charge[0][1]}`));
  if (tiles.length) out.push(el("ul", { className: "tiles" }, ...tiles));
  if (n?.sleep_minutes) out.push(note("Біла рамка: скільки етапу має бути для ідеальної ночі, за мірками Garmin. «Звично»: середина ваших останніх 30 ночей."));
  return out;
}

const smooth = (points, width) => points.map(([t]) => [t, median(points.filter(p => Math.abs(p[0] - t) <= width).map(p => p[1]))]);
// The choice of signal and of single measurements stays while the app is open.
const chosen = {};
let dots = false;

// signals: { id: { name, draw(), facts: [[name, value], ...] } }
function axis(screen, signals, hasDots) {
  const ids = Object.keys(signals).filter(id => signals[id]);
  if (!ids.length) return [];
  const box = el("div"), chips = el("div", { className: "chips", role: "group", ariaLabel: "Що показати" });
  const show = () => {
    const id = ids.includes(chosen[screen]) ? chosen[screen] : ids[0], s = signals[id];
    chips.replaceChildren(...ids.map(i => el("button", { textContent: signals[i].name, ariaPressed: String(i === id), onclick: () => { chosen[screen] = i; show(); } })));
    box.replaceChildren(s.draw() ?? note("За цей час даних немає."), el("dl", { className: "facts" }, ...s.facts.filter(f => f[1] !== null).map(([a, b]) => el("div", {}, el("dt", { textContent: a }), el("dd", { textContent: b })))),
      ...(s.dots ? [el("button", { className: "plain", textContent: dots ? "Сховати окремі заміри" : "Показати кожен замір", ariaPressed: String(dots), onclick: () => { dots = !dots; show(); } })] : []));
  };
  show();
  return [chips, box];
}
const mean = p => p.length ? Math.round(p.reduce((a, x) => a + x[1], 0) / p.length) : null;
const withUnit = (v, unit) => v === null ? null : `${Math.round(v)}${unit}`;
const lowest = p => p.length ? p.reduce((a, b) => b[1] < a[1] ? b : a) : null;
const at = (p, unit = "") => p && `${Math.round(p[1])}${unit} о ${clock(p[0])}`;
const ticksFor = (from, to) => {
  const every = [1, 2, 3, 4, 6].find(n => (to - from) / 3600 / n <= 6) ?? 6, out = [];
  for (let t = Math.ceil(from / 3600) * 3600; t <= to; t += 3600) if (Number(clock(t).slice(0, 2)) % every === 0) out.push([t, clock(t)]);
  return out;
};

export async function nightView(db, day, simple) {
  const [d, past, slept, pulse] = await Promise.all([
    loadDay(db, day),
    db.from("garmin_morning_night_v1").select(NIGHT).gte("night_date", shift(day, -30)).lt("night_date", day).order("night_date").then(fetched),
    db.from("hl_sleep_v1").select("night_date,sleeps,data_until").in("night_date", [day]).then(fetched),
    simple ? [] : loadPulse(db, day),
  ]);
  const n = d.night, sleeps = slept.flatMap(r => r.sleeps), main = sleeps.reduce((a, b) => !a || b[1] - b[0] > a[1] - a[0] ? b : a, null);
  const something = main || n && Object.keys(n).some(k => /^(sleep_minutes|hrv_night|night_)/.test(k) && k !== "night_date" && n[k] !== null);
  if (simple) return something ? simpleNight(n, past, main, [...d.battery]) : [];
  // The axis covers the longest sleep with any other sleep up to 3 hours from it. Without WHOOP it follows Garmin's HRV, kept only at night.
  let from, to;
  if (main) {
    [from, to] = main;
    for (const s of [...sleeps].reverse()) if (s[1] <= from && from - s[1] < 10800) from = s[0];
    for (const s of sleeps) if (s[0] >= to && s[0] - to < 10800) to = s[1];
  } else {
    const t = d.hrv.map(p => p[0]).filter(t => t > start(day) - 6 * 3600 && t < start(day) + 12 * 3600);
    if (!t.length) return [];
    from = Math.min(...t); to = Math.max(...t);
  }
  const inside = p => p.filter(x => x[0] >= from && x[0] <= to);
  const moves = pulse.filter(r => r.signal === "movement").flatMap(r => r.points).filter(p => p[1] >= 0.002).map(p => p[0]);
  const base = { from: from - 1800, to: to + 1800, ticks: ticksFor(from - 1800, to + 1800), label: clock, gap: 1200, height: 210, shade: sleeps.filter(s => s[1] > from - 1800 && s[0] < to + 1800), marks: moves };
  const u = f => usual(past, f), raw = p => dots ? p : [], band = f => u(f)?.slice(1, 3) ?? null;
  const lines = (g, w) => pair(g, w).map((l, i) => ({ ...l, raw: raw([g.source, w.source][i] ?? []) }));
  const soft = (p, width) => Object.assign(smooth(p, width), { source: p });
  const say1 = (v, unit = "") => withUnit(num(v), unit);
  const signals = {
    hrv: inside([...d.hrv, ...d.whoopHrv]).length && { name: "HRV", dots: true, draw: () => plot({ ...base, name: "HRV", unit: " мс", band: band("hrv_night"), lines: lines(soft(d.hrv, 900), soft(d.whoopHrv, 900)) }),
      facts: [["Garmin за ніч", say1(n?.hrv_night, " мс")], ["WHOOP, середнє", withUnit(mean(inside(d.whoopHrv)), " мс")], ["Звично, Garmin", u("hrv_night") && `${u("hrv_night")[1]}–${u("hrv_night")[2]} мс`]] },
    pulse: inside([...d.nightPulse, ...d.whoopPulse]).length && { name: "Пульс", dots: true, draw: () => plot({ ...base, name: "Пульс", unit: " уд/хв", lines: lines(soft(d.nightPulse, 300), d.whoopPulse) }),
      facts: [["Garmin, середній", withUnit(mean(inside(d.nightPulse)), "")], ["WHOOP, середній", withUnit(mean(inside(d.whoopPulse)), "")], ["Пульс спокою", say1(n?.resting_heart_rate)], ["Найнижчий", at(lowest(inside(d.nightPulse)) ?? lowest(inside(d.whoopPulse)))]] },
    oxygen: inside(d.oxygen).length && { name: "Кисень", draw: () => plot({ ...base, name: "Кисень, щогодини", unit: "%", min: 90, max: 100, steps: 3600, gap: 3600, lines: [{ source: "garmin", points: d.oxygen }] }),
      facts: [["Середній", say1(n?.night_average, "%")], ["Найнижчий", say1(n?.night_minimum, "%")], ["Звично, середній", u("night_average") && `${u("night_average")[1]}–${u("night_average")[2]}%`]] },
    battery: inside(d.battery).length && { name: "Заряд", draw: () => plot({ ...base, name: "Body Battery", min: 0, max: 100, lines: [{ source: "garmin", points: d.battery }] }),
      facts: [["На початку", withUnit(inside(d.battery)[0][1], "")], ["Під кінець", withUnit(inside(d.battery).at(-1)[1], "")]] },
  };
  return [...axis("night", signals), note(`${sleeps.length ? "Синє тло: сон за WHOOP. " : ""}${moves.length ? "Риски внизу: рука рухалась. " : ""}Лінії згладжені. Годин для етапів сну Garmin нам не передає, тому на осі їх немає.`)];
}

export async function dayView(db, day, simple) {
  const [d, rows, slept] = await Promise.all([loadDay(db, day), loadPulse(db, day), db.from("hl_sleep_v1").select("night_date,sleeps,data_until").in("night_date", [day, shift(day, 1)]).then(fetched)]);
  const from = start(day), to = start(shift(day, 1)), isToday = day === today();
  const here = p => p.filter(x => x[0] >= from && x[0] < to), pulse = here(d.pulse).length ? here(d.pulse) : here(d.whoopPulse), battery = here(d.battery);
  const move = here(rows.filter(r => r.signal === "movement").flatMap(r => r.points)), stretches = tense(rows, day);
  if (!pulse.length && !battery.length) return [];
  if (simple) {
    const top = battery.length ? battery.reduce((a, b) => b[1] > a[1] ? b : a) : null, last = battery.at(-1), high = pulse.length ? pulse.reduce((a, b) => b[1] > a[1] ? b : a) : null;
    const tenseFor = stretches.reduce((a, s) => a + s.minutes, 0), moved = move.filter(p => p[1] >= STILL).length * 5;
    const calm = rows.length ? stretches.length ? `Напружених відрізків: ${stretches.length}, разом ${hours(tenseFor)}` : isToday ? "Напружених відрізків поки не було" : "Напружених відрізків не було" : "День за даними Garmin";
    return [verdict(calm, ...stretches.map(s => s.time).slice(0, 4).join(", ") ? [`Коли: ${stretches.map(s => s.time).slice(0, 4).join(", ")}.`] : []),
      el("ul", { className: "tiles" }, ...[
        last && tile(isToday ? "Body Battery зараз" : "Body Battery наприкінці", last[1], "", "", `найвище ${at(top)}`),
        pulse.length && tile(isToday ? "Пульс зараз" : "Пульс за день", isToday ? Math.round(pulse.at(-1)[1]) : mean(pulse), "", "", isToday ? `о ${clock(pulse.at(-1)[0])}` : "середній за добу"),
        high && tile("Найвищий пульс", Math.round(high[1]), "", "", `о ${clock(high[0])}`),
        move.length && tile("Рука в русі", hours(moved), "", "", isToday ? `до ${clock(move.at(-1)[0] + 300)}` : "за добу"),
      ].filter(Boolean)), note("Напружений відрізок: рука в спокої, а пульс значно вищий, ніж уночі.")];
  }
  const base = { from, to, ticks: [0, 6, 12, 18, 24].map(h => [from + h * 3600, h]), label: clock, gap: 1800, height: 210, shade: slept.flatMap(r => r.sleeps).filter(s => s[1] > from && s[0] < to) };
  const line = (g, w) => pair(g, w);
  return [...axis("day", {
    pulse: pulse.length && { name: "Пульс", draw: () => plot({ ...base, name: "Пульс", unit: " уд/хв", lines: line(smooth(here(d.pulse), 300), here(d.whoopPulse)) }), facts: [["Найнижчий", at(lowest(pulse))], ["Найвищий", at(pulse.reduce((a, b) => b[1] > a[1] ? b : a))], ["Середній", withUnit(mean(pulse), "")]] },
    battery: battery.length && { name: "Заряд", draw: () => plot({ ...base, name: "Body Battery", min: 0, max: 100, lines: [{ source: "garmin", points: battery }] }), facts: [["Найвище", at(battery.reduce((a, b) => b[1] > a[1] ? b : a))], ["Найнижче", at(lowest(battery))], ["Останнє", withUnit(battery.at(-1)[1], "")]] },
    hrv: here(d.whoopHrv).length && { name: "HRV", dots: true, draw: () => plot({ ...base, name: "HRV, WHOOP", unit: " мс", gap: 1200, lines: [{ source: "whoop", points: smooth(here(d.whoopHrv), 900), raw: dots ? here(d.whoopHrv) : [] }] }), facts: [["Середнє", withUnit(mean(here(d.whoopHrv)), " мс")]] },
  }), note(`Синє тло: сон за WHOOP.${here(d.whoopHrv).length ? " HRV є лише там, де рука була в спокої." : ""}`)];
}

const TREND = [
  { field: "sleep_minutes", chip: "Сон", name: "Сон, годин", tile: "Сон", good: 1, bars: true, min: 0, max: 12, by: 60, say: hours },
  { field: "hrv_night", chip: "HRV", name: "HRV за ніч", tile: "HRV уночі", unit: " мс", good: 1 },
  { field: "resting_heart_rate", chip: "Пульс", name: "Пульс спокою", tile: "Пульс спокою", unit: " уд/хв", good: -1, step: 5 },
  { field: "night_average", chip: "Кисень", name: "Середній кисень за ніч", tile: "Середній кисень", unit: "%", good: 1, min: 90, max: 100 },
  { field: "deep_minutes", chip: "Глибокий", name: "Глибокий сон, хвилин", tile: "Глибокий сон", good: 1, min: 0, step: 20, say: hours },
];

export async function trendView(db, _day, simple) {
  const data = fetched(await db.from("garmin_morning_night_v1").select(NIGHT).gte("night_date", shift(today(), -29)).order("night_date"));
  if (!data.length) return [];
  if (simple) {
    const border = shift(today(), -6), week = data.filter(n => n.night_date >= border), before = data.filter(n => n.night_date < border);
    const better = [], worse = [], tiles = [];
    for (const t of TREND) {
      const now = values(week, t.field), old = values(before, t.field), u = usual(before, t.field);
      if (now.length < 3 || !u) continue;
      const a = median(now), b = median(old), o = a < u[1] ? -1 : a > u[2] ? 1 : 0, text = v => t.say ? t.say(Math.round(v)) : Math.round(v);
      if (o) (o * t.good > 0 ? better : worse).push(t.tile.replace(/^(?!HRV)./, c => c.toLowerCase()));
      tiles.push(tile(t.tile, text(a), t.say ? "" : t.unit.trim() === "уд/хв" ? "" : t.unit, o ? t.say ? o > 0 ? "більше, ніж раніше" : "менше, ніж раніше" : o > 0 ? "вище, ніж раніше" : "нижче, ніж раніше" : "як раніше", `раніше ${text(b)}`, o * t.good < 0));
    }
    if (!tiles.length) return [note("Для порівняння треба хоча б 7 попередніх ночей.")];
    return [verdict(worse.length ? `Гірше, ніж раніше: ${list(worse)}` : better.length ? `Краще, ніж раніше: ${list(better)}` : "Останній тиждень як завжди", worse.length && better.length ? `Краще: ${list(better)}.` : ""),
      el("ul", { className: "tiles" }, ...tiles), note("Типова ніч останніх 7 днів поруч із типовою ніччю трьох попередніх тижнів. За Garmin.")];
  }
  const first = data[0].night_date, index = d => Math.round((Date.parse(d) - Date.parse(first)) / 86400000), last = index(data.at(-1).night_date);
  const name = i => say(shift(first, i), { day: "numeric", month: "numeric" }), every = Math.max(1, Math.ceil((last + 1) / 5)), ticks = [];
  for (let i = last; i >= 0; i -= every) ticks.unshift([i, name(i)]);
  return [...axis("trend", Object.fromEntries(TREND.map(t => {
    const points = data.map(x => [index(x.night_date), num(x[t.field]) === null ? null : num(x[t.field]) / (t.by ?? 1)]), known = points.filter(p => p[1] !== null), u = usual(data, t.field), text = v => t.say ? t.say(Math.round(v * (t.by ?? 1))) : `${Math.round(v)}${t.unit}`;
    return [t.field, known.length && { name: t.chip, draw: () => plot({ from: -0.6, to: last + 0.6, ticks, label: name, height: 210, name: t.name, unit: t.unit, bars: t.bars, min: t.min, max: t.max, step: t.step, band: u?.slice(1, 3).map(v => v / (t.by ?? 1)), number: t.by ? v => v.toFixed(1).replace(".", ",") : undefined, lines: [{ source: "garmin", points }] }),
      facts: [["Типово", text(median(known.map(p => p[1])))], ["Найменше", `${text(lowest(known)[1])}, ${name(lowest(known)[0])}`], ["Найбільше", (p => `${text(p[1])}, ${name(p[0])}`)(known.reduce((a, b) => b[1] > a[1] ? b : a))]] }];
  })))];
}
