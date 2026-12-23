// Deletes the signed-in person's account (Profile → Delete account).
// Their profile becomes "Deleted user", they leave every group and community (ownership passes to the
// next admin), their photos are removed and the sign-in is deleted. Messages they sent stay in the chats
// under "Deleted user". Refuses while they host an upcoming event that has tickets.
import { createClient } from "npm:@supabase/supabase-js@2";

const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: "Please sign in first." }, 401);
    const { confirm } = await req.json().catch(() => ({}));
    if (confirm !== "DELETE") return json({ error: "Type DELETE to confirm." }, 400);

    const { error } = await admin.rpc("delete_account_data", { _user: user.id });
    if (error) return json({ error: error.message }, 409);

    // profile photos
    const { data: files } = await admin.storage.from("avatars").list(user.id, { limit: 100 });
    if (files && files.length) await admin.storage.from("avatars").remove(files.map((f) => `${user.id}/${f.name}`));

    const { error: e2 } = await admin.auth.admin.deleteUser(user.id, true); // soft delete keeps message history consistent
    if (e2) { console.error(e2); return json({ error: "Your data was removed but the sign-in couldn't be closed. Try again." }, 500); }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
