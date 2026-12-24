// Porthio service worker: makes the app installable and opens fast on weak data.
const CACHE = "porthio-v5";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/icon-192.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // always ask the server first (and skip the browser's copy), so a new version shows straight after a deploy
    e.respondWith(fetch(url.href, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
      if (res.ok && (res.headers.get("content-type") || "").includes("text/html")) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("/", copy)); }
      return res;
    }).catch(() => caches.match("/")));
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      // an old file that's gone comes back as the app page (HTML): never keep that, let the page reload itself
      const type = res.headers.get("content-type") || "";
      if (!res.ok || type.includes("text/html")) return new Response("", { status: 404 });
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res;
    })));
  }
});

// Web Push from the Porthio server: show it unless that exact chat is already open on screen.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Porthio", body: e.data ? e.data.text() : "" }; }
  const url = d.url || "/chats";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const onIt = list.some((c) => c.visibilityState === "visible" && new URL(c.url).pathname === url.split("?")[0]);
    if (onIt && !d.call) return;
    return self.registration.showNotification(d.title || "Porthio", {
      body: d.body || "", tag: d.tag, renotify: !!(d.tag && (d.call || String(d.tag).startsWith("g-"))),
      requireInteraction: !!d.call, icon: "/icon-192.png", badge: "/icon-192.png", data: { url },
      vibrate: d.call ? [400, 200, 400, 200, 400] : [120],
    });
  }));
});

// Tapping a notification opens (or focuses) Porthio on the right chat.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/chats";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (new URL(c.url).origin === self.location.origin) { c.focus(); c.postMessage({ type: "open", url }); return; }
    }
    return self.clients.openWindow(url);
  }));
});
