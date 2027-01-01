import { clock, hours, loadDay, pair, plot, start, svg } from "./chart.js";
import { STILL, loadPulse, median } from "./dayPulse.js";
import { tense } from "./tense.js";
import { el, say, shift, today } from "./time.js";

// The screens «Ніч», «День» and «Місяць», each in two ways. Simple: a conclusion in words and large numbers beside their
// usual level. Detailed: one time axis where buttons choose the signal.

const NIGHT = "night_date,sleep_score,sleep_minutes,deep_minutes,light_minutes,rem_minutes,awake_minutes,hrv_night,resting_heart_rate,night_average,night_minimum";
const num = v => v === null || v === undefined ? null : Number(v);
const fetched = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const quantile = (v, p) => { const s = [...v].sort((a, b) => a - b), k = (s.length - 1) * p, i = Math.floor(k); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (k - i); };

// The usual level is the middle half of the last 30 nights. Outside it a value is "трохи" off, outside the middle 80 % clearly off.
const values = (nights, field) => nights.map(n => num(n[field])).filter(v => v !== null);
const usual = (nights, field) => { const v = values(nights, field); return v.length < 7 ? null : [0.1, 0.25, 0.75, 0.9].map(p => Math.round(quantile(v, p))); };
const off = (v, u) => v === null || !u ? 0 : v < u[0] ? -2 : v < u[1] ? -1 : v > u[3] ? 2 : v > u[2] ? 1 : 0;

// What the simple screens show, in the words of a newcomer. good: 1 when more is better, -1 when less is, 0 when neither.
// "words" make the sentence at the top: % is the place for "трохи".
const MEASURES = {
  sleep_score: { name: "Оцінка сну", good: 1, step: 20, min: 0, max: 100, about: "Garmin оцінює ніч від 0 до 100: скільки ви спали, які були фази і наскільки спокійно." },
  sleep_minutes: { name: "Тривалість сну", good: 1, say: hours, by: 60, min: 0, step: 2, words: ["сон % коротший", "сон % довший"], about: "Скільки ви справді спали, без пробуджень." },
  rem_minutes: { name: "REM", good: 1, say: hours, color: "#9887ef", about: "Фаза сновидінь, важлива для пам’яті та емоцій. Її більше під ранок, тому короткий сон забирає її першою." },
  deep_minutes: { name: "Глибокий", good: 1, say: hours, color: "#338ced", about: "Фаза, у якій тіло відновлюється найбільше. Переважно буває в першій половині ночі." },
  light_minutes: { name: "Легкий", good: 0, say: hours, color: "#00a888", about: "Займає найбільшу частину ночі. Коли його забагато, бракує глибокого сну або REM." },
  awake_minutes: { name: "Без сну", good: -1, say: hours, color: "#d28e05", about: "Пробудження серед ночі. Короткі бувають у кожного." },
  hrv_night: { name: "HRV", good: 1, unit: " мс", words: ["HRV % нижче", "HRV % вище"], about: "Наскільки різняться проміжки між ударами серця. Порівнюйте лише зі своїм звичним: вище зазвичай означає кращий відпочинок." },
  resting_heart_rate: { name: "Пульс спокою", good: -1, step: 5, words: ["пульс спокою % нижчий", "пульс спокою % вищий"], about: "Ударів за хвилину, коли ви відпочиваєте. Нижчий за звичний зазвичай означає кращий відпочинок." },
  night_average: { name: "Кисень", good: 1, unit: "%", min: 90, max: 100, words: ["кисень % нижчий", "кисень % вищий"], about: "Середній кисень у крові за ніч, за оцінкою годинника. Одиничні падіння часто є помилкою заміру." },
};

// The shares of sleep that Garmin itself calls ideal. Its answer gives the same percentages for every night. Time awake has none.
const IDEAL = { rem_minutes: [21, 31], deep_minutes: [16, 33], light_minutes: [30, 64] };
const ENOUGH = 460;
// Our own score of a phase: 100 inside the ideal, falling to 0 at none of it or at nothing but it.
// Time awake has no ideal, so its score is the part of the night that was slept.
function phaseScore(field, n) {
  const minutes = num(n[field]), ideal = IDEAL[field];
  if (!ideal) return Math.round(n.sleep_minutes / (n.sleep_minutes + minutes) * 100);
  const share = Math.round(minutes / n.sleep_minutes * 100), [low, high] = ideal;
  return Math.round(share < low ? share / low * 100 : share > high ? (100 - share) / (100 - high) * 100 : 100);
}

