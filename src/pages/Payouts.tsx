import { useEffect, useMemo, useState } from "react";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { supabase } from "../lib/supabase";

type Bank = { code: string; name: string };
type Saved = { bank_name: string; account_name: string; account_last4: string; updated_at: string } | null;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("payouts", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* keep */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** Where an organiser's ticket money goes. Saved as a Paystack subaccount; Porthio keeps 4%. */
export default function Payouts() {
  const [saved, setSaved] = useState<Saved | undefined>(undefined);
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [q, setQ] = useState("");
  const [bank, setBank] = useState<Bank | null>(null);
  const [acct, setAcct] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"" | "check" | "save">("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    supabase.from("organizer_payouts").select("bank_name, account_name, account_last4, updated_at").maybeSingle().then(({ data }) => { setSaved(data as Saved); setEditing(!data); });
    call<{ banks: Bank[] }>({ action: "banks" }).then((r) => setBanks(r.banks)).catch((e) => { setBanks([]); toast(e.message, "err"); });
  }, []);

  const matches = useMemo(() => (banks || []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8), [banks, q]);

  // check the name as soon as 10 digits and a bank are in
  useEffect(() => {
    setName("");
    if (!bank || !/^\d{10}$/.test(acct)) return;
    setBusy("check");
    const t = setTimeout(() => call<{ account_name: string }>({ action: "resolve", bank_code: bank.code, account_number: acct })
      .then((r) => setName(r.account_name)).catch((e) => toast(e.message, "err")).finally(() => setBusy("")), 300);
    return () => clearTimeout(t);
  }, [bank, acct]);

  async function save() {
    if (!bank || !name) return;
    setBusy("save");
    try {
      const r = await call<{ bank_name: string; account_name: string; account_last4: string }>({ action: "save", bank_code: bank.code, account_number: acct });
      setSaved({ ...r, updated_at: new Date().toISOString() }); setEditing(false); setAcct(""); setBank(null); setQ("");
      toast("Payout account saved", "ok");
    } catch (e) { toast((e as Error).message, "err"); }
    setBusy("");
  }

  return (
    <Shell hideNav>
      <PageHead title="Payout account" back="/me" />
      <div className="page narrow stack">
        <p className="muted">When you sell tickets, Paystack sends the money straight to this bank account. Porthio keeps 4% of each paid ticket. Free tickets cost nothing.</p>
        {saved === undefined ? <Spinner /> : saved && !editing ? (
          <div className="card payout-card">
            <span className="tile t-green"><Icon name="check" size={20} /></span>
            <span className="grow"><strong>{saved.account_name}</strong><small className="muted block">{saved.bank_name} •••• {saved.account_last4}</small></span>
            <button className="btn sm" onClick={() => setEditing(true)}>Change</button>
          </div>
        ) : (
          <div className="card stack">
            <label className="field"><span>Bank</span>
              {bank ? (
                <button type="button" className="input-like" onClick={() => { setBank(null); setQ(""); }}>{bank.name}<Icon name="x" size={16} /></button>
              ) : (
                <>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={banks ? "Search your bank" : "Loading banks…"} disabled={!banks} />
                  {q && <div className="bank-list">{matches.map((b) => <button type="button" key={b.code} onClick={() => setBank(b)}>{b.name}</button>)}{!matches.length && <small className="muted">No bank matches "{q}"</small>}</div>}
                </>
              )}
            </label>
            <label className="field"><span>Account number</span>
              <input inputMode="numeric" value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="10 digits" autoComplete="off" />
            </label>
            {busy === "check" && <small className="muted">Checking the account name…</small>}
            {name && <div className="notice ok"><Icon name="check" size={16} /> <b>{name}</b></div>}
            <button className="btn primary block" disabled={!name || busy !== ""} onClick={save}>{busy === "save" ? "Saving…" : "Save payout account"}</button>
            {saved && <button className="btn ghost block" onClick={() => setEditing(false)}>Keep current account</button>}
            <small className="muted">Make sure the name matches you or your business. Paystack pays out on its normal schedule (usually the next working day).</small>
          </div>
        )}
      </div>
    </Shell>
  );
}
