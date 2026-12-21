// Porthio Worker: serves the app (static files in ./dist) plus one tiny endpoint.
// GET /api/where -> the visitor's approximate city/country from Cloudflare (used for the Signed-in devices list).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/where") {
      const cf = request.cf || {};
      const body = JSON.stringify({ city: cf.city || null, region: cf.region || null, country: cf.country || null });
      return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    return env.ASSETS.fetch(request);
  },
};
