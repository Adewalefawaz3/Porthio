// Web Push for Porthio: alerts on phones and computers even when Porthio is closed.
//   { action: "key" }                         -> the public key browsers subscribe with (made on first use)
//   { action: "message", message_id }        -> the sender's app asks to alert the rest of the group
//   { action: "call", group_id, call_id }    -> ring the group's phones
//   { action: "sale", reference } (server)   -> tell an organiser they sold a ticket (service role only)
//   { action: "transfer", ticket_id }        -> tell a friend you just sent them a ticket
//   { action: "drain" }                       -> scheduler (every 10 min): event reminders + waitlist offers.
//                                                Safe for anyone to call: it only sends what is due, once.
// Standard Web Push (RFC 8291 aes128gcm + VAPID), built on WebCrypto. The signing key lives in the
// push_config table, which only this function (service role) can read.
import { createClient } from "npm:@supabase/supabase-js@2";

const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

let vapid: { pub: string; key: CryptoKey } | null = null;
async function getVapid() {
  if (vapid) return vapid;
  let { data } = await admin.from("push_config").select("public_key, private_jwk").eq("id", 1).maybeSingle();
  if (!data) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    await admin.from("push_config").insert({ id: 1, public_key: b64u(raw), private_jwk: jwk });
    ({ data } = await admin.from("push_config").select("public_key, private_jwk").eq("id", 1).maybeSingle()); // keep whichever won a race
  }
  const key = await crypto.subtle.importKey("jwk", data!.private_jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  vapid = { pub: data!.public_key, key };
  return vapid;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };
