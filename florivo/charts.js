import { sleepCharts } from "./sleep.js";
import { el, say, shift, today } from "./time.js";
import { dayView, nightView, trendView } from "./views.js";

const $ = id => document.getElementById(id);

// The screen behind the small button at the top of the chat. It reads fresh data each time it is opened.
export function createCharts({ db }) {
  let day = today(), tab = "sleep", request = 0, simple = localStorage.getItem("florivo-charts") !== "detailed";

  async function load() {
    const mine = ++request;
    $("chartDay").textContent = day === today() ? "Сьогодні" : say(day, { weekday: "short", day: "numeric", month: "long" });
    $("chartDays").hidden = tab === "trend";
    $("chartNext").disabled = day >= today();
    document.querySelectorAll("#charts [data-tab]").forEach(b => { b.ariaPressed = String(b.dataset.tab === tab); });
    document.querySelectorAll("#charts [data-mode]").forEach(b => { b.ariaPressed = String((b.dataset.mode === "simple") === simple); });
    let content;
    try {
      const charts = await { sleep: sleepCharts, night: nightView, day: dayView, trend: trendView }[tab](db, day, simple);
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
  document.querySelectorAll("#charts [data-mode]").forEach(b => { b.onclick = () => { simple = b.dataset.mode === "simple"; localStorage.setItem("florivo-charts", b.dataset.mode); load(); }; });
  $("chartsClose").onclick = () => $("charts").close();
  // "Сон" and "Графік" open their own part, the small button opens the part that was open last.
  document.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => { open(today(), b.dataset.open || tab); }; });
  return { open, refresh: () => { if ($("charts").open) load(); }, close: () => $("charts").close() };
}
