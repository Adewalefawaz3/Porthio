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
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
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
    return {
      title: `${e.title} · Porthio`,
      description: clip([when, e.venue, price].filter(Boolean).join(" · ") + (e.description ? ". " + e.description : ""), 200),
      image: pub(env, "event-posters", e.poster_path) || fallbackImg,
      url: url.toString(),
    };
  }
  if (kind === "u") {
    const p = await sb(env, "public_profile", { _username: id });
    if (!p || !p.username) return null;
    const bits = [p.bio, p.school, p.hosted_count ? `${p.hosted_count} event${p.hosted_count === 1 ? "" : "s"} hosted` : ""].filter(Boolean).join(" · ");
    return { title: `${p.display_name} (@${p.username}) · Porthio`, description: clip(bits || `See ${p.display_name}'s profile and events on Porthio.`, 200), image: pub(env, "avatars", p.avatar_path) || fallbackImg, url: url.toString() };
  }
  if (kind === "j") {
    const rows = await sb(env, "invite_preview", { _code: id });
    const g = rows && rows[0];
    if (!g) return null;
    return { title: `Join ${g.name} on Porthio`, description: clip(`${g.member_count} members. ${g.description || "Tap to join the group chat."}`, 200), image: pub(env, "avatars", g.avatar_path) || fallbackImg, url: url.toString() };
  }
  const rows = await sb(env, "community_preview", { _code: id });
  const c = rows && rows[0];
  if (!c) return null;
  return { title: `${c.name} · Porthio community`, description: clip(`${c.member_count} members. ${c.description || "Tap to join."}`, 200), image: pub(env, "avatars", c.avatar_path) || fallbackImg, url: url.toString() };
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
      el.append(`<meta property="og:url" content="${esc(meta.url)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(meta.title)}"><meta name="twitter:description" content="${esc(meta.description)}"><meta name="twitter:image" content="${esc(meta.image)}">`, { html: true });
    } })
    .transform(new Response(page.body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } }));
}
