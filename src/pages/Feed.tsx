import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon, Spinner, toast } from "../components/ui";
import EventCover from "../components/EventCover";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { dateTime, naira, shareOrCopy } from "../lib/util";
import { eventCat } from "../lib/categories";
import { usePageMeta } from "../lib/seo";
import { Verified, videoUrl } from "../components/Verified";
import { dataSaver } from "../lib/datasaver";

type Ev = { id: string; title: string; starts_at: string; ends_at?: string | null; venue: string | null; school: string | null; poster_path: string | null; category?: string | null; organizer_name: string; min_price: number | null; has_free: boolean; sold_out: boolean; video_path?: string | null; organizer_username?: string | null; organizer_verified?: boolean };

function when(e: Ev) {
  const now = Date.now(), s = new Date(e.starts_at).getTime(), end = e.ends_at ? new Date(e.ends_at).getTime() : s + 4 * 3600e3;
  if (now >= s && now <= end) return { text: "Happening now", live: true };
  const d = Math.round((s - now) / 864e5);
  if (s - now < 864e5 && new Date(s).getDate() === new Date().getDate()) return { text: "Today", live: false };
  if (d <= 1) return { text: "Tomorrow", live: false };
  if (d < 7) return { text: `In ${d} days`, live: false };
  return { text: new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" }), live: false };
}

/** TikTok-style full-screen event feed: swipe up for the next event, double-tap to save. */
export default function Feed() {
  usePageMeta("Discover events");
  const nav = useNavigate();
  const { session } = useAuth();
  const [rows, setRows] = useState<Ev[] | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [burst, setBurst] = useState<{ id: string; x: number; y: number; k: number } | null>(null);
  const [idx, setIdx] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const [muted, setMuted] = useState(true);
  const saver = dataSaver();
  const [playIdx, setPlayIdx] = useState<number | null>(null); // data saver: only play what's tapped

  useEffect(() => { rpc<Ev[]>("discover_events", { _limit: 50 }).then(setRows).catch((e) => { toast(errText(e), "err"); setRows([]); }); }, []);
  useEffect(() => {
    if (!session) return;
    supabase.from("event_saves").select("event_id").then(({ data }) => setSaved(new Set((data || []).map((r: { event_id: string }) => r.event_id))));
  }, [session]);

  const list = rows;

  function onScroll() { const el = box.current; if (el) setIdx(Math.round(el.scrollTop / el.clientHeight)); }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = box.current; if (!el) return;
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); el.scrollBy({ top: el.clientHeight, behavior: "smooth" }); }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); el.scrollBy({ top: -el.clientHeight, behavior: "smooth" }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  async function toggleSave(id: string, force?: boolean) {
    if (!session) { toast("Sign in to save events"); return nav("/auth"); }
    const on = saved.has(id);
    const want = force ?? !on;
    if (want === on) return;
    navigator.vibrate?.(10);
    setSaved((s) => { const n = new Set(s); want ? n.add(id) : n.delete(id); return n; });
    const q = want ? supabase.from("event_saves").insert({ event_id: id }) : supabase.from("event_saves").delete().eq("event_id", id);
    const { error } = await q;
    if (error) { setSaved((s) => { const n = new Set(s); want ? n.delete(id) : n.add(id); return n; }); toast(errText(error), "err"); }
  }
  function tap(e: React.MouseEvent, id: string) {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setBurst({ id, x: e.clientX - r.left, y: e.clientY - r.top, k: now });
      toggleSave(id, true);
    }
    lastTap.current = now;
  }

  return (
    <div className="feed-wrap">
      <div className="feed" ref={box} onScroll={onScroll}>
        <div className="feed-top">
          <button className="icon-btn glass" onClick={() => nav(-1)} aria-label="Back"><Icon name="back" /></button>
          <div className="feed-tabs"><span className="on">For you</span></div>
          <Link className="icon-btn glass" to="/events" aria-label="Search events"><Icon name="search" /></Link>
        </div>
        {!list && <div className="feed-item center"><Spinner /></div>}
        {list?.length === 0 && <div className="feed-item center"><div className="feed-empty"><h2>No events yet</h2><p>Be the first to post one.</p><Link className="btn primary" to="/events/new">Create event</Link></div></div>}
        {list?.map((e, i) => {
          const price = e.sold_out ? "Sold out" : e.min_price == null ? "" : e.has_free ? "Free" : "From " + naira(e.min_price);
          const w = when(e);
          const isSaved = saved.has(e.id);
          const cat = e.category ? eventCat(e.category) : null;
          const near = i < 3 || Math.abs(i - idx) <= 2; // only paint nearby slides (saves data)
          return (
            <section key={e.id} className="feed-item" onClick={(ev) => tap(ev, e.id)}>
              {near && <>
                <div className="feed-blur"><EventCover title={e.title} poster={e.poster_path} category={e.category} big /></div>
                <div className="feed-bg"><EventCover title={e.title} poster={e.poster_path} category={e.category} big /></div>
                {e.video_path && i === idx && (!saver || playIdx === i) && (
                  <video className="feed-video" src={videoUrl(e.video_path)!} autoPlay muted={muted} loop playsInline preload="auto" aria-label={"Preview of " + e.title} />
                )}
              </>}
              {e.video_path && i === idx && (
                <button className="feed-sound glass" onClick={(ev) => { ev.stopPropagation(); if (saver && playIdx !== i) setPlayIdx(i); else setMuted(!muted); }} aria-label={saver && playIdx !== i ? "Play the video" : muted ? "Turn sound on" : "Mute"}>
                  <Icon name={saver && playIdx !== i ? "play" : muted ? "speaker" : "micoff"} size={18} />{saver && playIdx !== i ? " Play video" : ""}
                </button>
              )}
              <div className="feed-shade" />
              {burst?.id === e.id && <span key={burst.k} className="heart-burst" style={{ left: burst.x, top: burst.y }}>❤️</span>}
              <div className="feed-side" onClick={(ev) => ev.stopPropagation()}>
                <Link to={`/e/${e.id}`} className="fs-org" aria-label={"Organiser " + e.organizer_name}><span>{(e.organizer_name || "?").slice(0, 1).toUpperCase()}</span></Link>
                <button className={isSaved ? "on" : ""} aria-label={isSaved ? "Unsave" : "Save"} onClick={() => toggleSave(e.id)}><span className="fs-ic"><Icon name="heart" size={26} /></span><small>{isSaved ? "Saved" : "Save"}</small></button>
                <button aria-label="Share" onClick={async () => { if ((await shareOrCopy(e.title, `${location.origin}/e/${e.id}`)) === "copied") toast("Link copied"); }}><span className="fs-ic"><Icon name="share" size={24} /></span><small>Share</small></button>
                <Link to={`/e/${e.id}`} aria-label="Details"><span className="fs-ic"><Icon name="info" size={24} /></span><small>Details</small></Link>
              </div>
              <div className="feed-info" onClick={(ev) => ev.stopPropagation()}>
                <div className="feed-chips">
                  <span className={"fchip" + (w.live ? " live" : "")}>{w.live && <i />}{w.text}</span>
                  {cat && <span className="fchip">{cat.icon} {cat.label}</span>}
                </div>
                <p className="feed-org">@{e.organizer_username || (e.organizer_name || "organiser").replace(/\s+/g, "").toLowerCase()} {e.organizer_verified && <Verified size={14} />}</p>
                <h2>{e.title}</h2>
                <p><Icon name="calendar" size={14} /> {dateTime(e.starts_at)}</p>
                {e.venue && <p><Icon name="pin" size={14} /> {e.venue}</p>}
                <div className="feed-buy">
                  <b>{price}</b>
                  <Link to={`/e/${e.id}`} className="btn primary">{e.sold_out ? "View event" : "Get ticket"}</Link>
                </div>
              </div>
            </section>
          );
        })}
      </div>
      {list && list.length > 1 && <div className="feed-dots" aria-hidden="true">{list.slice(0, 12).map((e, i) => <i key={e.id} className={i === Math.min(idx, 11) ? "on" : ""} />)}</div>}
      {list && list.length > 1 && idx === 0 && <div className="feed-hint" aria-hidden="true"><Icon name="back" size={16} /> Swipe up for more · double-tap to save</div>}
    </div>
  );
}
