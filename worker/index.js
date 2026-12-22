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
    return env.ASSETS.fetch(request);
  },
};
