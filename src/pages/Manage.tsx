import { STATUS_LABEL } from "./Events";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Empty, Icon, Spinner, Tabs, toast } from "../components/ui";
import { PAYMENTS_ENABLED, errText, rpc, supabase } from "../lib/supabase";
import { dateTime, naira, shareOrCopy } from "../lib/util";

type T = "overview" | "tickets" | "people" | "promoters" | "helpers";

export default function Manage() {
  const { id = "" } = useParams();
  const [d, setD] = useState<any>(undefined);
  const [tab, setTab] = useState<T>("overview");
  const load = useCallback(() => rpc<any>("event_detail", { _id: id }).then(setD).catch(() => setD(null)), [id]);
  useEffect(() => { load(); }, [load]);
  if (d === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!d || !d.is_manager) return <Shell><div className="page narrow center"><h2>Not available</h2><p className="muted">Only the organiser and helpers can manage this event.{d?.can_scan ? " You can still scan tickets." : ""}</p>{d?.can_scan && <Link className="btn primary" to={`/scan/${id}`}>Scan tickets</Link>}<Link className="btn" to="/events">Events</Link></div></Shell>;
  const org = d.is_organizer;
  const items: { id: T; label: string }[] = org
    ? [{ id: "overview", label: "Overview" }, { id: "tickets", label: "Tickets" }, { id: "people", label: "Guests" }, { id: "promoters", label: "Promo" }, { id: "helpers", label: "Team" }]
    : [{ id: "people", label: "Guests" }];
  const current = org ? tab : "people";
  return (
    <Shell hideNav>
      <PageHead title={d.event.title} back="/events?tab=mine" action={<Link to={`/scan/${id}`} className="btn primary sm"><Icon name="scan" size={18} /> Scan</Link>} />
      <div className="page">
        <Tabs value={current} onChange={setTab} items={items} />
        {current === "overview" && <Overview d={d} reload={load} />}
        {current === "tickets" && <TicketTypes id={id} reload={load} />}
        {current === "people" && <People id={id} />}
        {current === "promoters" && <Promoters id={id} />}
        {current === "helpers" && <Helpers id={id} />}
      </div>
    </Shell>
  );
}

