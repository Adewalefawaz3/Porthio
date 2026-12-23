import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import QRCode from "qrcode";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Icon, Spinner } from "../components/ui";
import { mapsUrl } from "./EventPage";
import { errText, rpc } from "../lib/supabase";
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
      </div>
    </Shell>
  );
}
