import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Empty, Icon, Spinner, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { rpc } from "../lib/supabase";
import { dateTime, naira } from "../lib/util";

type S = { event_id: string; title: string; starts_at: string; tickets: number; paid_kobo: number };

/** Promoter hub: your code, how it works, and what your links have brought in. */
export default function Promote() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<S[] | null>(null);
  useEffect(() => { rpc<S[]>("my_promoter_stats").then(setRows).catch(() => setRows([])); }, []);
  const total = (rows || []).reduce((n, r) => n + r.tickets, 0);
  const code = profile?.promo_code || "";
  return (
    <Shell>
      <PageHead title="Promoter hub" back="/me" />
      <div className="page narrow stack">
        <div className="promo-hero">
          <small className="eyebrow">Your promoter code</small>
          <div className="promo-code">{code || "…"}</div>
          <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(code); toast("Code copied"); }}><Icon name="copy" size={16} /> Copy code</button>
          <div className="promo-stats"><span><b>{total}</b><small>tickets via you</small></span><span><b>{rows?.length ?? 0}</b><small>events promoted</small></span></div>
        </div>
        <div className="menu">
          <small className="menu-label">How it works</small>
          <div className="menu-row"><span className="tile t-orange"><Icon name="share" size={18} /></span><span className="grow"><strong>Share any event</strong><small className="muted">Tap Share on an event page. Your code is added to the link automatically.</small></span></div>
          <div className="menu-row"><span className="tile t-blue"><Icon name="users" size={18} /></span><span className="grow"><strong>Friends get tickets</strong><small className="muted">Every ticket from your link is credited to you, even if they sign up first.</small></span></div>
          <div className="menu-row"><span className="tile t-green"><Icon name="sparkle" size={18} /></span><span className="grow"><strong>Organizers see the leaderboard</strong><small className="muted">Top promoters can be rewarded with free entry, VIP or cash by the organizer.</small></span></div>
        </div>
        <h2 className="sec">Your results</h2>
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty title="Nothing yet" text="Share an event to start." action={<Link className="btn primary" to="/events">Find events to share</Link>} /> : (
          <ul className="list">{rows.map((r) => (
            <li key={r.event_id}><Link to={`/e/${r.event_id}`} className="list-row">
              <span className="grow"><strong>{r.title}</strong><small className="muted">{dateTime(r.starts_at)}</small></span>
              <span className="promo-count"><b>{r.tickets}</b><small>{Number(r.paid_kobo) ? naira(Number(r.paid_kobo)) : "tickets"}</small></span>
            </Link></li>
          ))}</ul>
        )}
      </div>
    </Shell>
  );
}
