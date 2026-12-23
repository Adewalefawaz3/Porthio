// Paystack calls this after a payment, even if the buyer closed their browser.
// Set this URL in Paystack: Settings > API Keys & Webhooks > Webhook URL (live and test).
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
  const live = Deno.env.get("PAYSTACK_SECRET_KEY");
  const testKey = Deno.env.get("PAYSTACK_TEST_SECRET_KEY");
  if (!live && !testKey) return new Response("not configured", { status: 503 });
  const raw = await req.text();
  const given = req.headers.get("x-paystack-signature") || "";
  // live events are signed with the live key, test-mode events with the test key
  const isLive = !!live && same(await hmac512(live, raw), given);
  const isTest = !isLive && !!testKey && same(await hmac512(testKey, raw), given);
  if (!isLive && !isTest) return new Response("bad signature", { status: 401 });
  try {
    const ev = JSON.parse(raw);
    if (ev.event === "charge.success" && typeof ev.data?.reference === "string" && ev.data.reference.startsWith("gst_")) {
      const testRef = ev.data.reference.startsWith("gst_test_");
      if (testRef !== isTest) return new Response("ok"); // a test reference must come signed with the test key, and the other way round
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      const { data, error } = await admin.rpc(testRef ? "fulfil_test_order" : "fulfil_order", { _reference: ev.data.reference, _amount_kobo: ev.data.amount, _currency: ev.data.currency });
      if (error) { console.error(error); return new Response("retry", { status: 500 }); }
      console.log("fulfil", ev.data.reference, data);
      if (!testRef && data?.ok) await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/push`, { method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "sale", reference: ev.data.reference }) }).catch(() => {});
    }
  } catch (e) { console.error(e); }
  return new Response("ok");
});
