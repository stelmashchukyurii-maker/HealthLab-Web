import { clock, hours } from "./chart.js";
import { local, shift, today } from "./time.js";

// What the gadgets know about the days on screen. It is only read and shown, never written to the calendar table,
// so a late or recounted night replaces the old row and cannot appear twice.
export async function loadSensors(db, from, to) {
  const [sleep, night, answers] = await Promise.all([
    db.from("hl_sleep_v1").select("night_date,sleeps,data_until").gte("night_date", from).lte("night_date", shift(to, 1)).order("night_date"),
    db.from("garmin_morning_night_v1").select("night_date,night_average,hrv_night,resting_heart_rate,sleep_score").gte("night_date", from).lte("night_date", to).order("night_date"),
    db.from("journal").select("day,question,answeredYes,numericValue").gte("day", shift(from, 1)).lte("day", shift(to, 1)).order("question"),
  ]);
  const until = Math.max(0, ...(sleep.data ?? []).map(r => Date.parse(r.data_until) / 1000));
  return {
    failed: Boolean(sleep.error || night.error),
    // A sleep that reaches the last received minute may still be going on.
    sleeps: (sleep.data ?? []).flatMap(r => r.sleeps.map(([a, b]) => ({ from: a, to: b, open: b >= Date.parse(r.data_until) / 1000 - 60 && b >= until - 60, night: r.night_date }))),
    nights: night.data ?? [],
    // Without the answers the rest of the day is still right, so their failure is not reported.
    answers: answers.data ?? [],
  };
}

// HealthLab's morning questions about the day and night before. Its own wording is English; the person's own questions come as written.
const ASKED = { "Did you drink any alcohol?": "алкоголь", "Did you have caffeine late in the day?": "пізній кофеїн", "Did you view a screen in bed?": "екран у ліжку", "Did you eat close to bedtime?": "їжа незадовго до сну",
  "Did you feel stressed?": "стрес", "Did you use a sauna?": "сауна", "Did you share your bed?": "сон не на самоті", "Did you feel sick or ill?": "хворобливість", "Did you take magnesium?": "магній", "Did you read before bed?": "читання перед сном" };

// The answers given on a morning stand on the day before, which they are about.
function survey(answers, day) {
  const mine = answers.filter(a => a.day === shift(day, 1)), name = a => ASKED[a.question] ?? a.question.replace(/\?$/, "");
  if (!mine.length) return [];
  const said = yes => mine.filter(a => a.answeredYes === yes).map(a => name(a) + (yes && a.numericValue !== null ? ` ${Number(a.numericValue)}` : "")).join(", ");
  return [{ time: "день", title: "Опитування", detail: ["HealthLab", said(true) && `так: ${said(true)}`, said(false) && `ні: ${said(false)}`].filter(Boolean).join(" · "), day: shift(day, 1), tab: "night", asked: true }];
}

const share = (s, x) => {
  const a = Date.parse(x.start_at) / 1000, b = Date.parse(x.end_at) / 1000;
  return (Math.min(s.to, b) - Math.max(s.from, a)) / Math.min(s.to - s.from, b - a);
};

// Rows of one day. A sleep stands on the day of waking. The person's own sleep entry wins over the gadget's.
export function sensorRows(data, day, own) {
  if (data.failed) return [{ note: "Дані гаджетів не завантажилися." }];
  const rows = [], n = data.nights.find(x => x.night_date === day);
  const has = v => v !== null && v !== undefined;
  const facts = n ? [has(n.night_average) && `кисень ${Number(n.night_average)}%`, has(n.hrv_night) && `HRV ${Number(n.hrv_night)}`, has(n.resting_heart_rate) && `пульс спокою ${Number(n.resting_heart_rate)}`, has(n.sleep_score) && `оцінка ${Number(n.sleep_score)}`].filter(Boolean) : [];
  if (facts.length) rows.push({ time: "ніч", title: "Підсумок ночі", detail: `Garmin · ${facts.join(" · ")}`, day, tab: "night" });
  rows.push(...survey(data.answers, day));
  const mine = own.filter(x => x.truth_kind === "FACT" && (x.kind || x.category).toLowerCase() === "sleep" && x.end_at && x.end_at !== x.start_at);
  const all = data.sleeps.filter(s => local(s.to * 1000).day === day);
  for (const s of all.filter(s => !mine.some(x => share(s, x) > 0.5))) {
    const h = Number(local((s.from + s.to) * 500).time.slice(0, 2)), nap = h >= 9 && h < 21;
    rows.push({ at: s.from, time: s.open ? `з ${clock(s.from)}` : `${clock(s.from)}–${clock(s.to)}`, title: nap ? "Денний сон" : "Сон",
      detail: ["WHOOP", nap && "ймовірно", s.open ? "ще триває?" : hours(Math.round((s.to - s.from) / 60))].filter(Boolean).join(" · "), day: s.night, tab: "sleep", fix: s.open ? null : s });
  }
  if (day === today()) {
    const gaps = [!all.length && !mine.length && "сну (відкрийте HealthLab)", !facts.length && "ночі (відкрийте Garmin Connect)"].filter(Boolean);
    if (gaps.length) rows.push({ note: `Ще немає даних: ${gaps.join(", ")}.` });
  }
  return rows;
}
