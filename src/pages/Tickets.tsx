import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import QRCode from "qrcode";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Icon, Sheet, Spinner, toast } from "../components/ui";
import { mapsUrl } from "./EventPage";
import { errText, rpc, supabase } from "../lib/supabase";
import { dateTime, naira } from "../lib/util";
import { usePageMeta } from "../lib/seo";

type Tk = { id: string; event_id: string; title: string; starts_at: string; ends_at: string; venue: string | null; event_status: string; type_name: string; price_kobo: number; code: string; qr_token: string; status: string; checked_in_at: string | null };

export default function Tickets() {
  usePageMeta("My tickets");
  const [rows, setRows] = useState<Tk[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { rpc<Tk[]>("my_tickets").then(setRows).catch((e) => setError(errText(e))); }, []);
  const now = Date.now();
  const upcoming = (rows || []).filter((t) => new Date(t.ends_at).getTime() > now);
  const past = (rows || []).filter((t) => new Date(t.ends_at).getTime() <= now);
  const Row = ({ t }: { t: Tk }) => (
    <Link to={`/tickets/${t.id}`} className="card ticket-row">
      <span className="grow"><strong>{t.title}</strong><small className="muted">{dateTime(t.starts_at)} · {t.type_name}</small></span>
      {t.event_status === "cancelled" ? <span className="pill warn">Cancelled</span> : t.checked_in_at ? <span className="pill">Used</span> : <span className="pill accent">Show QR</span>}
    </Link>
  );
  return (
    <Shell>
      <PageHead title="My tickets" />
      <div className="page">
        {error && <ErrorBox error={error} />}
        {!rows && !error && <Spinner />}
        {rows && rows.length === 0 && <Empty title="Your next experience starts here" text="Your event tickets will appear here. Find an event, register or buy a ticket, and keep your QR pass ready for check-in." action={<Link className="btn primary" to="/events">Discover events</Link>} />}
        {upcoming.length > 0 && <h2>Upcoming</h2>}
        <div className="stack">{upcoming.map((t) => <Row key={t.id} t={t} />)}</div>
        {past.length > 0 && <h2>Past</h2>}
        <div className="stack">{past.map((t) => <Row key={t.id} t={t} />)}</div>
      </div>
    </Shell>
  );
}

export function TicketView() {
  const { id = "" } = useParams();
  const [t, setT] = useState<Tk | null | undefined>(undefined);
  const [qr, setQr] = useState("");
  const [send, setSend] = useState(false);
  const nav = useNavigate();
  useEffect(() => { rpc<Tk[]>("my_tickets").then((r) => setT(r.find((x) => x.id === id) || null)).catch(() => setT(null)); }, [id]);
  useEffect(() => { if (t) QRCode.toDataURL("GST:" + t.qr_token, { margin: 1, width: 320, errorCorrectionLevel: "M" }).then(setQr); }, [t]);
  if (t === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!t) return <Shell><div className="page narrow center"><h2>Ticket not found</h2><Link to="/tickets" className="btn">My tickets</Link></div></Shell>;
  return (
    <Shell hideNav>
      <PageHead title="Ticket" back="/tickets" />
      <div className="page narrow">
        <div className="ticket-pass">
          <div className="tp-head">
            <small className="eyebrow">Porthio · Admit one</small>
            <h2>{t.title}</h2>
            <p>{dateTime(t.starts_at)}</p>
            {t.venue && <a className="tp-venue" href={mapsUrl(t.venue)} target="_blank" rel="noreferrer"><Icon name="map" size={14} /> {t.venue}</a>}
          </div>
          <div className="tp-grid">
            <span><small>Ticket</small><b>{t.type_name}</b></span>
            <span><small>Price</small><b>{naira(t.price_kobo)}</b></span>
            <span><small>Status</small><b className={t.checked_in_at ? "" : "ok-text"}>{t.event_status === "cancelled" ? "Cancelled" : t.checked_in_at ? "Used" : "Valid"}</b></span>
          </div>
          <div className="pass-cut" />
          {t.event_status === "cancelled" && <div className="notice err">This event was cancelled.</div>}
          {qr && <img className="qr" src={qr} alt="Ticket QR code" />}
          <div className="backup"><small>Backup code</small><strong>{t.code}</strong></div>
          <p className="muted small">{t.checked_in_at ? `Checked in at ${dateTime(t.checked_in_at)}` : "Show this at the gate. Turn your brightness up."}</p>
          <Link to={`/e/${t.event_id}`} className="link">Event details</Link>
        </div>
        {t.status === "valid" && !t.checked_in_at && t.event_status === "published" && new Date(t.ends_at) > new Date() && (
          <button className="btn block" style={{ marginTop: 16 }} onClick={() => setSend(true)}><Icon name="send" size={16} /> Send to a friend</button>
        )}
      </div>
      <SendTicket open={send} onClose={() => setSend(false)} ticket={t} onSent={() => nav("/tickets", { replace: true })} />
    </Shell>
  );
}

/** Give a ticket to a friend by @username. Their copy gets a new QR, so a screenshot of yours stops working. */
function SendTicket({ open, onClose, ticket, onSent }: { open: boolean; onClose: () => void; ticket: Tk; onSent: () => void }) {
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!confirm(`Send your ${ticket.type_name} ticket to @${to.replace(/^@/, "")}? You can't undo this.`)) return;
    setBusy(true);
    try {
      const r = await rpc<{ to_name: string }>("transfer_ticket", { _ticket: ticket.id, _to: to });
      supabase.functions.invoke("push", { body: { action: "transfer", ticket_id: ticket.id } }).catch(() => {});
      toast(`Sent to ${r.to_name}. It's in their tickets now.`, "ok");
      onSent();
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={open} title="Send ticket to a friend" onClose={onClose}>
      <form className="stack" onSubmit={go}>
        <label className="field"><span>Their Porthio @username</span><input value={to} onChange={(e) => setTo(e.target.value)} placeholder="@username" autoCapitalize="none" autoCorrect="off" required /></label>
        <p className="muted small">The ticket moves to their account with a new QR code, so your old QR and any screenshot of it stop working. They're also added to the event chat.</p>
        <button className="btn primary block" disabled={busy || to.replace(/^@/, "").length < 3}>{busy ? "Sending…" : "Send ticket"}</button>
      </form>
    </Sheet>
  );
}
