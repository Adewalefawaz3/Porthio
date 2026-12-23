import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { supabase } from "../lib/supabase";

type Bank = { code: string; name: string };
type Found = Bank & { account_name: string };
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

// Banks most organisers use, shown as quick picks
const POPULAR = [/^OPay/i, /^PalmPay/i, /Moniepoint/i, /^Kuda/i, /^Access Bank$/i, /^Guaranty Trust/i, /^First Bank/i, /^United Bank/i, /^Zenith/i, /^Wema/i];
const short = (n: string) => n.replace(/ (Bank|Digital Services|Microfinance Bank|MFB|Limited|Nigeria|Plc|Ltd).*$/i, "").replace(/^Guaranty Trust$/i, "GTBank").replace(/^United$/i, "UBA");

/** Where an organiser's ticket money goes. Saved as a Paystack subaccount; Porthio keeps 4%. */
export default function Payouts() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get("next");
  const [saved, setSaved] = useState<Saved | undefined>(undefined);
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [acct, setAcct] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [manual, setManual] = useState(false);
  const [q, setQ] = useState("");
  const [bank, setBank] = useState<Bank | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"" | "check" | "save">("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    supabase.from("organizer_payouts").select("bank_name, account_name, account_last4, updated_at").maybeSingle().then(({ data }) => { setSaved(data as Saved); setEditing(!data); });
    call<{ banks: Bank[] }>({ action: "banks" }).then((r) => setBanks(r.banks)).catch((e) => { setBanks([]); toast(e.message, "err"); });
  }, []);

  const popular = useMemo(() => POPULAR.map((re) => (banks || []).find((b) => re.test(b.name))).filter(Boolean) as Bank[], [banks]);
  const matches = useMemo(() => (banks || []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8), [banks, q]);

  // 10 digits in: find which bank(s) this account belongs to
  useEffect(() => {
    setFound(null); setBank(null); setName(""); setManual(false);
    if (!/^\d{10}$/.test(acct)) return;
    setFinding(true);
    const t = setTimeout(() => call<{ found: Found[] }>({ action: "find", account_number: acct })
      .then((r) => { setFound(r.found); if (r.found.length === 1) { setBank(r.found[0]); setName(r.found[0].account_name); } if (!r.found.length) setManual(true); })
      .catch(() => setManual(true)).finally(() => setFinding(false)), 250);
    return () => clearTimeout(t);
  }, [acct]);

  // a bank picked by hand: check the account name with Paystack
  async function pickBank(b: Bank) {
    setBank(b); setName(""); setQ("");
    if (!/^\d{10}$/.test(acct)) return;
    setBusy("check");
    try { const r = await call<{ account_name: string }>({ action: "resolve", bank_code: b.code, account_number: acct }); setName(r.account_name); }
    catch (e) { toast((e as Error).message, "err"); }
    setBusy("");
  }

  async function save() {
    if (!bank || !name) return;
    setBusy("save");
    try {
      const r = await call<{ bank_name: string; account_name: string; account_last4: string }>({ action: "save", bank_code: bank.code, account_number: acct });
      setSaved({ ...r, updated_at: new Date().toISOString() }); setEditing(false); setAcct(""); setBank(null);
      toast("Payout account saved", "ok");
      if (next && next.startsWith("/")) nav(next, { replace: true });
    } catch (e) { toast((e as Error).message, "err"); }
    setBusy("");
  }

  return (
    <Shell hideNav>
      <PageHead title="Payout account" back={next && next.startsWith("/") ? next : "/me"} />
      <div className="page narrow stack payout-page">
        <div className="payout-intro">
          <span className="tile t-green"><Icon name="ticket" size={20} /></span>
          <p>Ticket money goes straight to this account through Paystack, usually the next working day. Porthio keeps 4% of paid tickets. Free tickets cost nothing.</p>
        </div>

        {saved === undefined ? <Spinner /> : saved && !editing ? (
          <div className="card payout-card">
            <span className="tile t-green"><Icon name="check" size={20} /></span>
            <span className="grow"><strong>{saved.account_name}</strong><small className="muted block">{saved.bank_name} •••• {saved.account_last4}</small></span>
            <button className="btn sm" onClick={() => setEditing(true)}>Change</button>
          </div>
        ) : (
          <div className="card stack">
            <label className="field"><span>Account number</span>
              <span className="ifield"><Icon name="lock" size={17} />
                <input className="acct-input" inputMode="numeric" value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="10-digit account number" autoComplete="off" autoFocus />
              </span>
            </label>

            {finding && <div className="row gap muted small"><span className="mini-spin" /> Finding your bank…</div>}

            {found && found.length > 1 && !finding && (
              <div className="field"><span>Which one is yours?</span>
                <div className="found-list">
                  {found.map((f) => (
                    <button type="button" key={f.code} className={"found-item" + (bank?.code === f.code ? " on" : "")} onClick={() => { setBank(f); setName(f.account_name); }}>
                      <strong>{f.account_name}</strong><small>{f.name}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/^\d{10}$/.test(acct) && !finding && (manual || (found && !bank)) && (
              <div className="field"><span>Bank</span>
                {found && found.length === 0 && <small className="muted">We couldn't detect the bank. Pick it below.</small>}
                <div className="chips wrap-chips">
                  {popular.map((b) => <button type="button" key={b.code} className={"chip" + (bank?.code === b.code ? " on" : "")} onClick={() => pickBank(b)}>{short(b.name)}</button>)}
                </div>
                <span className="ifield"><Icon name="search" size={17} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={banks ? "Search all banks" : "Loading banks…"} disabled={!banks} /></span>
                {q && <div className="bank-list">{matches.map((b) => <button type="button" key={b.code} onClick={() => pickBank(b)}>{b.name}</button>)}{!matches.length && <small className="muted">No bank called "{q}"</small>}</div>}
              </div>
            )}

            {busy === "check" && <div className="row gap muted small"><span className="mini-spin" /> Checking the account name…</div>}
            {bank && name && (
              <div className="acct-ok">
                <span className="tile t-green"><Icon name="check" size={18} /></span>
                <span className="grow"><strong>{name}</strong><small className="muted block">{bank.name} •••• {acct.slice(-4)}</small></span>
                {(found?.length || 0) <= 1 && <button type="button" className="link small" onClick={() => { setBank(null); setName(""); setManual(true); }}>Not you?</button>}
              </div>
            )}

            <button className="btn primary block lg" disabled={!name || !bank || busy !== ""} onClick={save}>{busy === "save" ? "Saving…" : "Save payout account"}</button>
            {saved && <button className="btn ghost block" onClick={() => setEditing(false)}>Keep current account</button>}
            <small className="muted center">Use an account in your name or your business's name.</small>
          </div>
        )}
      </div>
    </Shell>
  );
}
