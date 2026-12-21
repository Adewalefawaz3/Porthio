import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, ReportSheet, Spinner, toast } from "../components/ui";
import { errText, posterUrl, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { dateTime, naira, shareOrCopy, timeOnly } from "../lib/util";

export default function EventPage() {
  const { id = "" } = useParams();
  const { session } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState<any>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<{ type: "event"; id: string } | null>(null);
  const load = useCallback(() => rpc<any>("event_detail", { _id: id }).then(setD).catch(() => setD(null)), [id]);
  useEffect(() => { load(); }, [load]);

  if (d === undefined) return <Shell><Spinner /></Shell>;
  if (!d) return <Shell><div className="page narrow center"><h2>Event not found</h2><p className="muted">It may be private or no longer available.</p><Link className="btn" to="/events">Browse events</Link></div></Shell>;
  const e = d.event;
  const ended = new Date(e.ends_at) < new Date();
  const img = posterUrl(e.poster_path);
  const login = () => nav(`/auth?next=/e/${id}`);

  async function get(t: any) {
    if (!session) return login();
    setBusy(t.id);
    try {
      if (t.price_kobo === 0) {
        await rpc("claim_free_ticket", { _type: t.id });
        toast("You're in! Your ticket is in My tickets.", "ok");
        nav("/tickets");
      } else {
        const { data, error } = await supabase.functions.invoke("create-checkout", { body: { ticket_type_id: t.id, return_url: window.location.origin + "/pay/return" } });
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

  return (
    <Shell>
      <PageHead title="Event" back={session ? "/events" : undefined}
        action={d.is_manager && <Link to={`/e/${id}/manage`} className="btn sm">Manage</Link>} />
      <article className="page narrow event-page">
        {img && <img className="hero-poster" src={img} alt={`Poster for ${e.title}`} />}
        {e.status === "cancelled" && <div className="notice err">This event was cancelled.</div>}
        {e.status === "draft" && <div className="notice">Draft: only you and your helpers can see this page.</div>}
        <h1>{e.title}</h1>
        <p className="accent-text"><strong>{dateTime(e.starts_at)}</strong> – {timeOnly(e.ends_at)}</p>
        {e.venue && <p><strong>{e.venue}</strong>{e.school ? " · " + e.school : ""}</p>}
        <p className="muted">Hosted by {d.organizer_name}</p>
        <div className="row gap wrap">
          <button className="btn sm" onClick={toggleSave}><Icon name="bookmark" size={16} /> {d.saved ? "Saved" : "Save"}</button>
          <button className="btn sm" onClick={async () => { if ((await shareOrCopy(e.title, window.location.href)) === "copied") toast("Link copied"); }}><Icon name="share" size={16} /> Share</button>
          {session && !d.is_manager && <button className="btn sm ghost" onClick={() => setReport({ type: "event", id })}><Icon name="flag" size={16} /> Report</button>}
        </div>
        {e.description && <div className="desc">{e.description}</div>}

        <h2>Tickets</h2>
        {d.my_tickets > 0 && <Link to="/tickets" className="notice ok">You have {d.my_tickets} ticket{d.my_tickets > 1 ? "s" : ""} for this event. Open My tickets</Link>}
        {d.ticket_types.length === 0 && <p className="muted">No tickets yet.</p>}
        {d.ticket_types.map((t: any) => {
          const closed = ended || e.status !== "published" || (t.sales_end && new Date(t.sales_end) < new Date());
          return (
            <div className="card ticket-type" key={t.id}>
              <span className="grow"><strong>{t.name}</strong><small className="muted">{t.remaining > 0 ? `${t.remaining} left` : "Sold out"}</small></span>
              <strong>{naira(t.price_kobo)}</strong>
              <button className="btn primary sm" disabled={!!busy || closed || t.remaining <= 0} onClick={() => get(t)}>
                {busy === t.id ? "..." : t.price_kobo === 0 ? "Get ticket" : "Buy"}
              </button>
            </div>
          );
        })}
        {!session && <p className="muted small">You'll sign in or create a free account to get a ticket.</p>}
      </article>
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </Shell>
  );
}