// A moon lit by the score: exactly that part of its disc is bright. At 100 it is the sun.
function moon(score, size) {
  const f = Math.max(0, Math.min(100, score)) / 100, root = svg("svg", { viewBox: "-50 -50 100 100", width: size, height: size, class: "moon", "aria-hidden": "true" });
  if (f === 1) {
    for (let i = 0; i < 12; i++) root.append(svg("line", { x1: 0, y1: -38, x2: 0, y2: -47, class: "ray", transform: `rotate(${i * 30})` }));
    root.append(svg("circle", { r: 31, class: "sun" }));
    return root;
  }
  root.append(svg("circle", { r: 46, class: "dark" }));
  if (f) root.append(svg("path", { class: "lit", d: `M0 -46A46 46 0 0 1 0 46A${Math.abs(2 * f - 1) * 46} 46 0 0 ${f > 0.5 ? 1 : 0} 0 -46Z` }));
  return root;
}
const capital = t => t[0].toUpperCase() + t.slice(1);
const list = a => a.length > 1 ? `${a.slice(0, -1).join(", ")} і ${a.at(-1)}` : a[0];

const verdict = (title, ...notes) => el("div", { className: "verdict" }, el("h3", { textContent: title }), ...notes.filter(Boolean).map(textContent => el("p", { textContent })));
const note = textContent => el("p", { className: "none", textContent });
function tile(name, value, unit, state, text, warn) {
  return el("li", { className: warn ? "off" : "" }, name, el("strong", {}, String(value), el("small", { textContent: unit })), state ? el("b", { textContent: state }) : null, text ? el("span", { textContent: text }) : null);
}
// The arrow points where the number went, its colour says whether that is good. Grey: neither good nor bad. "=": the same number; a dash would read as a minus.
function arrow(moved, better) {
  const way = Math.sign(moved), icon = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  icon.append(svg("path", { d: way ? way > 0 ? "M12 20V4M5 11l7-7 7 7" : "M12 4v16M5 13l7 7 7-7" : "M5 9h14M5 16h14" }));
  return el("span", { className: `arrow ${!way || !better ? "" : better > 0 ? "good" : "bad"}`, role: "img", ariaLabel: way ? `${way > 0 ? "більше" : "менше"}${better ? better > 0 ? ", це на краще" : ", це на гірше" : ""}` : "без змін" }, icon);
}
const ARROWS = "Зелена стрілка: стало краще. Червона: стало гірше. Знак «=»: число те саме.";
const text = (m, v) => m.say ? m.say(Math.round(v)) : `${Math.round(v)}${m.unit ?? ""}`;
const small = name => /^(HRV|REM)/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
// Garmin's own steps for the score.
const grade = v => v >= 90 ? "відмінно" : v >= 80 ? "добре" : v >= 60 ? "посередньо" : "погано";

// An arrow from one value to another. "total" is the sleep that a phase is a share of.
// More of a phase is good up to its ideal. Light sleep is good only inside it, so a change within it is neither.
function change(field, before, v, total) {
  const m = MEASURES[field], ideal = IDEAL[field];
  if (before === null || before === undefined) return null;
  const way = text(m, before) === text(m, v) ? 0 : Math.sign(v - before), share = ideal ? Math.round(v / total * 100) : 0;
  return arrow(way, way * (!ideal ? m.good : share > ideal[1] ? -1 : share < ideal[0] ? 1 : m.good));
}

// The last 7 nights against the ones before them: -1 worse, 1 better, 0 as usual, null when there are too few nights.
function week(nights, day, field) {
  const border = shift(day, -6), now = values(nights.filter(n => n.night_date >= border), field), u = usual(nights.filter(n => n.night_date < border), field);
  if (now.length < 3 || !u) return null;
  const typical = median(now), better = (typical < u[1] ? -1 : typical > u[2] ? 1 : 0) * MEASURES[field].good;
  return { typical, before: median(values(nights.filter(n => n.night_date < border), field)), better };
}

