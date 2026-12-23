// QR sign-in for shared and café computers (like WhatsApp Web).
//   computer: start  -> shows a QR code + a 2-digit number, then polls
//   phone:    info   -> "Sign in on this computer?" with the device and 3 numbers to pick from
//   phone:    approve (with the matching number) or decline
//   computer: poll   -> gets a one-time sign-in token and is signed in (shared-device mode)
// Number matching stops someone tricking you into scanning their QR from far away.
import { createClient } from "npm:@supabase/supabase-js@2";

const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const UUID = /^[0-9a-f-]{36}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === "start") {
      await admin.from("login_requests").delete().lt("expires_at", new Date(Date.now() - 10 * 60e3).toISOString());
      const secret = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      const match = 10 + (crypto.getRandomValues(new Uint8Array(1))[0] % 90);
      const device = typeof body.device === "string" ? body.device.slice(0, 120) : null;
      const place = typeof body.place === "string" ? body.place.slice(0, 120) : null;
      const { data, error } = await admin.from("login_requests").insert({ secret_hash: await sha(secret), match_code: match, device, place }).select("id, expires_at").single();
      if (error) throw error;
      return json({ id: data.id, secret, match, expires_at: data.expires_at });
    }

    if (typeof body.id !== "string" || !UUID.test(body.id)) return json({ error: "That code has expired. Show a new one." }, 400);
    const { data: r } = await admin.from("login_requests").select("*").eq("id", body.id).maybeSingle();
    const live = r && new Date(r.expires_at).getTime() > Date.now();

    if (action === "poll") {
      if (!r || typeof body.secret !== "string" || (await sha(body.secret)) !== r.secret_hash) return json({ status: "expired" });
      if (r.status === "approved" && r.token_hash) {
        await admin.from("login_requests").update({ status: "used", token_hash: null }).eq("id", r.id).eq("status", "approved");
        return json({ status: "approved", token_hash: r.token_hash });
      }
      if (r.status === "declined") return json({ status: "declined" });
      return json({ status: live && r.status === "waiting" ? "waiting" : "expired" });
    }

    // phone side: must be signed in
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: "Sign in on your phone first." }, 401);
    if (!r || !live || r.status !== "waiting") return json({ error: "This code has expired or was already used. Show a new code on the computer." }, 410);

    if (action === "info") {
      const opts = new Set<number>([r.match_code]);
      while (opts.size < 3) opts.add(10 + (crypto.getRandomValues(new Uint8Array(1))[0] % 90));
      return json({ device: r.device, place: r.place, created_at: r.created_at, choices: [...opts].sort(() => Math.random() - 0.5) });
    }
    if (action === "decline") {
      await admin.from("login_requests").update({ status: "declined" }).eq("id", r.id);
      return json({ ok: true });
    }
    if (action === "approve") {
      if (Number(body.match) !== r.match_code) {
        await admin.from("login_requests").update({ status: "declined" }).eq("id", r.id);
        return json({ error: "That number didn't match, so we blocked this sign-in. Show a new code on the computer and try again." }, 403);
      }
      if (!user.email) return json({ error: "Your account has no email address." }, 400);
      const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
      if (error || !link?.properties?.hashed_token) throw error || new Error("no token");
      await admin.from("login_requests").update({ status: "approved", user_id: user.id, token_hash: link.properties.hashed_token }).eq("id", r.id).eq("status", "waiting");
      return json({ ok: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
