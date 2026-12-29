import { el, local, today } from "./time.js";

const HOUR = 3600000, MARKS = [1, 2, 3, 4], SHOWN = 24 * HOUR;
const span = ms => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60); return [h ? `${h} год` : "", m % 60 || !h ? `${m % 60} хв` : ""].filter(Boolean).join(" "); };

// Counts from the newest meal in the calendar: a new meal starts it again, and a time corrected there moves it.
// The strip fills with colour up to the last mark. After it only the line with the time stays, until the next meal.
export function createMealTimer({ db, box, onOpen }) {
  let meal = null;

  function draw() {
    const passed = meal ? Math.max(0, Date.now() - Date.parse(meal.start_at)) : SHOWN;
    box.hidden = passed >= SHOWN;
    if (box.hidden) return;
    box.style.setProperty("--done", `${passed < MARKS.at(-1) * HOUR ? passed / MARKS.at(-1) / HOUR * 100 : 0}%`);
    const next = MARKS.find(h => passed < h * HOUR);
    box.replaceChildren(...[
      el("span", { className: "since" }, el("span", {}, "Після їжі ", el("strong", { textContent: span(passed) })),
        el("span", { textContent: next ? `${next} год через ${span(Math.ceil((next * HOUR - passed) / 60000) * 60000)}` : `їли о ${local(meal.start_at).time}` })),
      next && el("span", { className: "marks" }, ...MARKS.map(h =>
        el("span", { className: passed >= h * HOUR ? "past" : "" }, `${h} год`, el("small", { textContent: local(Date.parse(meal.start_at) + h * HOUR).time })))),
    ].filter(Boolean));
  }

  async function load() {
    const now = Date.now();
    const { data, error } = await db.from("hl_timeline_item").select("start_at").eq("kind", "food").eq("truth_kind", "FACT").eq("status", "ACTIVE").is("deleted_at", null)
      .or("time_precision.is.null,time_precision.neq.day").gte("start_at", new Date(now - SHOWN).toISOString()).lte("start_at", new Date(now + 60000).toISOString())
      .order("start_at", { ascending: false }).limit(1);
    // Offline the last known meal goes on counting.
    if (!error) meal = data[0] ?? null;
    draw();
  }

  box.onclick = () => onOpen(meal ? local(meal.start_at).day : today());
  setInterval(() => { if (!document.hidden) draw(); }, 10000);
  return { load, clear: () => { meal = null; draw(); } };
}