function Overview({ d, reload }: { d: any; reload: () => void }) {
  const e = d.event;
  const nav = useNavigate();
  const [sales, setSales] = useState<any[] | null>(null);
  useEffect(() => { rpc<any[]>("event_sales", { _event: e.id }).then(setSales).catch(() => setSales([])); }, [e.id]);
  async function setStatus(status: string) {
    const first = status === "published" && !e.approved_at;
    const msg = first ? "Send this event for review? The Porthio team checks new events, usually within a few hours, then it goes live." : status === "published" ? "Publish this event again? People can see it and get tickets." : status === "cancelled" ? "Cancel this event? Ticket holders will see it as cancelled. Refunds are handled by you." : "Hide this event? It goes back to draft.";
    if (!confirm(msg)) return;
    const { error } = await supabase.from("events").update({ status }).eq("id", e.id);
    if (error && /bank account|payout/i.test(error.message)) {
      toast("Add your payout account first. You'll come straight back here.", "info");
      return nav(`/me/payouts?next=${encodeURIComponent(`/e/${e.id}/manage`)}`);
    }
    if (error) return toast(errText(error), "err");
    toast(first ? "Sent for review. We'll publish it once it's checked." : "Updated", "ok"); reload();
  }
  const gross = (sales || []).reduce((n, s) => n + Number(s.gross_kobo), 0);
  const fee = (sales || []).reduce((n, s) => n + Number(s.fee_kobo), 0);
  const link = `${window.location.origin}/e/${e.id}`;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between"><strong>Status</strong><span className={"pill st-" + e.status + (e.status === "published" ? " accent" : "")}>{STATUS_LABEL[e.status] || e.status}</span></div>
        {e.status === "pending" && <div className="notice">In review. The Porthio team checks new events before they go live. You'll see it here once it's approved.</div>}
        {e.status === "rejected" && <div className="notice err"><b>Needs changes.</b> {e.review_note || "Edit the details and send it again."}</div>}
        <PayoutNotice />
        <small className="muted ev-when"><Icon name="calendar" size={13} /> {dateTime(e.starts_at)}{e.venue ? " · " + e.venue : ""}</small>
        <div className="row gap wrap">
          {(e.status === "draft" || e.status === "rejected") && <button className="btn primary sm" onClick={() => setStatus("published")}>{e.approved_at ? "Publish" : "Send for review"}</button>}
          {e.status === "pending" && <button className="btn sm" onClick={() => setStatus("draft")}>Withdraw</button>}
          {e.status === "published" && <button className="btn sm" onClick={() => setStatus("draft")}>Unpublish</button>}
          {e.status !== "cancelled" && <button className="btn sm danger" onClick={() => setStatus("cancelled")}>Cancel event</button>}
          <Link className="btn sm" to={`/e/${e.id}/edit`}>Edit details</Link>
          <Link className="btn sm" to={`/e/${e.id}`}>View page</Link>
          <button className="btn sm" onClick={() => shareOrCopy(e.title, link).then((r) => r === "copied" && toast("Link copied"))}><Icon name="share" size={16} /> Share link</button>
        </div>
      </div>
      <div className="card">
        <h3>Sales</h3>
        {!sales ? <Spinner /> : (
          <table className="table">
            <thead><tr><th>Ticket</th><th>Issued</th><th>In</th><th>Paid</th></tr></thead>
            <tbody>{sales.map((s) => <tr key={s.type_id}><td>{s.name}<br /><small className="muted">{naira(s.price_kobo)}</small></td><td>{s.issued}/{s.quantity}</td><td>{s.checked_in}</td><td>{Number(s.gross_kobo) ? naira(Number(s.gross_kobo)) : "–"}</td></tr>)}</tbody>
          </table>
        )}
        {gross > 0 && (
          <div className="money">
            <div className="row between"><span>Ticket sales</span><strong>{naira(gross)}</strong></div>
            <div className="row between"><span>Porthio fee</span><span>-{naira(fee)}</span></div>
            <div className="row between"><span>Your payout</span><strong>{naira(gross - fee)}</strong></div>
            <small className="muted">Paystack sends your share straight to your payout account, usually the next working day. Paystack's own charges are separate.</small>
          </div>
        )}
      </div>
      <SalesByDay eventId={e.id} sales={sales} />
      {sales && sales.some((s) => s.price_kobo > 0) && <TestCheckout eventId={e.id} types={sales.filter((s) => s.price_kobo > 0)} />}
    </div>
  );
}

/** Tickets per day, check-ins and money in, at a glance. */
function SalesByDay({ eventId, sales }: { eventId: string; sales: any[] | null }) {
  const [days, setDays] = useState<{ day: string; tickets: number; gross_kobo: number; checked_in: number }[] | null>(null);
  useEffect(() => { rpc<any[]>("event_sales_daily", { _event: eventId }).then(setDays).catch(() => setDays([])); }, [eventId]);
  if (!days) return null;
  const issued = (sales || []).reduce((n, s) => n + Number(s.issued), 0);
  const cap = (sales || []).reduce((n, s) => n + Number(s.quantity), 0);
  const inside = (sales || []).reduce((n, s) => n + Number(s.checked_in), 0);
  const last = days.slice(-14);
  const max = Math.max(1, ...last.map((d) => d.tickets));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  const todayN = days.find((d) => d.day === today)?.tickets || 0;
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>At a glance</h3>
      <div className="kpis">
        <div><b>{issued}</b><small>of {cap} tickets out</small></div>
        <div><b>{todayN}</b><small>today</small></div>
        <div><b>{inside}</b><small>checked in</small></div>
        <div><b>{cap ? Math.round((issued / cap) * 100) : 0}%</b><small>sold</small></div>
      </div>
      {last.length > 0 ? (
        <div className="bars" role="img" aria-label={`Tickets per day for the last ${last.length} days`}>
          {last.map((d) => (
            <div key={d.day} className="bar-col" title={`${d.day}: ${d.tickets} tickets`}>
              <span className="bar-n">{d.tickets}</span>
              <span className="bar" style={{ height: `${Math.max(6, (d.tickets / max) * 100)}%` }} />
              <small>{new Date(d.day + "T12:00:00").toLocaleDateString("en-NG", { day: "numeric", month: "short" })}</small>
            </div>
          ))}
        </div>
      ) : <p className="muted small">No tickets yet. Share your link to get the first sale.</p>}
    </div>
  );
}

