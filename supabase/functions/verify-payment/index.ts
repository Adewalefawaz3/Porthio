// Called when a buyer comes back from Paystack. Asks Paystack directly whether the
// payment succeeded, then issues the ticket. Safe to call many times.
import { createClient } from "npm:@supabase/supabase-js@2";

const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
const notifySale = (reference: string) => fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/push`, { method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "sale", reference }) }).catch(() => {});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  try {
    const { reference } = await req.json();
    if (typeof reference !== "string" || !/^gst_(test_)?[a-f0-9]{32}$/.test(reference)) return json({ ok: false, status: "invalid", message: "Unknown payment." }, 400);
    const test = reference.startsWith("gst_test_");
    const secret = Deno.env.get(test ? "PAYSTACK_TEST_SECRET_KEY" : "PAYSTACK_SECRET_KEY");
    if (!secret) return json({ ok: false, message: "Payments are not set up yet." }, 503);
    const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${secret}` } });
    const out = await res.json();
    if (!res.ok || !out.status) return json({ ok: false, status: "pending" });
    const status = out.data.status as string;
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    if (status !== "success") {
      if (["failed", "abandoned", "reversed"].includes(status)) await admin.from("orders").update({ status: test ? "test_failed" : "failed", note: status }).eq("reference", reference).eq("status", test ? "test_pending" : "pending");
      return json({ ok: false, test, status, message: status === "abandoned" ? "Payment was not completed." : undefined });
    }
    const { data, error } = await admin.rpc(test ? "fulfil_test_order" : "fulfil_order", { _reference: reference, _amount_kobo: out.data.amount, _currency: out.data.currency });
    if (error) throw error;
    if (!test && data?.ok) await notifySale(reference); // "Ticket sold" alert for the organiser
    return json({ ...data, status });
  } catch (e) {
    console.error(e);
    return json({ ok: false, status: "pending" }, 500);
  }
});
