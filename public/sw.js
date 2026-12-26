const CACHE = "krikbuzz-shell-v2";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const paths = await (
        await fetch("/shell.json", { cache: "reload" })
      ).json();
      await cache.addAll(paths);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("krikbuzz-shell-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    u.origin !== location.origin ||
    u.pathname.startsWith("/api/") ||
    u.pathname === "/ws"
  )
    return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (e.request.mode === "navigate") {
        try {
          return await fetch(e.request);
        } catch {
          return (await cache.match("/")) || Response.error();
        }
      }
      return (await cache.match(e.request)) || fetch(e.request);
    })(),
  );
});
self.addEventListener("push", (e) => {
  if (!e.data) return;
  const p = e.data.json();
  e.waitUntil(
    self.registration.showNotification(p.title, {
      body: p.body,
      icon: "/assets/icon-192.png",
      tag: p.tag,
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      const list = await clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = list.find((c) => new URL(c.url).origin === location.origin);
      if (tab) await tab.focus();
      else await clients.openWindow("/");
    })(),
  );
});
