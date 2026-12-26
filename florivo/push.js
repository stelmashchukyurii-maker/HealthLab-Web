// Notifications after a meal, also when the app is closed. The server sends them, this phone only signs up.
const TABLE = "hl_push_subscription_v1";
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

export function createPush({ db, url, key, button, onError }) {
  const supported = "PushManager" in window && "Notification" in window && Boolean(navigator.serviceWorker);
  const mark = on => { button.setAttribute("aria-pressed", String(on)); button.setAttribute("aria-label", on ? "Вимкнути сповіщення після їжі" : "Увімкнути сповіщення після їжі"); };
  const current = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
  const call = async (api, init) => {
    const r = await fetch(`${url}/functions/v1/hl-meal-push-v1?api=${api}`, init).catch(() => { throw new Error("немає зв'язку із сервером"); });
    if (!r.ok) throw new Error(`сервер відповів ${r.status}`);
    return await r.json();
  };

  const store = async sub => {
    const { endpoint, keys } = sub.toJSON();
    const { error } = await db.from(TABLE).upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "endpoint" });
    if (error) throw new Error(error.message);
  };

  async function turnOn() {
    if (await Notification.requestPermission() !== "granted") throw new Error("телефон їх не дозволяє. Дозвольте сповіщення для SpekiAndi в налаштуваннях телефона");
    const { key: server } = await call("key");
    const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(server) });
    try { await store(sub); } catch (error) { await sub.unsubscribe(); throw error; }
    mark(true);
    const { data } = await db.auth.getSession();
    const { sent } = await call("test", { method: "POST", headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: key } });
    if (!sent.some(s => s >= 200 && s < 300)) throw new Error("пробне сповіщення не надіслалося");
  }

  async function turnOff() {
    const sub = await current();
    if (sub) {
      const { error } = await db.from(TABLE).delete().eq("endpoint", sub.endpoint);
      if (error) throw new Error(error.message);
      await sub.unsubscribe();
    }
    mark(false);
  }

  button.onclick = async () => {
    const on = button.getAttribute("aria-pressed") === "true";
    button.disabled = true;
    onError("");
    try { await (on ? turnOff() : turnOn()); }
    catch (error) { onError(`Сповіщення ${on ? "не вимкнено" : "не працюють"}: ${error.message}.`); }
    finally { button.disabled = false; }
  };

  // The browser may change this phone's address by itself, so it is stored again at every start.
  async function load() {
    button.hidden = !supported;
    if (!supported) return;
    const sub = await current();
    mark(Boolean(sub));
    if (sub) await store(sub).catch(() => {});
  }

  mark(false);
  return { load, leave: async () => { if (supported && await current()) await turnOff().catch(() => {}); } };
}
