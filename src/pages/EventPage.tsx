import { useCallback, useEffect, useRef, useState } from "react";
import { usePageMeta } from "../lib/seo";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import EventCover from "../components/EventCover";
import { Avatar, Icon, ReportSheet, Sheet, Spinner, toast } from "../components/ui";
import { errText, posterUrl, rpc, supabase } from "../lib/supabase";
import { Verified, videoUrl } from "../components/Verified";
import { shareStatus } from "../lib/statusCard";
import { useAuth } from "../lib/auth";
import { dateTime, naira, shareOrCopy } from "../lib/util";
import { getRef, withRef } from "../lib/ref";
import { MapView } from "../components/EventMap";

const TZ = "Africa/Lagos";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NG", { timeZone: TZ, ...o }).format(new Date(iso));
export const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

// "Add to calendar": Google Calendar link, or an .ics file for Apple Calendar / Outlook.
const calStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const placeOf = (e: any) => (e.lat != null && e.lng != null ? `${e.venue || ""} (${e.lat},${e.lng})` : [e.venue, e.school].filter(Boolean).join(", "));
function googleCal(e: any) {
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${calStamp(e.starts_at)}/${calStamp(e.ends_at)}`, details: `${(e.description || "").slice(0, 600)}\n\n${location.origin}/e/${e.id}`, location: placeOf(e) });
  return `https://calendar.google.com/calendar/render?${q}`;
}
function downloadIcs(e: any) {
  const esc = (t: string) => t.replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Porthio//Events//EN", "BEGIN:VEVENT", `UID:${e.id}@porthio.com`, `DTSTAMP:${calStamp(new Date().toISOString())}`,
    `DTSTART:${calStamp(e.starts_at)}`, `DTEND:${calStamp(e.ends_at)}`, `SUMMARY:${esc(e.title)}`, `LOCATION:${esc(placeOf(e))}`,
    `DESCRIPTION:${esc(`${(e.description || "").slice(0, 600)}\n\n${location.origin}/e/${e.id}`)}`, `URL:${location.origin}/e/${e.id}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = `${e.title.replace(/[^\w ]+/g, "").trim() || "event"}.ics`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Vertical date strip shown beside the poster. */
export function DateRail({ iso }: { iso: string }) {
  return (
    <div className="date-rail" aria-hidden>
      <span className="dr-dow">{fmt(iso, { weekday: "long" })}</span>
      <b>{fmt(iso, { day: "numeric" })}</b>
      <span className="dr-mon">{fmt(iso, { month: "short" })}</span>
      <span className="dr-yr">{fmt(iso, { year: "numeric" })}</span>
    </div>
  );
}

/** "Gate access · Boarding pass" card: opening and closing time plus venue. */
export function BoardingPass({ start, end, venue, school }: { start: string; end: string; venue?: string | null; school?: string | null }) {
  const place = [venue, school].filter(Boolean).join(", ");
  return (
    <div className="pass">
      <div className="pass-top">
        <small className="eyebrow">Gate access · Boarding pass</small>
        <Icon name="ticket" size={18} />
      </div>
      <div className="pass-times">
        <span><small>Gates</small><b>{fmt(start, { hour: "numeric", minute: "2-digit", hour12: true })}</b><small>{fmt(start, { weekday: "short", day: "numeric", month: "short" })}</small></span>
        <span className="pass-line" />
        <span className="end"><small>Close</small><b>{fmt(end, { hour: "numeric", minute: "2-digit", hour12: true })}</b><small>{fmt(end, { weekday: "short", day: "numeric", month: "short" })}</small></span>
      </div>
      {place && (
        <>
          <div className="pass-cut" />
          <a className="pass-venue" href={mapsUrl(place)} target="_blank" rel="noreferrer">
            <span className="tile t-orange"><Icon name="map" size={18} /></span>
            <span className="grow"><small className="eyebrow">Venue</small><strong>{venue || school}</strong>{venue && school && <small className="muted">{school}</small>}</span>
            <span className="muted small">Map ↗</span>
          </a>
        </>
      )}
    </div>
  );
}

export default function EventPage() {
  const { id = "" } = useParams();
  const { session, profile } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState<any>(undefined);
  usePageMeta(d?.event?.title || null, d?.event?.description || null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmT, setConfirmT] = useState<any>(null);
  const [choose, setChoose] = useState(false);
  const [report, setReport] = useState<{ type: "event"; id: string } | null>(null);
  const ticketsRef = useRef<HTMLDivElement>(null);
  const load = useCallback(() => rpc<any>("event_detail", { _id: id }).then(setD).catch(() => setD(null)), [id]);
  useEffect(() => { load(); }, [load]);
  // my place in the waitlist for sold-out tickets
  const [wl, setWl] = useState<Record<string, { status: string; hold_until: string | null; position: number }>>({});
  const loadWl = useCallback(() => { if (session) rpc<any>("my_waitlist", { _event: id }).then((r) => setWl(r || {})).catch(() => {}); }, [id, session]);
  useEffect(() => { loadWl(); }, [loadWl]);
  async function waitlist(t: any, on: boolean) {
    if (!session) return nav(`/auth?next=/e/${id}`);
    setBusy(t.id);
    try {
      const r = await rpc<{ on: boolean; position?: number }>("join_waitlist", { _type: t.id, _on: on });
      toast(r.on ? `You're number ${r.position} in line. We'll alert you the moment a ticket frees up.` : "You left the waitlist", "ok");
      if (r.on) { const { subscribePush } = await import("../lib/push"); subscribePush(); }
      loadWl(); load();
    } catch (err) { toast(errText(err), "err"); }
    setBusy(null);
  }

  if (d === undefined) return <Shell><Spinner /></Shell>;
  if (!d) return <Shell><div className="page narrow center"><h2>Event not found</h2><p className="muted">It may be private or no longer available.</p><Link className="btn" to="/events">Browse events</Link></div></Shell>;
  const e = d.event;
  const ended = new Date(e.ends_at) < new Date();
  const img = posterUrl(e.poster_path);
  const login = () => nav(`/auth?next=/e/${id}`);
  const types: any[] = d.ticket_types;
  const open = (t: any) => !ended && e.status === "published" && !(t.sales_end && new Date(t.sales_end) < new Date()) && t.remaining > 0;
  const available = types.filter(open);
  const from = available.length ? Math.min(...available.map((t) => t.price_kobo)) : null;

  async function get(t: any, confirmed = false) {
    if (!session) return login();
    if (t.price_kobo > 0 && !confirmed) { setConfirmT(t); return; }
    setBusy(t.id);
    try {
      if (t.price_kobo === 0) {
        await rpc("claim_free_ticket", { _type: t.id, _ref: getRef() });
        toast("You're in! Your ticket is in My tickets.", "ok");
        nav("/tickets");
      } else {
        const { data, error } = await supabase.functions.invoke("create-checkout", { body: { ticket_type_id: t.id, return_url: window.location.origin + "/pay/return", ref: getRef() } });
        if (error) { const ctx = await (error as any).context?.json?.().catch(() => null); throw new Error(ctx?.error || error.message); }
        if (!data?.authorization_url) throw new Error(data?.error || "Payment could not start");
        window.location.href = data.authorization_url;
      }
    } catch (err) { toast(errText(err), "err"); }
    setBusy(null);
  }
  async function toggleSave() {
    if (!session) return login();
    const q = d.saved ? supabase.from("event_saves").delete().eq("event_id", id) : supabase.from("event_saves").insert({ event_id: id });
    const { error } = await q;
    if (error) return toast(errText(error), "err");
    setD({ ...d, saved: !d.saved });
  }
  const shareUrl = withRef(`${window.location.origin}/e/${id}`, profile?.promo_code);
  const canChat = d.my_tickets > 0 || d.is_manager;
  async function openChat() {
    if (!session) return login();
    setBusy("chat");
    try { const gid = await rpc<string>("open_event_chat", { _event: id }); nav(`/g/${gid}`); }
    catch (err) { toast(errText(err), "err"); setBusy(null); }
  }
  function mainAction() {
    if (types.length === 1 && available.length === 1) return get(available[0]);
    setChoose(true); // several ticket types: pick one in a sheet
  }

  return (
    <Shell hideNav>
      <PageHead title="" back={session ? "/events" : "/"}
        action={<>
          {d.is_manager && <Link to={`/e/${id}/manage`} className="btn sm">Manage</Link>}
          {!d.is_manager && d.can_scan && <Link to={`/scan/${id}`} className="btn primary sm">Scan tickets</Link>}
          <button className="icon-btn" aria-label="Share" onClick={async () => { if ((await shareOrCopy(e.title, shareUrl)) === "copied") toast(profile?.promo_code ? "Your promoter link is copied" : "Link copied"); }}><Icon name="share" /></button>
        </>} />
      <article className="page narrow event-page with-buybar">
        <div className="ev-hero">
          <DateRail iso={e.starts_at} />
          <div className="ev-poster"><EventCover title={e.title} poster={e.poster_path} category={e.category} big /></div>
        </div>
        {e.video_path && <video className="ev-video" src={videoUrl(e.video_path)!} controls playsInline preload="metadata" muted loop aria-label="Event preview video" />}

        {e.status === "cancelled" && <div className="notice err">This event was cancelled.</div>}
        {e.status === "draft" && <div className="notice">Draft: only you and your team can see this page. Send it for review from Manage.</div>}
        {e.status === "pending" && <div className="notice">In review: the Porthio team is checking this event. It goes live once approved.</div>}
        {e.status === "rejected" && <div className="notice err">Needs changes: {e.review_note || "edit the event and send it again."}</div>}
        {ended && e.status !== "cancelled" && <div className="notice">This event has ended.</div>}

        <div>
          <h1 className="ev-title">{e.title}</h1>
          <div className="ev-actions">
            <button className={d.saved ? "on" : ""} onClick={toggleSave}><Icon name="heart" size={18} /> {d.saved ? "Saved" : "Save"}</button>
            <button onClick={async () => { if ((await shareOrCopy(e.title, shareUrl)) === "copied") toast(profile?.promo_code ? "Your promoter link is copied" : "Link copied"); }}><Icon name="share" size={18} /> Share</button>
            <button onClick={async () => {
              toast("Making your Status picture…");
              const r = await shareStatus(e, from === null ? "" : from === 0 ? "Free entry" : "From " + naira(from), shareUrl).catch(() => "error");
              if (r === "downloaded") toast("Picture saved. Post it on your WhatsApp Status; the link is copied for the caption.", "ok");
              if (r === "error") toast("Couldn't make the picture. Try Share instead.", "err");
            }}><Icon name="image" size={18} /> Status</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(`${e.title} · ${dateTime(e.starts_at)}\n${shareUrl}`)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} /> WhatsApp</a>
            {session && !d.is_manager && <button onClick={() => setReport({ type: "event", id })}><Icon name="flag" size={18} /> Report</button>}
          </div>
        </div>

        {e.description && <section><h2 className="sec">About this event</h2><div className="desc">{e.description}</div></section>}

        <button className={"ev-chat" + (canChat ? " open" : "")} onClick={canChat ? openChat : mainAction} disabled={busy === "chat"}>
          <span className="tile t-orange"><Icon name="chat" size={20} /></span>
          <span className="grow"><strong>Official event chat</strong><small className="muted">{canChat ? "Meet other ticket holders and get updates from the organiser" : "Get a ticket to unlock the chat with other attendees"}</small></span>
          {canChat ? <span className="pill accent">Open</span> : <Icon name="lock" size={18} />}
        </button>

        <section><h2 className="sec">Gate access</h2><BoardingPass start={e.starts_at} end={e.ends_at} venue={e.venue} school={e.school} />
          {!ended && <div className="map-tools cal-tools">
            <a className="btn sm" href={googleCal(e)} target="_blank" rel="noreferrer"><Icon name="calendar" size={15} /> Google Calendar</a>
            <button className="btn sm" onClick={() => downloadIcs(e)}><Icon name="download" size={15} /> Apple / Outlook</button>
          </div>}
        </section>
        {e.lat != null && e.lng != null && <section><h2 className="sec">Location</h2><MapView at={{ lat: e.lat, lng: e.lng }} label={e.venue || e.title} /></section>}

        <section ref={ticketsRef}>
          <h2 className="sec">Tickets</h2>
          {d.my_tickets > 0 && <Link to="/tickets" className="notice ok">You have {d.my_tickets} ticket{d.my_tickets > 1 ? "s" : ""} for this event. Tap to show it.</Link>}
          {types.length === 0 && <p className="muted">No tickets yet.</p>}
          <div className="stack">
            {types.map((t) => (
              <div className="tix" key={t.id}>
                <div className="tix-main">
                  <strong>{t.name}</strong>
                  <small className="muted">{wl[t.id]?.status === "offered" && wl[t.id].hold_until ? `Held for you until ${new Date(wl[t.id].hold_until!).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}`
                    : t.remaining > 0 ? `${t.remaining} remaining` : wl[t.id]?.status === "waiting" ? `Sold out · you're #${wl[t.id].position} in line` : t.waiting ? `Sold out · ${t.waiting} waiting` : "Sold out"}</small>
                </div>
                <div className="tix-cut" />
                <div className="tix-side">
                  <b>{naira(t.price_kobo)}</b>
                  {t.remaining <= 0 && !ended && e.status === "published"
                    ? wl[t.id]?.status === "waiting"
                      ? <button className="btn sm" disabled={!!busy} onClick={() => waitlist(t, false)}>{busy === t.id ? "..." : "Leave line"}</button>
                      : <button className="btn sm" disabled={!!busy} onClick={() => waitlist(t, true)}>{busy === t.id ? "..." : "Join waitlist"}</button>
                    : <button className="btn primary sm" disabled={!!busy || !open(t)} onClick={() => get(t)}>
                        {busy === t.id ? "..." : t.remaining <= 0 ? "Sold out" : t.price_kobo === 0 ? "Get" : "Buy"}
                      </button>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="sec">Organised by</h2>
          {d.organizer_username
            ? <Link to={`/u/${d.organizer_username}`} className="card row gap org-card"><Avatar name={d.organizer_name} seed={e.organizer_id} path={d.organizer_avatar} size={44} /><span className="grow"><strong>{d.organizer_name} {d.organizer_verified && <Verified />}</strong><small className="muted">@{d.organizer_username}{d.organizer_hosted ? ` · ${d.organizer_hosted} ${d.organizer_hosted === 1 ? "event" : "events"} hosted` : ""} · View profile</small></span><Icon name="chevron" size={16} /></Link>
            : <div className="card row gap"><Avatar name={d.organizer_name} seed={e.organizer_id} size={44} /><span className="grow"><strong>{d.organizer_name}</strong><small className="muted">Organiser on Porthio</small></span></div>}
        </section>
      </article>

      {e.status === "published" && !ended && types.length > 0 && (
        <div className="buybar">
          <span><small className="muted">{from === null ? "Tickets" : "From"}</small><b>{from === null ? "Sold out" : naira(from)}</b></span>
          <button className="btn primary lg" disabled={!!busy} onClick={mainAction}>
            {busy ? "..." : !available.length ? "Sold out · join waitlist" : types.length === 1 && available[0].price_kobo === 0 ? "Get free ticket" : "Get ticket"}
          </button>
        </div>
      )}
      <ReportSheet target={report} onClose={() => setReport(null)} />
      <Sheet open={choose} title="Choose your ticket" onClose={() => setChoose(false)}>
        <div className="stack">
          {types.map((t) => {
            const wait = wl[t.id];
            const soldOut = t.remaining <= 0;
            return (
              <div key={t.id} className={"pick-tix" + (soldOut ? " out" : "")}>
                <span className="grow">
                  <strong>{t.name}</strong>
                  <small className="muted">{wait?.status === "offered" ? "Held for you" : soldOut ? (wait?.status === "waiting" ? `Sold out · you're #${wait.position} in line` : "Sold out") : `${t.remaining} left`}{t.sales_end ? ` · sales end ${dateTime(t.sales_end)}` : ""}</small>
                </span>
                <b>{naira(t.price_kobo)}</b>
                {soldOut
                  ? wait?.status === "waiting"
                    ? <button className="btn sm" disabled={!!busy} onClick={() => waitlist(t, false)}>Leave line</button>
                    : <button className="btn sm" disabled={!!busy} onClick={() => waitlist(t, true)}>Join waitlist</button>
                  : <button className="btn primary sm" disabled={!!busy || !open(t)} onClick={() => { setChoose(false); get(t); }}>{busy === t.id ? "..." : t.price_kobo === 0 ? "Get" : "Buy"}</button>}
              </div>
            );
          })}
          <small className="muted">{d.my_tickets > 0 ? `You already have ${d.my_tickets} ticket${d.my_tickets === 1 ? "" : "s"} for this event. ` : ""}Paid tickets are paid securely with Paystack: card, bank transfer or USSD.</small>
        </div>
      </Sheet>
      <Sheet open={!!confirmT} title="Order summary" onClose={() => setConfirmT(null)}>
        {confirmT && (
          <div className="stack">
            <div className="order-sum">
              <div className="row between"><span><strong>{confirmT.name}</strong><small className="muted block">{e.title}</small></span><b>{naira(confirmT.price_kobo)}</b></div>
              <div className="row between muted small"><span>Porthio fee</span><span>₦0 for you (the organiser pays it)</span></div>
              <div className="row between os-total"><strong>Ticket total</strong><strong>{naira(confirmT.price_kobo)}</strong></div>
              <small className="muted block">Paystack may add a small processing charge on its payment page.</small>
            </div>
            <ul className="os-rules">
              <li>One ticket, sent to your <strong>Tickets</strong> tab as a QR pass with a backup code.</li>
              <li>Your ticket is issued only after Paystack confirms the payment. If it takes a minute, it will still appear.</li>
              <li>Refunds and changes are handled by the organiser, <strong>{d.organizer_name}</strong>. If the event is cancelled, you'll see it on your ticket.</li>
            </ul>
            <button className="btn primary lg block" disabled={!!busy} onClick={() => { const t = confirmT; setConfirmT(null); get(t, true); }}>{busy ? "Opening Paystack…" : "Continue to Paystack"}</button>
            <small className="muted center">You'll pay on Paystack's secure page. Porthio never sees your card details.</small>
          </div>
        )}
      </Sheet>
    </Shell>
  );
}