async function sendOne(sub: Sub, payload: unknown, urgency = "high", ttl = 86400) {
  const v = await getVapid();
  // VAPID: a short signed note saying this push comes from Porthio
  const aud = new URL(sub.endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:support@porthio.com" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, enc.encode(`${head}.${body}`));
  const jwt = `${head}.${body}.${b64u(sig)}`;
  // Encrypt the message for this one browser (RFC 8291)
  const uaPub = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, cat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = cat(enc.encode(JSON.stringify(payload)), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, plain));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  const bodyBytes = cat(salt, rs, new Uint8Array([asPub.length]), asPub, cipher);
  const r = await fetch(sub.endpoint, {
    method: "POST",
    headers: { Authorization: `vapid t=${jwt}, k=${v.pub}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl), Urgency: urgency },
    body: bodyBytes,
  });
  if (r.status === 404 || r.status === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
  else if (r.ok) await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", sub.id);
  return r.status;
}

async function sendTo(userIds: string[], payload: unknown, urgency = "high", ttl = 86400) {
  if (!userIds.length) return 0;
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", userIds);
  const res = await Promise.allSettled((subs || []).map((s) => sendOne(s as Sub, payload, urgency, ttl)));
  return res.filter((x) => x.status === "fulfilled" && (x.value as number) < 300).length;
}

async function recipients(groupId: string, exclude: string) {
  const now = new Date().toISOString();
  const { data } = await admin.from("group_members").select("user_id, muted_until").eq("group_id", groupId).neq("user_id", exclude);
  return (data || []).filter((m) => !m.muted_until || m.muted_until < now).map((m) => m.user_id as string);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "key") return json({ key: (await getVapid()).pub });

    if (body.action === "drain") {
      const lagos = (iso: string) => new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", hour: "numeric", minute: "2-digit" });
      const { data: offers } = await admin.rpc("process_waitlists");
      let n = 0;
      for (const o of (offers || []) as any[]) {
        n += await sendTo([o.user_id], { title: "🎟️ A ticket is free for you", body: `${o.ticket_name} for ${o.title}. It's held for you for 30 minutes. Tap to get it.`, url: `/e/${o.event_id}`, tag: "wl-" + o.event_id }, "high", 1800);
      }
      const { data: rem } = await admin.rpc("due_reminders");
      let m = 0;
      for (const r of (rem || []) as any[]) {
        m += await sendTo([r.user_id], r.kind === "hour"
          ? { title: `⏰ ${r.title} starts soon`, body: `${lagos(r.starts_at)}${r.venue ? " · " + r.venue : ""}. Have your ticket ready at the gate.`, url: "/tickets", tag: "rem-" + r.event_id }
          : { title: `📅 ${r.title} is tomorrow`, body: `${lagos(r.starts_at)}${r.venue ? " · " + r.venue : ""}. Your ticket is in Porthio.`, url: "/tickets", tag: "rem-" + r.event_id }, "normal", 7200);
      }
      return json({ offers: (offers || []).length, reminders: (rem || []).length, sent: n + m });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (body.action === "sale") {
      if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return json({ error: "Not allowed" }, 403);
      const { data: o } = await admin.from("orders").select("event_id, amount_kobo, ticket_type_id, events(title, organizer_id), ticket_types(name)").eq("reference", body.reference).eq("status", "paid").maybeSingle();
      if (!o) return json({ sent: 0 });
      const ev = (o as any).events, tt = (o as any).ticket_types;
      const sent = await sendTo([ev.organizer_id], { title: "🎟️ Ticket sold", body: `${tt?.name || "A ticket"} for ${ev.title} · ₦${(o.amount_kobo / 100).toLocaleString("en-NG")}`, url: `/e/${o.event_id}/manage`, tag: "sale-" + o.event_id }, "normal");
      return json({ sent });
    }

    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: "Please sign in first." }, 401);
    const { data: me } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
    const who = me?.display_name || "Someone";

    if (body.action === "message") {
      const { data: m } = await admin.from("messages").select("id, group_id, user_id, kind, body, file_mime, created_at").eq("id", body.message_id).maybeSingle();
      if (!m || m.user_id !== user.id || Date.now() - new Date(m.created_at).getTime() > 5 * 60e3) return json({ sent: 0 });
      const { data: g } = await admin.from("groups").select("name, is_direct").eq("id", m.group_id).maybeSingle();
      const text = m.kind === "voice" ? "🎤 Voice note" : m.kind === "poll" ? "📊 Poll" : m.kind === "file" ? ((m.file_mime || "").startsWith("image/") ? "📷 Photo" : "📎 File") : m.kind === "announcement" ? "📣 " + (m.body || "") : m.body || "";
      const dm = !!g?.is_direct;
      // @mentions reach the person even when they muted the group
      const handles = [...new Set([...(m.body || "").matchAll(/@([a-z0-9._]{3,30})/gi)].map((x) => x[1].toLowerCase()))].slice(0, 20);
      let mentioned: string[] = [];
      if (!dm && handles.length) {
        const { data: ps } = await admin.from("profiles").select("id").in("username", handles);
        const ids = (ps || []).map((p) => p.id as string).filter((id) => id !== user.id);
        if (ids.length) {
          const { data: mem } = await admin.from("group_members").select("user_id").eq("group_id", m.group_id).in("user_id", ids);
          mentioned = (mem || []).map((x) => x.user_id as string);
        }
      }
      const rest = (await recipients(m.group_id, user.id)).filter((id) => !mentioned.includes(id));
      const sent = await sendTo(rest, { title: dm ? who : g?.name || "Porthio", body: (dm ? text : `${who}: ${text}`).slice(0, 180), url: `/g/${m.group_id}`, tag: "g-" + m.group_id })
        + await sendTo(mentioned, { title: `${who} mentioned you`, body: `in ${g?.name || "a group"}: ${text}`.slice(0, 180), url: `/g/${m.group_id}`, tag: "mention-" + m.id });
      return json({ sent });
    }
    if (body.action === "transfer") {
      const { data: tr } = await admin.from("ticket_transfers").select("to_user, created_at, tickets(event_id, events(title))").eq("ticket_id", body.ticket_id).eq("from_user", user.id).order("id", { ascending: false }).limit(1).maybeSingle();
      if (!tr || Date.now() - new Date(tr.created_at).getTime() > 5 * 60e3) return json({ sent: 0 });
      const t = (tr as any).tickets;
      const sent = await sendTo([tr.to_user as string], { title: `🎟️ ${who} sent you a ticket`, body: `${t?.events?.title || "An event"}. It's in your tickets now.`, url: "/tickets", tag: "tx-" + body.ticket_id });
      return json({ sent });
    }
    if (body.action === "call") {
      const { data: mem } = await admin.from("group_members").select("user_id").eq("group_id", body.group_id).eq("user_id", user.id).maybeSingle();
      if (!mem) return json({ error: "Not in this group" }, 403);
      // only ring for a call this person just started (stops repeat rings while a call is already live)
      const { data: call } = await admin.from("group_calls").select("id, created_at, ended_at, started_by").eq("id", body.call_id || "00000000-0000-0000-0000-000000000000").eq("group_id", body.group_id).maybeSingle();
      if (!call || call.started_by !== user.id || call.ended_at || Date.now() - new Date(call.created_at).getTime() > 60000) return json({ sent: 0, skipped: "not a new call" });
      const { data: g } = await admin.from("groups").select("name, is_direct").eq("id", body.group_id).maybeSingle();
      const sent = await sendTo(await recipients(body.group_id, user.id), { title: `📞 ${who} is calling`, body: g?.is_direct ? "Private voice call. Tap to answer." : `Voice call in ${g?.name || "your group"}. Tap to answer.`, url: `/g/${body.group_id}?call=1`, tag: "call-" + (body.call_id || body.group_id), call: true }, "high", 60);
      return json({ sent });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong." }, 500);
  }
});
