import { loadSensors, sensorRows } from "./sensors.js";
import { loadPulse, mealPulse, motion } from "./dayPulse.js";
import { tense } from "./tense.js";
import { CARBS, TZ, el, local, say, shift, shiftMonth, today, toUtc } from "./time.js";

const $ = id => document.getElementById(id);
const FIELDS = "id,truth_kind,category,kind,title,amount,unit,start_at,end_at,time_precision,carbs,revision";
const KINDS = {
  food: ["їжа", "MEAL"], drink: ["напій", "MEAL"], water: ["вода", "MEAL"],
  supplement: ["добавка", "MEDICATION"], medication: ["ліки", "MEDICATION"], injection: ["укол", "MEDICATION"],
  wake: ["пробудження", "WAKE"], sleep: ["сон", "SLEEP"], activity: ["активність", "TRAINING"],
  symptom: ["самопочуття", "NOTE"], measurement: ["вимір", "NOTE"],
  work: ["робота", "WORK"], appointment: ["зустріч", "APPOINTMENT"], travel: ["поїздка", "TRAVEL"], note: ["нотатка", "NOTE"],
};
// Entries made in the older app have a category but no kind.
const FROM_CATEGORY = { MEAL: "food", MEDICATION: "medication", WAKE: "wake", SLEEP: "sleep", TRAINING: "activity", WORK: "work", APPOINTMENT: "appointment", DOCTOR: "appointment", TRAVEL: "travel" };
const GROUP = { MEAL: "meal", MEDICATION: "med", WAKE: "sleep", SLEEP: "sleep", TRAINING: "move", WORK: "work", APPOINTMENT: "work", DOCTOR: "work", TRAVEL: "work", COURSE: "work" };
const TRUTH = { PLAN: "план", INFERENCE: "висновок", RECOMMENDATION: "порада" };

const kindOf = x => x.kind || FROM_CATEGORY[x.category] || "note";
const groupOf = x => GROUP[x.category] || "note";
const amountOf = x => x.amount === null ? "" : `${String(Number(x.amount)).replace(".", ",")}${x.unit ? ` ${x.unit}` : ""}`;

