// Porthio service worker: makes the app installable and opens fast on weak data.
const CACHE = "porthio-v6";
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
    const bad = (r) => !r.ok || (r.headers.get("content-type") || "").includes("text/html");
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) =>
      // the browser may hold a wrong copy (the app page saved under a file's name during a deploy): fetch it fresh
      bad(res) ? fetch(req.url, { cache: "reload" }) : res
    ).then((res) => {
      if (bad(res)) return new Response("", { status: 404 }); // never keep a wrong file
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
