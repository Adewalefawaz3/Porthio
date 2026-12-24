// Porthio Worker: serves the app (static files in ./dist) plus two small endpoints.
//   GET  /api/where -> the visitor's approximate city/country (Signed-in devices list)
//   GET  /api/turn  -> short-lived relay (TURN) servers so calls connect on mobile data.
//                      Signed-in users only; uses Cloudflare Realtime TURN (secrets TURN_KEY_ID / TURN_KEY_TOKEN).
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

async function signedInUser(request, env) {
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !env.SUPABASE_URL) return null;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { authorization: auth, apikey: env.SUPABASE_ANON_KEY } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u && u.id ? u : null;
}

export default {
  // Every 10 minutes: event reminders and waitlist alerts (the push function does the work).
  async scheduled(_event, env, ctx) {
    if (!env.SUPABASE_URL) return;
    ctx.waitUntil(fetch(`${env.SUPABASE_URL}/functions/v1/push`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: env.SUPABASE_ANON_KEY },
      body: JSON.stringify({ action: "drain" }),
    }).catch(() => {}));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/where") {
      const cf = request.cf || {};
      return json({ city: cf.city || null, region: cf.region || null, country: cf.country || null });
    }
    if (url.pathname === "/api/turn") {
      if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return json({ iceServers: [] });
      const user = await signedInUser(request, env);
      if (!user) return json({ error: "Sign in first" }, 401);
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { authorization: `Bearer ${env.TURN_KEY_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({ ttl: 6 * 3600 }),
      });
      if (!r.ok) return json({ iceServers: [] }, 200);
      const data = await r.json();
      // drop port 53 URLs: many browsers block them and they slow down connecting
      const servers = (data.iceServers || []).map((s) => ({ ...s, urls: [].concat(s.urls).filter((u) => !/:53\b/.test(u)) }));
      return json({ iceServers: servers, ttl: 6 * 3600 });
    }
    // Group calls go through Cloudflare Realtime SFU (one connection per person, so calls hold 50+ people).
    // The browser never sees the app token: it calls these routes and the Worker adds it.
    if (url.pathname.startsWith("/api/sfu/")) return sfu(request, url, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    if (url.pathname === "/sitemap.xml") return sitemap(env);
    const sm = STATIC_META[url.pathname.replace(/\/$/, "") || "/"];
    if (sm && request.method === "GET") {
      const page = await env.ASSETS.fetch(new Request(new URL("/", url), request));
      return withMeta(page, { title: sm[0], description: sm[1], image: `${SITE}/og-image.png`, url: SITE + url.pathname.replace(/\/$/, "") });
    }
    // Link previews: when an event or invite link is shared on WhatsApp/X/Telegram, show its real title and poster.
    const m = url.pathname.match(/^\/(e|j|cj|u)\/([A-Za-z0-9_.-]{3,40})\/?$/);
    if (m && request.method === "GET") {
      const page = await env.ASSETS.fetch(new Request(new URL("/", url), request));
      try {
        const meta = await previewFor(m[1], m[2], url, env);
        if (meta) return withMeta(page, meta);
      } catch { /* fall back to the plain page */ }
      return page;
    }
    return env.ASSETS.fetch(request);
  },
};

const SFU_ROUTES = [
  ["POST", /^\/sessions\/new$/],
  ["POST", /^\/sessions\/[A-Za-z0-9_-]{8,80}\/tracks\/new$/],
  ["PUT", /^\/sessions\/[A-Za-z0-9_-]{8,80}\/renegotiate$/],
  ["PUT", /^\/sessions\/[A-Za-z0-9_-]{8,80}\/tracks\/close$/],
];
async function sfu(request, url, env) {
  if (!env.REALTIME_APP_ID || !env.REALTIME_APP_TOKEN) return json({ error: "Calls are not set up yet" }, 503);
  const rest = url.pathname.slice("/api/sfu".length);
  if (!SFU_ROUTES.some(([m, re]) => m === request.method && re.test(rest))) return json({ error: "Not found" }, 404);
  const user = await signedInUser(request, env);
  if (!user) return json({ error: "Sign in first" }, 401);
  const body = request.method === "POST" && rest === "/sessions/new" ? undefined : await request.text();
  if (body && body.length > 200000) return json({ error: "Too large" }, 413);
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${env.REALTIME_APP_ID}${rest}`, {
    method: request.method,
    headers: { authorization: `Bearer ${env.REALTIME_APP_TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) },
    body,
  });
  return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

const SITE = "https://porthio.com";

// Titles and descriptions for the public pages, so search engines and link previews read them without running the app.
const STATIC_META = {
  "/events": ["Events near you · Porthio", "Find parties, concerts, campus events, meetups and more across Nigeria. Get free or paid tickets with a QR pass."],
  "/events/feed": ["Discover events · Porthio", "Swipe through upcoming events, save the ones you like and get tickets in seconds."],
  "/explore": ["Explore communities and events · Porthio", "Find communities to join and events happening near you on Porthio."],
  "/about": ["About Porthio", "Porthio is a place to connect with people, discover communities and find events worth being part of. Works in any browser, no phone number needed."],
  "/help": ["Help and support · Porthio", "Answers to common questions about groups, communities, tickets, payments and your account."],
  "/privacy": ["Privacy policy · Porthio", "What Porthio collects, how it's used and the choices you have."],
  "/terms": ["Terms of service · Porthio", "The rules for using Porthio, selling tickets and running groups and communities."],
  "/guidelines": ["Community guidelines · Porthio", "How we keep Porthio friendly and safe for everyone."],
};

async function sitemap(env) {
  const urls = [["/", "daily", "1.0"], ["/events", "hourly", "0.9"], ["/explore", "daily", "0.8"], ["/events/feed", "daily", "0.6"],
    ["/about", "monthly", "0.5"], ["/help", "monthly", "0.4"], ["/guidelines", "yearly", "0.3"], ["/privacy", "yearly", "0.3"], ["/terms", "yearly", "0.3"]]
    .map(([p, f, pr]) => `<url><loc>${SITE}${p}</loc><changefreq>${f}</changefreq><priority>${pr}</priority></url>`);
  try {
    const evs = (await sb(env, "discover_events", { _q: null, _school: null, _price: "all", _limit: 500, _category: null })) || [];
    for (const e of evs) urls.push(`<url><loc>${SITE}/e/${e.id}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`);
    const cs = (await sb(env, "explore_communities", { _q: null, _category: null, _limit: 500 })) || [];
    for (const c of cs) urls.push(`<url><loc>${SITE}/c/${c.id}</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>`);
  } catch { /* static pages are still listed */ }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
    { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=1800" } });
}

async function sb(env, fn, args) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    cf: { cacheTtl: 300, cacheEverything: false },
  });
  return r.ok ? r.json() : null;
}
const pub = (env, bucket, path) => (path ? `${env.SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}` : null);
const clip = (t, n) => (t || "").replace(/\s+/g, " ").trim().slice(0, n);

async function previewFor(kind, id, url, env) {
  const fallbackImg = new URL("/og-image.png", url).toString();
  if (kind === "e") {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    const d = await sb(env, "event_detail", { _id: id });
    const e = d && d.event;
    if (!e) return null;
    const when = new Date(e.starts_at).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    const prices = (d.ticket_types || []).map((t) => t.price_kobo).filter((p) => p > 0);
    const hasFree = (d.ticket_types || []).some((t) => t.price_kobo === 0);
    const from = prices.length ? `₦${(Math.min(...prices) / 100).toLocaleString("en-NG")}` : "";
    const price = hasFree && from ? `Free or from ${from}` : hasFree ? "Free entry" : from ? `From ${from}` : "";
    const image = pub(env, "event-posters", e.poster_path) || fallbackImg;
    const canonical = `${SITE}/e/${e.id}`;
    // Google event rich results (schema.org/Event)
    const ld = {
      "@context": "https://schema.org", "@type": "Event", name: e.title,
      description: clip(e.description || `${e.title} on Porthio`, 500),
      startDate: e.starts_at, endDate: e.ends_at, image: [image], url: canonical,
      eventStatus: e.status === "cancelled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: { "@type": "Place", name: e.venue || e.school || "Venue to be announced",
        address: { "@type": "PostalAddress", streetAddress: e.venue || undefined, addressLocality: e.school || undefined, addressCountry: "NG" },
        ...(e.lat != null && e.lng != null ? { geo: { "@type": "GeoCoordinates", latitude: e.lat, longitude: e.lng } } : {}) },
      organizer: { "@type": "Person", name: d.organizer_name || "Porthio organiser", ...(d.organizer_username ? { url: `${SITE}/u/${d.organizer_username}` } : {}) },
      offers: (d.ticket_types || []).map((t) => ({ "@type": "Offer", name: t.name, price: (t.price_kobo / 100).toFixed(2), priceCurrency: "NGN", url: canonical, availability: "https://schema.org/InStock" })),
    };
    return {
      title: `${e.title} · Porthio`,
      description: clip([when, e.venue, price].filter(Boolean).join(" · ") + (e.description ? ". " + e.description : ""), 200),
      image, url: canonical, jsonld: ld, noindex: e.visibility !== "public" || !["published", "cancelled"].includes(e.status),
    };
  }
  if (kind === "u") {
    const p = await sb(env, "public_profile", { _username: id });
    if (!p || !p.username) return null;
    const bits = [p.bio, p.school, p.hosted_count ? `${p.hosted_count} event${p.hosted_count === 1 ? "" : "s"} hosted` : ""].filter(Boolean).join(" · ");
    return { title: `${p.display_name} (@${p.username}) · Porthio`, description: clip(bits || `See ${p.display_name}'s profile and events on Porthio.`, 200), image: pub(env, "avatars", p.avatar_path) || fallbackImg, url: `${SITE}/u/${p.username}`,
      jsonld: { "@context": "https://schema.org", "@type": "ProfilePage", mainEntity: { "@type": "Person", name: p.display_name, alternateName: "@" + p.username, description: p.bio || undefined, url: `${SITE}/u/${p.username}` } } };
  }
  if (kind === "j") {
    const rows = await sb(env, "invite_preview", { _code: id });
    const g = rows && rows[0];
    if (!g) return null;
    return { title: `Join ${g.name} on Porthio`, description: clip(`${g.member_count} members. ${g.description || "Tap to join the group chat."}`, 200), image: pub(env, "avatars", g.avatar_path) || fallbackImg, url: url.toString(), noindex: true };
  }
  const rows = await sb(env, "community_preview", { _code: id });
  const c = rows && rows[0];
  if (!c) return null;
  return { title: `${c.name} · Porthio community`, description: clip(`${c.member_count} members. ${c.description || "Tap to join."}`, 200), image: pub(env, "avatars", c.avatar_path) || fallbackImg, url: url.toString(), noindex: true };
}

function withMeta(page, meta) {
  const set = (prop, val, attr = "property") => ({ element(el) { el.setAttribute("content", val); } });
  let added = false;
  return new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(meta.title); } })
    .on('meta[name="description"]', set("description", meta.description))
    .on('meta[property="og:title"]', set("og:title", meta.title))
    .on('meta[property="og:description"]', set("og:description", meta.description))
    .on('meta[property="og:image"]', set("og:image", meta.image))
    .on('meta[name="twitter:card"], meta[name^="twitter:"], meta[property="og:url"], meta[property="og:type"]', { element(el) { el.remove(); } })
    .on("head", { element(el) {
      if (added) return; added = true;
      const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      const ld = meta.jsonld ? `<script type="application/ld+json">${JSON.stringify(meta.jsonld).replace(/</g, "\\u003c")}</script>` : "";
      el.append(`<link rel="canonical" href="${esc(meta.url)}">${meta.noindex ? '<meta name="robots" content="noindex">' : ""}${ld}<meta property="og:url" content="${esc(meta.url)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(meta.title)}"><meta name="twitter:description" content="${esc(meta.description)}"><meta name="twitter:image" content="${esc(meta.image)}">`, { html: true });
    } })
    .transform(new Response(page.body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } }));
}
