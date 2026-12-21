import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon, Spinner, toast } from "../components/ui";
import EventCover from "../components/EventCover";
import { errText, posterUrl, rpc } from "../lib/supabase";
import { dateTime, naira, shareOrCopy } from "../lib/util";

type Ev = { id: string; title: string; starts_at: string; venue: string | null; school: string | null; poster_path: string | null; category?: string | null; organizer_name: string; min_price: number | null; has_free: boolean; sold_out: boolean };

/** Full-screen, swipe-up event feed (one event per screen). */
export default function Feed() {
  const nav = useNavigate();
  const [rows, setRows] = useState<Ev[] | null>(null);
  useEffect(() => { rpc<Ev[]>("discover_events", { _limit: 50 }).then(setRows).catch((e) => { toast(errText(e), "err"); setRows([]); }); }, []);
  return (
    <div className="feed">
      <div className="feed-top">
        <button className="icon-btn glass" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
        <span className="feed-tab">Featured</span>
        <span style={{ width: 40 }} />
      </div>
      {!rows && <div className="feed-item"><Spinner /></div>}
      {rows?.length === 0 && <div className="feed-item center"><div className="feed-empty"><h2>No events yet</h2><p>Be the first to post one.</p><Link className="btn primary" to="/events/new">Create event</Link></div></div>}
      {rows?.map((e) => {
        const img = posterUrl(e.poster_path);
        const price = e.min_price == null ? "" : e.has_free ? "Free" : naira(e.min_price);
        return (
          <section key={e.id} className="feed-item">
            <div className="feed-bg"><EventCover title={e.title} poster={e.poster_path} category={e.category} big /></div>
            <div className="feed-shade" />
            <div className="feed-side">
              <button aria-label="Share" onClick={async () => { if ((await shareOrCopy(e.title, `${location.origin}/e/${e.id}`)) === "copied") toast("Link copied"); }}><Icon name="share" size={24} /><small>Share</small></button>
              <Link to={`/e/${e.id}`} aria-label="Details"><Icon name="info" size={24} /><small>Details</small></Link>
            </div>
            <div className="feed-info">
              <h2>{e.title}</h2>
              <p><Icon name="calendar" size={14} /> {dateTime(e.starts_at)}{e.venue ? " · " + e.venue : ""}</p>
              <p className="muted-l">by {e.organizer_name}</p>
              <div className="feed-buy">
                <b>{e.sold_out ? "Sold out" : price}</b>
                <Link to={`/e/${e.id}`} className="btn primary">{e.sold_out ? "View" : "Get ticket"}</Link>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