export function createCalendar({ db, onError, onChart }) {
  let day = today(), items = [], sensors = null, pulses = new Map(), meals = new Map(), loads = 0, editing = null;

  const gridStart = () => {
    const first = `${day.slice(0, 7)}-01`;
    return shift(first, -((new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7));
  };
  const on = d => {
    const from = toUtc(d, "00:00"), to = toUtc(shift(d, 1), "00:00");
    return items.filter(x => {
      const start = new Date(x.start_at).toISOString(), end = x.end_at && new Date(x.end_at).toISOString();
      return start < to && (start >= from || (end && end > from));
    });
  };

  async function load() {
    const turn = ++loads, start = gridStart();
    pulses = new Map();
    draw();
    loadSensors(db, start, shift(start, 41)).then(found => { if (turn === loads) { sensors = found; draw(); } });
    const { data, error } = await db.from("hl_timeline_item").select(FIELDS).eq("status", "ACTIVE").is("deleted_at", null)
      .gte("start_at", toUtc(shift(start, -1), "00:00")).lt("start_at", toUtc(shift(start, 42), "00:00")).order("start_at").limit(1000);
    if (turn !== loads) return;
    if (error) return onError(`Календар не завантажився: ${error.message}`);
    items = data;
    draw();
  }

  function open(next) {
    const sameMonth = next.slice(0, 7) === day.slice(0, 7);
    day = next;
    if (sameMonth) draw(); else load();
  }

  function draw() {
    $("monthName").textContent = say(day, { month: "long", year: "numeric" }).replace(/\s*р\.$/, "");
    const start = gridStart(), now = today();
    const weeks = shift(start, 35).slice(0, 7) === day.slice(0, 7) ? 6 : 5;
    $("grid").replaceChildren(...Array.from({ length: weeks * 7 }, (_, i) => {
      const d = shift(start, i), list = on(d);
      const dots = [...new Map(list.map(x => [`${groupOf(x)} ${x.truth_kind === "PLAN" ? "plan" : ""}`, x])).keys()].slice(0, 4);
      const cell = el("button", { type: "button", className: "cell", onclick: () => open(d), ariaLabel: `${say(d, { day: "numeric", month: "long" })}, записів: ${list.length}` },
        el("span", { textContent: Number(d.slice(8)) }), el("i", {}, ...dots.map(c => el("b", { className: c }))));
      cell.classList.toggle("other", d.slice(0, 7) !== day.slice(0, 7));
      cell.classList.toggle("now", d === now);
      if (d === day) cell.setAttribute("aria-current", "date");
      return cell;
    }));

    $("dayName").textContent = say(day, { weekday: "long", day: "numeric", month: "long" });
    const list = on(day).sort((a, b) => (b.time_precision === "day") - (a.time_precision === "day"));
    // The pulse of one day is large, so it is fetched for the open day only.
    if (!pulses.has(day) && day <= now) {
      const asked = day, store = pulses.set(asked, { rows: [], found: [] });
      loadPulse(db, asked).then(rows => {
        store.set(asked, { rows, found: [motion(rows, asked), ...tense(rows, asked)].filter(Boolean) });
        if (rows.length && store === pulses && asked === day) draw();
      });
    }
    const pulse = pulses.get(day) ?? { rows: [], found: [] };
    const found = [...sensors ? sensorRows(sensors, day, items) : [], ...pulse.found];
    // Without the sleep times a sleeping pulse could pass for a calm one after the meal.
    meals = sensors && !sensors.failed ? mealPulse(pulse.rows, items.filter(x => kindOf(x) === "food" && x.truth_kind === "FACT" && x.time_precision !== "day"), sensors.sleeps) : new Map();
    // First what has no time, then everything by its start.
    const timed = [...list.filter(x => x.time_precision !== "day").map(x => [Date.parse(x.start_at) / 1000, row(x)]), ...found.filter(x => x.at).map(x => [x.at, sensorRow(x)])].sort((a, b) => a[0] - b[0]);
    $("items").replaceChildren(...found.filter(x => !x.at).map(sensorRow), ...list.filter(x => x.time_precision === "day").map(row), ...timed.map(x => x[1]));
    if (!list.length && !found.length) $("items").append(el("li", { className: "none", textContent: "На цей день записів немає." }));
  }

  function row(x) {
    const s = local(x.start_at), e = x.end_at && local(x.end_at), kind = KINDS[kindOf(x)][0], whole = kindOf(x) === "sleep";
    // Equal start and end: only the end is known so far.
    const time = x.time_precision === "day" ? "без часу" : x.end_at === x.start_at ? `до ${s.time}` : (whole || s.day === day ? s.time : "00:00") + (e ? `–${whole || e.day === day ? e.time : "24:00"}` : "");
    const detail = [TRUTH[x.truth_kind], kind.toLowerCase() === x.title.toLowerCase() ? null : kind, amountOf(x), x.carbs && `вуглеводи: ${CARBS[x.carbs][0]}`, meals.get(x.id)].filter(Boolean).join(" · ");
    return el("li", {}, el("button", { type: "button", className: `item ${groupOf(x)} ${x.truth_kind === "PLAN" ? "plan" : ""}`, onclick: () => edit(x) },
      el("time", { textContent: time }), el("span", {}, el("strong", { textContent: x.title }), detail ? el("small", { textContent: detail }) : null)));
  }

  function sensorRow(x) {
    if (x.note) return el("li", { className: "sensorNote", textContent: x.note });
    return el("li", { className: x.tense ? "sensor tense" : x.asked ? "sensor asked" : "sensor" },
      el("button", { type: "button", className: "item", onclick: () => onChart(x.day, x.tab) },
        el("time", { textContent: x.time }), el("span", {}, el("strong", { textContent: x.title }), el("small", { textContent: x.detail }))),
      x.fix ? el("button", { type: "button", className: "fix", textContent: "Виправити", onclick: () => edit(null, x.fix) }) : null);
  }

  // `found` is a sleep from the gadget: saved with corrected times it becomes the person's own entry and replaces the gadget's row.
  function edit(x, found) {
    editing = x;
    const f = $("editForm").elements, timed = x && x.time_precision !== "day";
    $("editTitle").textContent = x ? "Запис" : "Новий запис";
    f.title.value = x?.title ?? "";
    f.kind.value = x ? kindOf(x) : "food";
    f.truth.value = x?.truth_kind ?? (day > today() ? "PLAN" : "FACT");
    f.truth.disabled = Boolean(x && !["PLAN", "FACT"].includes(x.truth_kind));
    f.amount.value = x?.amount == null ? "" : String(Number(x.amount)).replace(".", ",");
    f.unit.value = x?.unit ?? "";
    f.carbs.value = x?.carbs ?? "";
    if (found) { f.title.value = "Сон"; f.kind.value = "sleep"; f.truth.value = "FACT"; }
    showCarbs();
    f.date.value = found ? local(found.from * 1000).day : x ? local(x.start_at).day : day;
    f.start.value = found ? local(found.from * 1000).time : timed ? local(x.start_at).time : !x && day === today() ? local(Date.now()).time : "";
    f.end.value = found ? local(found.to * 1000).time : x?.end_at ? local(x.end_at).time : "";
    $("remove").hidden = !x;
    $("editError").textContent = "";
    $("editor").showModal();
  }

  const hasCarbs = kind => ["food", "drink"].includes(kind);
  const showCarbs = () => { $("carbsField").hidden = !hasCarbs($("editForm").elements.kind.value); };

  async function write(values) {
    const now = new Date().toISOString();
    const q = editing
      ? db.from("hl_timeline_item").update({ ...values, revision: editing.revision + 1, updated_at: now }).eq("id", editing.id).eq("revision", editing.revision)
      : db.from("hl_timeline_item").insert({ ...values, timezone: TZ, source_type: "USER" });
    $("save").disabled = $("remove").disabled = true;
    const { data, error } = await q.select("id");
    $("save").disabled = $("remove").disabled = false;
    if (error || !data.length) {
      $("editError").textContent = error ? `Не збережено: ${error.message}` : "Запис уже змінено в іншому місці. Закрийте вікно й відкрийте його ще раз.";
      load();
      return false;
    }
    $("editor").close();
    return true;
  }

  async function save(event) {
    event.preventDefault();
    const f = $("editForm").elements, date = f.date.value, start = f.start.value, end = f.end.value;
    const amount = f.amount.value.trim() ? Number(f.amount.value.trim().replace(",", ".")) : null;
    const fail = text => { $("editError").textContent = text; };
    if (!f.title.value.trim()) return fail("Напишіть, що це.");
    if (amount !== null && !(amount > 0)) return fail("Кількість має бути числом, більшим за нуль.");
    if (end && !start) return fail("Щоб указати кінець, потрібен і початок.");
    const at = toUtc(date, start || "12:00");
    if (f.truth.value === "FACT" && (start ? new Date(at) > new Date(Date.now() + 5 * 60000) : date > today())) return fail("Цей час ще не настав. Виберіть «план».");
    const kind = f.kind.value;
    const sameKind = editing && kindOf(editing) === kind;
    const saved = await write({
      title: f.title.value.trim(), kind, category: sameKind ? editing.category : KINDS[kind][1], truth_kind: f.truth.disabled ? editing.truth_kind : f.truth.value,
      amount, unit: amount === null ? null : f.unit.value.trim() || null, carbs: hasCarbs(kind) && f.carbs.value || null, start_at: at,
      end_at: end && end !== start ? toUtc(end < start ? shift(date, 1) : date, end) : null, time_precision: start ? "stated" : "day",
    });
    if (saved) { day = kind === "sleep" && end && end < start ? shift(date, 1) : date; load(); }
  }

  async function remove() {
    if (await write({ deleted_at: new Date().toISOString() })) load();
  }

  $("editForm").elements.kind.append(...Object.entries(KINDS).map(([value, [text]]) => el("option", { value, textContent: text })));
  $("editForm").elements.kind.onchange = showCarbs;
  $("editForm").elements.carbs.append(...Object.entries(CARBS).map(([value, [name, grams]]) => el("option", { value, textContent: `${name} (${grams})` })));
  $("prevMonth").onclick = () => open(shiftMonth(day, -1));
  $("nextMonth").onclick = () => open(shiftMonth(day, 1));
  $("prevDay").onclick = () => open(shift(day, -1));
  $("nextDay").onclick = () => open(shift(day, 1));
  $("today").onclick = () => open(today());
  $("add").onclick = () => edit(null);
  $("cancel").onclick = () => $("editor").close();
  $("remove").onclick = remove;
  $("editForm").onsubmit = save;

  return { load, open };
}
