// Paystack calls this after a payment, even if the buyer closed their browser.
// Set this URL in Paystack: Settings > API Keys & Webhooks > Webhook URL.
import { createClient } from "npm:@supabase/supabase-js@2";

async function hmac512(key: string, body: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return new Response("not configured", { status: 503 });
  const raw = await req.text();
  const given = req.headers.get("x-paystack-signature") || "";
  if (!same(await hmac512(secret, raw), given)) return new Response("bad signature", { status: 401 });
  try {
    const ev = JSON.parse(raw);
    if (ev.event === "charge.success" && typeof ev.data?.reference === "string" && ev.data.reference.startsWith("gst_")) {
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      const { data, error } = await admin.rpc("fulfil_order", { _reference: ev.data.reference, _amount_kobo: ev.data.amount, _currency: ev.data.currency });
      if (error) { console.error(error); return new Response("retry", { status: 500 }); }
      console.log("fulfil", ev.data.reference, data);
    }
  } catch (e) { console.error(e); }
  return new Response("ok");
});