/** Lets the organiser run the real Paystack checkout in test mode: no money moves, no ticket is issued. */
function TestCheckout({ eventId, types }: { eventId: string; types: any[] }) {
  const [type, setType] = useState(types[0]?.type_id || "");
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<any[]>([]);
  useEffect(() => { rpc<any[]>("event_test_payments", { _event: eventId }).then(setRecent).catch(() => setRecent([])); }, [eventId]);
  async function run() {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("create-checkout", { body: { ticket_type_id: type, test: true, return_url: window.location.origin + "/pay/return" } });
    if (error || !data?.authorization_url) {
      let msg = data?.error;
      try { msg = msg || (await (error as any)?.context?.json())?.error; } catch { /* default below */ }
      setBusy(false); return toast(msg || "Couldn't start the test payment", "err");
    }
    window.location.href = data.authorization_url;
  }
  const label: Record<string, string> = { test_paid: "Worked", test_pending: "Not finished", test_failed: "Failed" };
  return (
    <div className="card stack">
      <div className="row between"><h3>Test your checkout</h3><span className="pill">Test mode</span></div>
      <p className="muted small">Go through the real Paystack payment page with a test card to check everything works. No money moves, no ticket is issued and nothing shows in your sales.</p>
      <div className="row gap wrap">
        <select value={type} onChange={(ev) => setType(ev.target.value)} aria-label="Ticket to test">
          {types.map((t) => <option key={t.type_id} value={t.type_id}>{t.name} · {naira(t.price_kobo)}</option>)}
        </select>
        <button className="btn primary sm" disabled={busy || !type} onClick={run}>{busy ? "Opening Paystack…" : "Start test payment"}</button>
      </div>
      <details className="test-card">
        <summary>Paystack test card details</summary>
        <p className="small">Card <code>4084 0840 8408 4081</code> · any future expiry · CVV <code>408</code> · PIN <code>0000</code> · OTP <code>123456</code>. These are Paystack's public test details and only work in test mode.</p>
      </details>
      {recent.length > 0 && (
        <div className="stack tight">
          <small className="menu-label">Recent tests</small>
          {recent.map((r) => <div key={r.reference} className="row between small"><span>{r.ticket_name} · {naira(r.amount_kobo)}<small className="muted block">{dateTime(r.created_at)}</small></span><span className={"pill" + (r.status === "test_paid" ? " accent" : "")}>{label[r.status] || r.status}</span></div>)}
        </div>
      )}
    </div>
  );
}

