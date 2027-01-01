import { createCalendar } from "./calendar.js";
import { createCharts } from "./charts.js";
import { createChat } from "./chat.js";
import { createPush } from "./push.js";
import { createMealTimer } from "./timer.js";

const VERSION = "1.13.0";
const URL_BASE = "https://ttvlgfzvgjcbomdlddbn.supabase.co";
const KEY = "sb_publishable_30IrLFbkHE4cPXmu-hJoQA_u_sFSg3Y"; // public by design: rows are protected by the signed-in user

const $ = id => document.getElementById(id);
const db = window.supabase.createClient(URL_BASE, KEY);
const onError = text => { $("banner").textContent = text; $("banner").hidden = !text; };

const calendar = createCalendar({ db, onError, onChart: (day, tab) => charts.open(day, tab) });
const openDay = day => { show("calendar"); calendar.open(day); };
const timer = createMealTimer({ db, box: $("mealTimer"), onOpen: openDay });
const push = createPush({ db, url: URL_BASE, key: KEY, button: $("bell"), onError });
const chat = createChat({ db, url: URL_BASE, key: KEY, onError, onSaved: () => { calendar.load(); timer.load(); }, openDay });

const charts = createCharts({ db });

function show(view) {
  for (const id of ["chat", "calendar"]) $(id).hidden = id !== view;
  document.querySelectorAll(".tabs button").forEach(b => b.toggleAttribute("aria-current", b.dataset.view === view));
  localStorage.setItem("florivo-view", view);
  if (view === "chat") { chat.toEnd(); timer.load(); } else calendar.load();
}

let user;
function signedIn(session) {
  const next = session?.user.id ?? null;
  if (next === user) return;
  user = next;
  $("login").hidden = Boolean(user);
  $("app").hidden = !user;
  onError("");
  if (!user) { charts.close(); timer.clear(); return chat.clear(); }
  show(localStorage.getItem("florivo-view") === "calendar" ? "calendar" : "chat");
  chat.load();
  push.load();
}

document.querySelectorAll(".version").forEach(x => { x.textContent = `SpekiAndi ${VERSION}`; });
document.querySelectorAll(".tabs button").forEach(b => { b.onclick = () => show(b.dataset.view); });
$("signOut").onclick = async () => { await push.leave(); await db.auth.signOut({ scope: "local" }); };
$("loginForm").onsubmit = async e => {
  e.preventDefault();
  $("loginStatus").textContent = "Надсилаю…";
  const { error } = await db.auth.signInWithOtp({ email: $("email").value.trim(), options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
  $("loginStatus").textContent = error ? `Не вдалося: ${error.message}` : "Лист надіслано. Відкрийте посилання з нього на цьому пристрої.";
};
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) { calendar.load(); timer.load(); charts.refresh(); if (!$("text").value) chat.load(); } });
addEventListener("offline", () => onError("Немає інтернету. Записи не надсилаються."));
addEventListener("online", () => onError(""));
navigator.serviceWorker?.register("./sw.js", { updateViaCache: "none" });

db.auth.onAuthStateChange((_event, session) => setTimeout(() => signedIn(session)));
