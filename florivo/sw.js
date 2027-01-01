// Always asks the network first, so every file comes from the same release. The cache is only for opening offline.
const CACHE = "florivo-app";
const FILES = ["./", "./style.css", "./app.js", "./time.js", "./chat.js", "./chart.js", "./charts.js", "./sleep.js", "./views.js", "./sensors.js", "./dayPulse.js", "./tense.js", "./calendar.js", "./timer.js", "./push.js", "./vendor/supabase.js", "./manifest.webmanifest", "./icon-192.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(request, { cache: "no-cache" });
      if (res.ok) await cache.put(request, res.clone());
      return res;
    } catch (error) {
      const hit = await cache.match(request, { ignoreSearch: true });
      if (hit) return hit;
      throw error;
    }
  })());
});

self.addEventListener("push", e => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown with the general text below */ }
  e.waitUntil(self.registration.showNotification(m.title || "SpekiAndi", { body: m.body || "", tag: m.tag || "day", renotify: true, icon: "./icon-192.png", lang: "uk" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window" })).find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow("./");
  })());
});