// One number opened by a touch: this night, 7 and 30 nights, a word on the direction, and what the number means.
function detail(nights, day, field) {
  const m = MEASURES[field], own = nights.find(n => n.night_date === day), w = week(nights, day, field), month = values(nights, field);
  const facts = [["Ця ніч", num(own?.[field])], ["7 днів", median(values(nights.filter(n => n.night_date >= shift(day, -6)), field))], ["30 днів", median(month)]].filter(f => f[1] !== null);
  const scored = !m.color ? "" : IDEAL[field] ? "Бал фази рахуємо самі: 100, коли вона в ідеальних межах Garmin, і тим менше, чим далі від них." : "Бал рахуємо самі: яку частину ночі ви справді спали.";
  const first = shift(day, -29), index = d => Math.round((Date.parse(d) - Date.parse(first)) / 86400000), name = i => say(shift(first, i), { day: "numeric", month: "numeric" }), by = m.by ?? 1;
  const since = nights.find(n => num(n[field]) !== null)?.night_date ?? first;
  const chart = month.length > 2 && plot({ name: `30 днів${m.by ? ", годин" : m.color ? ", хвилин" : ""}`, from: -0.6, to: 29.6, ticks: [2, 11, 20, 29].map(i => [i, name(i)]), label: name, height: 120, bars: m.min === 0 || Boolean(m.color), min: m.color ? 0 : m.min, max: m.max, step: m.color ? 60 : m.step,
    number: v => text(m, v * by), lines: [{ source: "garmin", points: nights.map(n => [index(n.night_date), num(n[field]) === null ? null : num(n[field]) / by]) }] });
  return el("div", { className: "detail" }, el("dl", { className: "facts" }, ...facts.map(([a, v]) => el("div", {}, el("dt", {}, a, a === "7 днів" && w ? change(field, w.before, w.typical, median(values(nights.filter(n => n.night_date >= shift(day, -6)), "sleep_minutes"))) : null), el("dd", { textContent: text(m, v) })))),
    w ? null : el("p", { textContent: "Для порівняння ще замало ночей." }), chart || null, since > first ? el("p", { textContent: `Дані є від ${say(since, { day: "numeric", month: "long" })}.` }) : null, el("p", { textContent: m.about }), scored ? el("p", { textContent: scored }) : null);
}

// A row is a button; one is open at a time, and it stays open when the day changes.
let opened = "";
// Lists drawn into the same "group" share the one open row.
function rows(nights, day, list, group = []) {
  const box = el("ul", { className: "rows" });
  const show = () => box.replaceChildren(...list.map(r => el("li", {},
    el("button", { type: "button", className: r.hero ? "hero" : "", ariaExpanded: String(opened === r.field), onclick: () => { opened = opened === r.field ? "" : r.field; group.forEach(f => f()); box.querySelector('[aria-expanded="true"]')?.focus({ preventScroll: true }); } },
      ...(r.hero ? [moon(r.score, 112), el("span", {}, el("strong", { textContent: r.name }), el("b", {}, r.value, el("small", { textContent: " зі 100" })), el("small", {}, r.note, r.arrow))] : [
        el("strong", {}, r.color ? Object.assign(el("i"), { style: `background:${r.color}` }) : null, r.name, r.length ? el("em", {}, r.arrow ?? null, r.length) : null),
        el("b", {}, r.length ? moon(r.score, 20) : r.arrow ?? null, r.value), r.track ?? null, el("small", { textContent: r.note })])),
    opened === r.field ? detail(nights, day, r.field) : null)));
  group.push(show);
  show();
  return box;
}

function track(field, share) {
  const [low, high] = IDEAL[field] ?? [], fill = el("i"), frame = low ? el("u") : null;
  fill.style.cssText = `width:${Math.min(100, share)}%;background:${MEASURES[field].color}`;
  if (frame) frame.style.cssText = `left:${low}%;width:${high - low}%`;
  return el("span", { className: "track", ariaHidden: "true" }, fill, frame);
}

