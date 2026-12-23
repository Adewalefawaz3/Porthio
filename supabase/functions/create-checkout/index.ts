// Starts a Paystack payment for one paid ticket.
// Secrets needed: PAYSTACK_SECRET_KEY, SITE_URL (comma list, e.g. https://porthio.com).
// Optional: PAYSTACK_TEST_SECRET_KEY (sk_test_...) lets organisers run a test checkout ({ test: true }).
// Test payments use Paystack's test mode: no real money, no ticket, not counted as sales.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "npm:@supabase/supabase-js@2";

const allowed = ["https://porthio.com,https://www.porthio.com,https://porthio.adewalefawaz3.workers.dev", Deno.env.get("SITE_URL") || ""].join(",").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
function cors(origin: string | null) {
  const o = origin && (allowed.length === 0 || allowed.includes(origin) || origin.startsWith("http://localhost")) ? origin : allowed[0] || "*";
  return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
}
const json = (body: unknown, status: number, h: Record<string, string>) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, h);
  try {
    const body = await req.json();
    const test = body?.test === true;
    const secret = Deno.env.get(test ? "PAYSTACK_TEST_SECRET_KEY" : "PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: test ? "Test payments aren't set up yet. Add the Paystack test secret key in Supabase." : "Payments are not set up yet." }, 503, h);
    const url = Deno.env.get("SUPABASE_URL")!;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: "Please sign in first." }, 401, h);

    const { ticket_type_id, return_url, ref } = body;
    if (typeof ticket_type_id !== "string") return json({ error: "Missing ticket." }, 400, h);
    let callback = (allowed[0] || "") + "/pay/return";
    try { const u = new URL(return_url); if (allowed.length === 0 || allowed.includes(u.origin) || u.origin.startsWith("http://localhost")) callback = u.origin + "/pay/return"; } catch { /* keep default */ }

    const reference = (test ? "gst_test_" : "gst_") + crypto.randomUUID().replace(/-/g, "");
    const { data: order, error } = test
      ? await admin.rpc("create_test_order", { _user: user.id, _type: ticket_type_id, _reference: reference })
      : await admin.rpc("create_order", { _user: user.id, _type: ticket_type_id, _reference: reference, _ref: typeof ref === "string" ? ref.slice(0, 12) : null });
    if (error) return json({ error: error.message }, 400, h);

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: order.email, amount: order.amount_kobo, currency: "NGN", reference, callback_url: callback,
        // organiser's payout account: Paystack sends their share straight to them and keeps Porthio's 4%
        ...(!test && order.subaccount ? { subaccount: order.subaccount, bearer: "subaccount" } : {}),
        metadata: { test, event_id: order.event_id, ticket_type_id, user_id: user.id, custom_fields: [{ display_name: "Event", variable_name: "event", value: order.event_title }, { display_name: "Ticket", variable_name: "ticket", value: order.ticket_name }] },
      }),
    });
    const out = await res.json();
    if (!res.ok || !out.status) {
      await admin.from("orders").update({ status: test ? "test_failed" : "failed", note: "paystack init failed" }).eq("reference", reference);
      return json({ error: "Could not start payment. Try again." }, 502, h);
    }
    return json({ authorization_url: out.data.authorization_url, reference }, 200, h);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again." }, 500, h);
  }
});