function TicketTypes({ id, reload }: { id: string; reload: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [nw, setNw] = useState({ name: "", price: "0", quantity: "50" });
  const load = useCallback(async () => { const { data } = await supabase.from("ticket_types").select("*").eq("event_id", id).order("position"); setRows(data || []); }, [id]);
  useEffect(() => { load(); }, [load]);
  async function update(t: any, patch: any) {
    const { error } = await supabase.from("ticket_types").update(patch).eq("id", t.id);
    if (error) return toast(errText(error), "err");
    load(); reload();
  }
  async function remove(t: any) {
    if (!confirm(`Delete "${t.name}"?`)) return;
    const { error } = await supabase.from("ticket_types").delete().eq("id", t.id);
    if (error) return toast(/foreign key/i.test(error.message) ? "People already have this ticket. Lower the quantity instead." : errText(error), "err");
    load(); reload();
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const price = Math.round(Number(nw.price || 0) * 100);
    if (price > 0 && price < 10000) return toast("Paid tickets must be at least ₦100", "err");
    const { error } = await supabase.from("ticket_types").insert({ event_id: id, name: nw.name.trim(), price_kobo: price, quantity: Math.max(1, Number(nw.quantity)), position: (rows?.length || 0) });
    if (error) return toast(errText(error), "err");
    setNw({ name: "", price: "0", quantity: "50" }); load(); reload();
  }
  if (!rows) return <Spinner />;
  return (
    <div className="stack">
      {rows.map((t) => (
        <div className="card ticket-edit" key={t.id}>
          <input defaultValue={t.name} maxLength={60} onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && update(t, { name: e.target.value.trim() })} aria-label="Ticket name" />
          <label className="mini"><span>Price ₦</span><input type="number" min={0} defaultValue={t.price_kobo / 100} disabled={!PAYMENTS_ENABLED && t.price_kobo === 0}
            onBlur={(e) => { const k = Math.round(Number(e.target.value) * 100); if (k !== t.price_kobo) update(t, { price_kobo: k }); }} /></label>
          <label className="mini"><span>How many</span><input type="number" min={1} defaultValue={t.quantity} onBlur={(e) => Number(e.target.value) !== t.quantity && update(t, { quantity: Math.max(1, Number(e.target.value)) })} /></label>
          <button className="icon-btn" aria-label="Delete ticket type" onClick={() => remove(t)}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      <form className="card stack" onSubmit={add}>
        <strong>Add ticket type</strong>
        <div className="ticket-edit">
          <label className="mini full"><span>Ticket name</span><input value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} placeholder="e.g. VIP" maxLength={60} required /></label>
          <label className="mini"><span>Price ₦</span><input type="number" min={0} step={50} value={nw.price} disabled={!PAYMENTS_ENABLED} onChange={(e) => setNw({ ...nw, price: e.target.value })} /></label>
          <label className="mini"><span>How many</span><input type="number" min={1} value={nw.quantity} onChange={(e) => setNw({ ...nw, quantity: e.target.value })} /></label>
        </div>
        {!PAYMENTS_ENABLED && <small className="muted">Paid tickets are switched off until payments are set up.</small>}
        <button className="btn primary">Add</button>
      </form>
    </div>
  );
}

function People({ id }: { id: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { rpc<any[]>("event_attendees", { _event: id }).then(setRows).catch((e) => { toast(errText(e), "err"); setRows([]); }); }, [id]);
  function csv() {
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["Name,Ticket,Code,Status,Checked in", ...(rows || []).map((r) => [r.display_name, r.type_name, r.code, r.status, r.checked_in_at ? new Date(r.checked_in_at).toLocaleString() : ""].map(esc).join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = "attendees.csv"; a.click();
  }
  if (!rows) return <Spinner />;
  const list = rows.filter((r) => (r.display_name + r.code).toLowerCase().includes(q.toLowerCase()));
  const inCount = rows.filter((r) => r.checked_in_at).length;
  return (
    <div className="stack">
      <div className="row between"><strong>{rows.length} tickets · {inCount} checked in</strong>{rows.length > 0 && <button className="btn sm" onClick={csv}>Download CSV</button>}</div>
      <input className="search" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length === 0 ? <Empty title="No attendees yet" /> : (
        <ul className="list">{list.map((r) => (
          <li key={r.ticket_id} className="list-row static">
            <span className="grow"><strong>{r.display_name}</strong><small className="muted">{r.type_name} · {r.code}</small></span>
            {r.checked_in_at ? <span className="pill accent">In</span> : r.status !== "valid" ? <span className="pill warn">{r.status}</span> : <span className="pill">Not in</span>}
          </li>
        ))}</ul>
      )}
    </div>
  );
}

function Helpers({ id }: { id: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [who, setWho] = useState("");
  const [role, setRole] = useState<"scanner" | "helper">("scanner");
  const load = useCallback(() => rpc<any[]>("event_staff_list", { _event: id }).then(setRows).catch(() => setRows([])), [id]);
  useEffect(() => { load(); }, [load]);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      const nm = await rpc<string>("add_event_staff", { _event: id, _who: who.trim(), _role: role });
      toast(role === "scanner" ? `${nm} can now scan tickets` : `${nm} is now a helper`, "ok"); setWho(""); load();
    } catch (err) { toast(errText(err), "err"); }
  }
  return (
    <div className="stack">
      <div className="card stack">
        <strong>Add someone to your team</strong>
        <div className="seg-cards">
          <button type="button" className={"mode-card" + (role === "scanner" ? " on" : "")} onClick={() => setRole("scanner")}>
            <span className="tile t-orange"><Icon name="scan" size={20} /></span>
            <span className="grow"><strong>Scanner</strong><small>Can only scan tickets at the gate</small></span><span className="radio-dot" />
          </button>
          <button type="button" className={"mode-card" + (role === "helper" ? " on" : "")} onClick={() => setRole("helper")}>
            <span className="tile t-blue"><Icon name="users" size={20} /></span>
            <span className="grow"><strong>Helper</strong><small>Scans tickets and sees the guest list. No money, no editing.</small></span><span className="radio-dot" />
          </button>
        </div>
        <form className="row gap" onSubmit={add}>
          <input className="grow" placeholder="@username or email" value={who} onChange={(e) => setWho(e.target.value)} autoCapitalize="none" required />
          <button className="btn primary">Add</button>
        </form>
        <small className="muted">They need a Porthio account. Each ticket can only be scanned once, whoever scans it.</small>
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty title="No team yet" text="Add a scanner so someone else can check people in at the gate." /> : (
        <div className="menu">{rows.map((r) => (
          <div key={r.user_id} className="menu-row">
            <span className={"tile " + (r.role === "scanner" ? "t-orange" : "t-blue")}><Icon name={r.role === "scanner" ? "scan" : "users"} size={18} /></span>
            <span className="grow"><strong>{r.display_name}</strong><small className="muted">{r.username ? "@" + r.username + " · " : ""}{r.role === "scanner" ? "Scanner" : "Helper"}</small></span>
            <button className="link danger-text" onClick={async () => { if (!confirm(`Remove ${r.display_name} from your team?`)) return; await rpc("remove_event_staff", { _event: id, _user: r.user_id }).catch((e) => toast(errText(e), "err")); load(); }}>Remove</button>
          </div>
        ))}</div>
      )}
    </div>
  );
}

function PayoutNotice() {
  const back = `/me/payouts?next=${encodeURIComponent(window.location.pathname)}`;
  const [p, setP] = useState<any>(undefined);
  useEffect(() => { supabase.from("organizer_payouts").select("bank_name, account_last4, account_name").maybeSingle().then(({ data }) => setP(data)); }, []);
  if (p === undefined) return null;
  return p
    ? <small className="muted pay-note"><Icon name="check" size={13} /> Ticket money goes to {p.account_name} · {p.bank_name} ••{p.account_last4}. Porthio keeps 4%. <Link to={back} className="link">Change</Link></small>
    : <div className="notice"><b>Add your bank account</b> to sell paid tickets. Money goes straight to you, minus Porthio's 4%. <Link to={back} className="link">Add payout account</Link></div>;
}

function Promoters({ id }: { id: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { rpc<any[]>("event_promoters", { _event: id }).then(setRows).catch(() => setRows([])); }, [id]);
  if (!rows) return <Spinner />;
  return (
    <div className="stack">
      <p className="muted">Anyone who shares your event from Porthio gets their own link. When people get tickets through it, they show up here, so you can reward your best promoters.</p>
      {rows.length === 0 ? <Empty title="No promoter sales yet" text="Ask friends and student reps to tap Share on your event page. Their link is tracked automatically." /> : (
        <ul className="list">{rows.map((r, i) => (
          <li key={r.user_id} className="list-row static">
            <span className="rank">{i + 1}</span>
            <span className="grow"><strong>{r.display_name}</strong><small className="muted">{r.tickets} ticket{r.tickets === 1 ? "" : "s"}{Number(r.paid_kobo) ? " · " + naira(Number(r.paid_kobo)) + " sold" : ""}</small></span>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