function simpleNight(n, past, sleep, day) {
  if (!n?.sleep_minutes) return [verdict(sleep ? `Спали близько ${hours(Math.round((sleep[1] - sleep[0]) / 300) * 5)}` : "Сну за цю ніч ще немає", sleep && `WHOOP: з ${clock(sleep[0])} до ${clock(sleep[1])}.`, "Garmin ще не прислав сну за цю ніч: оцінка й фази з’являться після синхронізації Garmin Connect.")];
  const nights = [...past, n], far = [], near = [], list1 = [], total = n.sleep_minutes, deep = num(n.deep_minutes);
  if (deep !== null && deep / total < 0.08) far.push(deep ? `глибокого сну лише ${hours(deep)}` : "глибокого сну не було");
  for (const field of ["sleep_score", "sleep_minutes", "rem_minutes", "deep_minutes", "light_minutes", "awake_minutes", "hrv_night", "resting_heart_rate", "night_average"]) {
    const m = MEASURES[field], v = num(n[field]), u = usual(past, field), o = off(v, u);
    if (v === null) continue;
    if (o && m.words) (Math.abs(o) === 2 ? far : near).push(m.words[o > 0 ? 1 : 0].replace(/% /, Math.abs(o) === 2 ? "" : "трохи "));
    const last = past.findLast(x => num(x[field]) !== null), r = { field, name: m.name, color: m.color, value: text(m, v), arrow: last ? change(field, num(last[field]), v, total) : null };
    if (field === "sleep_score") Object.assign(r, { hero: true, score: v, value: String(v), note: grade(v) });
    else if (m.color) {
      const share = v / total * 100, ideal = IDEAL[field];
      r.track = track(field, share);
      r.length = r.value;
      r.score = phaseScore(field, n);
      r.value = String(r.score);
      r.note = ideal ? `ідеально ${ideal.map(x => hours(Math.round(total * x / 100))).join(" – ")}` : u ? `звично ${hours(u[1])} – ${hours(u[2])}` : "";
    } else {
      r.note = field === "sleep_minutes" ? `ідеально від ${hours(ENOUGH)}` : u ? `звично ${u[1] === u[2] ? u[1] : `${u[1]}–${u[2]}`}` : "";
    }
    list1.push(r);
  }
  const group = [], hero = list1.filter(r => r.hero);
  return [hero.length ? rows(nights, day, hero, group) : null, verdict(far.length ? capital(list(far.slice(0, 2))) : near.length ? "Ніч майже як завжди" : "Ніч як завжди", near.length || far.length > 2 ? `Порівняно зі звичним: ${list([...far.slice(2), ...near])}.` : ""),
    note("Стрілка порівнює з попередньою ніччю. Торкніться рядка, щоб побачити 7 і 30 днів."), rows(nights, day, list1.filter(r => !r.hero), group), note(`${ARROWS} Біла рамка: скільки фази має бути для ідеальної ночі, за мірками Garmin. Місяць біля фази: її бал зі 100, повний бал позначає сонце.`)].filter(Boolean);
}

const smooth = (points, width) => points.map(([t]) => [t, median(points.filter(p => Math.abs(p[0] - t) <= width).map(p => p[1]))]);
// The choice of signal and of single measurements stays while the app is open.
const chosen = {};
let dots = false;

// signals: { id: { name, draw(), facts: [[name, value], ...] } }
function axis(screen, signals) {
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
  if (simple) return something ? simpleNight(n, past, main, day) : [];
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
  { field: "sleep_score", chip: "Оцінка", name: "Оцінка сну", unit: "", min: 0, max: 100 },
  { field: "sleep_minutes", chip: "Сон", name: "Сон, годин", bars: true, min: 0, max: 12, by: 60, say: hours },
  { field: "hrv_night", chip: "HRV", name: "HRV за ніч", unit: " мс" },
  { field: "resting_heart_rate", chip: "Пульс", name: "Пульс спокою", unit: " уд/хв", step: 5 },
  { field: "night_average", chip: "Кисень", name: "Середній кисень за ніч", unit: "%", min: 90, max: 100 },
  { field: "deep_minutes", chip: "Глибокий", name: "Глибокий сон, хвилин", min: 0, step: 20, say: hours },
];

export async function trendView(db, _day, simple) {
  const data = fetched(await db.from("garmin_morning_night_v1").select(NIGHT).gte("night_date", shift(today(), -29)).order("night_date"));
  if (!data.length) return [];
  if (simple) {
    const day = today(), better = [], worse = [], found = [];
    for (const field of ["sleep_score", "sleep_minutes", "deep_minutes", "rem_minutes", "hrv_night", "resting_heart_rate", "night_average"]) {
      const m = MEASURES[field], w = week(data, day, field);
      if (!w) continue;
      if (w.better) (w.better > 0 ? better : worse).push(small(m.name));
      found.push({ field, name: m.name, color: m.color, value: text(m, w.typical), arrow: change(field, w.before, w.typical, ENOUGH), note: `раніше ${text(m, w.before)}` });
    }
    if (!found.length) return [note("Для порівняння треба хоча б 7 попередніх ночей.")];
    return [verdict(worse.length ? `Помітно гірше: ${list(worse)}` : better.length ? `Помітно краще: ${list(better)}` : "За тиждень без помітних змін", worse.length && better.length ? `Помітно краще: ${list(better)}.` : ""),
      note("Типова ніч за останні 7 днів. Стрілка порівнює з попередніми ночами. Торкніться рядка, щоб побачити більше."), rows(data, day, found), note(ARROWS)];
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
