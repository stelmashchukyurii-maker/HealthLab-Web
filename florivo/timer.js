import { el, local, today } from "./time.js";

const HOUR = 3600000, MARKS = [1, 2, 3], SHOWN = 4 * HOUR;
const span = ms => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60); return [h ? `${h} год` : "", m % 60 || !h ? `${m % 60} хв` : ""].filter(Boolean).join(" "); };

// Counts from the newest meal in the calendar: a new meal starts it again, and a time corrected there moves it.
export function createMealTimer({ db, box, face, onOpen }) {
  let meal = null;

  function draw() {
    const passed = meal ? Date.now() - Date.parse(meal.start_at) : -1;
    box.hidden = passed < 0 || passed >= SHOWN;
    if (box.hidden) return;
    const next = MARKS.find(h => passed < h * HOUR);
    face.replaceChildren(
      el("span", { className: "since" }, el("span", {}, "Після їжі ", el("strong", { textContent: span(passed) })),
        el("span", { textContent: next ? `${next} год через ${span(Math.ceil((next * HOUR - passed) / 60000) * 60000)}` : "3 год минуло" })),
      el("span", { className: "marks" }, ...MARKS.map(h => {
        const part = el("span", { className: passed >= h * HOUR ? "past" : "" }, el("i"), `${h} год, ${local(Date.parse(meal.start_at) + h * HOUR).time}`);
        part.style.setProperty("--done", `${Math.min(1, Math.max(0, passed / HOUR - h + 1)) * 100}%`);
        return part;
      })));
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

  face.onclick = () => onOpen(meal ? local(meal.start_at).day : today());
  setInterval(() => { if (!document.hidden) draw(); }, 10000);
  return { load, clear: () => { meal = null; draw(); } };
}
