import { dayCharts, loadDay, nightCharts, trendCharts } from "./chart.js";
import { sleepCharts } from "./sleep.js";
import { el, say, shift, today } from "./time.js";

const $ = id => document.getElementById(id);

// The screen behind the small button at the top of the chat. It reads fresh data each time it is opened.
export function createCharts({ db }) {
  let day = today(), tab = "sleep", request = 0;

  async function load() {
    const mine = ++request;
    $("chartDay").textContent = day === today() ? "Сьогодні" : say(day, { weekday: "short", day: "numeric", month: "long" });
    $("chartDays").hidden = tab === "trend";
    $("chartNext").disabled = day >= today();
    document.querySelectorAll("#charts [data-tab]").forEach(b => { b.ariaPressed = String(b.dataset.tab === tab); });
    let content;
    try {
      const charts = tab === "sleep" ? await sleepCharts(db, day) : tab === "trend" ? await trendCharts(db) : (tab === "night" ? nightCharts : dayCharts)(await loadDay(db, day));
      content = charts.length ? charts : [el("p", { className: "none", textContent: tab === "sleep" ? day === today() ? "Снів за цю добу ще не знайдено. Відкрийте HealthLab на телефоні, щоб надійшли дані WHOOP." : "Для цієї доби снів у базі немає." : tab === "night" ? "За цю ніч даних ще немає. Відкрийте Garmin Connect, щоб годинник синхронізувався." : "Даних ще немає." })];
    } catch (error) {
      content = [el("p", { className: "none", textContent: `Графіки не завантажилися: ${error.message}` })];
    }
    if (mine === request) $("chartBox").replaceChildren(...content);
  }

  async function pages() {
    const { data } = await db.from("hl_chart_page_v1").select("title,url").order("position");
    $("chartPages").replaceChildren(...(data ?? []).filter(p => p.url.startsWith("https://")).map(p => el("a", { className: "plain", href: p.url, target: "_blank", rel: "noopener", textContent: p.title })));
  }

  function open(nextDay, nextTab) {
    day = nextDay > today() ? today() : nextDay;
    tab = nextTab;
    $("chartBox").replaceChildren();
    $("charts").showModal();
    load();
    pages();
  }

  const go = n => { day = shift(day, n); load(); };
  $("chartPrev").onclick = () => go(-1);
  $("chartNext").onclick = () => go(1);
  document.querySelectorAll("#charts [data-tab]").forEach(b => { b.onclick = () => { tab = b.dataset.tab; load(); }; });
  $("chartsClose").onclick = () => $("charts").close();
  // "Сон" and "Графік" open their own part, the small button opens the part that was open last.
  document.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => { open(today(), b.dataset.open || tab); }; });
  return { open, refresh: () => { if ($("charts").open) load(); }, close: () => $("charts").close() };
}
