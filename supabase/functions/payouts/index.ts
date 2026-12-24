// Organiser payout account (Paystack subaccount): list banks, check an account name, save.
// Secrets needed: PAYSTACK_SECRET_KEY (set in Supabase). Porthio keeps 4% of each paid ticket;
// the rest is settled by Paystack straight to the organiser's bank.
import { createClient } from "npm:@supabase/supabase-js@2";

const PLATFORM_PERCENT = 4;
const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: h });
let banksCache: { at: number; list: unknown[] } | null = null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  try {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: "Payments are not set up yet." }, 503);
    const ps = (path: string, init: RequestInit = {}) =>
      fetch("https://api.paystack.co" + path, { ...init, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" } }).then((r) => r.json());

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: "Please sign in first." }, 401);

    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === "banks") {
      if (!banksCache || Date.now() - banksCache.at > 6 * 3600e3) {
        const out = await ps("/bank?country=nigeria&currency=NGN&perPage=200");
        const list = (out.data || []).filter((b: any) => b.active !== false && !b.is_deleted).map((b: any) => ({ code: b.code, name: b.name }));
        banksCache = { at: Date.now(), list };
      }
      return json({ banks: banksCache.list });
    }

    // Porthio admins: every organiser payout account, with Paystack's verified flag. Paystack holds
    // the first payout to an unverified subaccount, so these need verifying in the Paystack dashboard.
    if (action === "admin_list") {
      const { data: isAdmin } = await admin.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
      if (!isAdmin) return json({ error: "Admins only" }, 403);
      const { data: rows } = await admin.from("organizer_payouts").select("user_id, bank_name, account_name, account_last4, subaccount_code, updated_at");
      const { data: people } = await admin.from("profiles").select("id, display_name, username").in("id", (rows || []).map((r: any) => r.user_id));
      const who = new Map((people || []).map((p: any) => [p.id, p]));
      const list = await Promise.all((rows || []).map(async (r: any) => {
        r.profiles = who.get(r.user_id);
        const sub = r.subaccount_code ? await ps(`/subaccount/${r.subaccount_code}`).catch(() => null) : null;
        const { data: paid } = await admin.from("orders").select("amount_kobo, fee_kobo, events!inner(organizer_id)").eq("status", "paid").eq("events.organizer_id", r.user_id);
        const gross = (paid || []).reduce((n: number, o: any) => n + o.amount_kobo, 0);
        const fee = (paid || []).reduce((n: number, o: any) => n + o.fee_kobo, 0);
        return {
          user_id: r.user_id, name: r.profiles?.display_name, username: r.profiles?.username, bank_name: r.bank_name, account_name: r.account_name,
          account_last4: r.account_last4, subaccount_code: r.subaccount_code, updated_at: r.updated_at,
          verified: sub?.data ? !!sub.data.is_verified : null, active: sub?.data ? sub.data.active !== false : null,
          sales: (paid || []).length, gross_kobo: gross, organiser_kobo: gross - fee,
        };
      }));
      list.sort((a, b) => Number(a.verified === true) - Number(b.verified === true));
      return json({ payouts: list });
    }

    const acct = String(body.account_number || "").replace(/\D/g, "");
    const bank = String(body.bank_code || "");
    // "find": the organiser typed only the account number. Try the banks it could belong to and
    // return the ones where Paystack finds an account name, so they can just tap theirs.
    if (action === "find") {
      if (!/^\d{10}$/.test(acct)) return json({ error: "Enter the 10-digit account number." }, 400);
      if (!banksCache) {
        const out = await ps("/bank?country=nigeria&currency=NGN&perPage=200");
        banksCache = { at: Date.now(), list: (out.data || []).filter((b: any) => b.active !== false && !b.is_deleted).map((b: any) => ({ code: b.code, name: b.name })) };
      }
      const all = banksCache.list as { code: string; name: string }[];
      const pick = (re: RegExp) => all.find((b) => re.test(b.name));
      // phone-number accounts (OPay, PalmPay, Moniepoint, Kuda) don't follow the NUBAN check digit, so always try them
      const fintechs = [/^OPay/i, /^PalmPay/i, /Moniepoint/i, /^Kuda/i].map(pick).filter(Boolean) as { code: string; name: string }[];
      // classic banks: keep only those whose NUBAN check digit matches this number
      const W = [3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3];
      const nubanOk = (code: string) => {
        if (!/^\d{3}$/.test(code)) return false;
        const d = (code + acct.slice(0, 9)).split("").map(Number);
        const sum = d.reduce((n, x, i) => n + x * W[i], 0);
        return ((10 - (sum % 10)) % 10) === Number(acct[9]);
      };
      const classic = all.filter((b) => nubanOk(b.code)).slice(0, 8);
      const tries = [...fintechs, ...classic.filter((b) => !fintechs.some((f) => f.code === b.code))].slice(0, 12);
      const results = await Promise.allSettled(tries.map(async (b) => {
        const r = await ps(`/bank/resolve?account_number=${acct}&bank_code=${encodeURIComponent(b.code)}`);
        if (r.status && r.data?.account_name) return { code: b.code, name: b.name, account_name: r.data.account_name };
        throw new Error("no");
      }));
      const found = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<unknown>).value);
      return json({ found });
    }

    if (action === "resolve" || action === "save") {
      if (!/^\d{10}$/.test(acct) || !bank) return json({ error: "Enter the 10-digit account number and pick a bank." }, 400);
      const r = await ps(`/bank/resolve?account_number=${acct}&bank_code=${encodeURIComponent(bank)}`);
      if (!r.status || !r.data?.account_name) return json({ error: "We couldn't find that account. Check the number and bank." }, 400);
      if (action === "resolve") return json({ account_name: r.data.account_name });

      const { data: prof } = await admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
      const { data: existing } = await admin.from("organizer_payouts").select("subaccount_code").eq("user_id", user.id).maybeSingle();
      const payload = {
        business_name: `${(prof?.display_name || r.data.account_name).slice(0, 60)} (Porthio)`,
        settlement_bank: bank, account_number: acct, percentage_charge: PLATFORM_PERCENT,
        description: `Porthio organiser ${user.id}`,
      };
      const sub = existing?.subaccount_code
        ? await ps(`/subaccount/${existing.subaccount_code}`, { method: "PUT", body: JSON.stringify(payload) })
        : await ps("/subaccount", { method: "POST", body: JSON.stringify(payload) });
      if (!sub.status) return json({ error: sub.message || "Paystack couldn't save this account. Try again." }, 400);
      const banks = banksCache?.list as { code: string; name: string }[] | undefined;
      const bankName = sub.data?.settlement_bank || banks?.find((b) => b.code === bank)?.name || "Bank";
      const row = { user_id: user.id, bank_code: bank, bank_name: bankName, account_name: r.data.account_name, account_last4: acct.slice(-4), subaccount_code: sub.data.subaccount_code || existing?.subaccount_code, updated_at: new Date().toISOString() };
      const { error } = await admin.from("organizer_payouts").upsert(row);
      if (error) throw error;
      return json({ ok: true, bank_name: row.bank_name, account_name: row.account_name, account_last4: row.account_last4 });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
