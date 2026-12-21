import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Empty, Icon, Spinner, toast } from "../components/ui";
import EventCover from "../components/EventCover";
import { useAuth } from "../lib/auth";
import { errText, rpc } from "../lib/supabase";
import { GROUP_CATS, groupCat } from "../lib/categories";
import { dateTime, naira } from "../lib/util";

type Comm = { id: string; name: string; description: string | null; avatar_path: string | null; category: string | null; member_count: number; room_count: number; join_mode: string; joining_paused: boolean; is_member: boolean; has_request: boolean };
type Ev = { id: string; title: string; starts_at: string; venue: string | null; poster_path: string | null; category: string | null; min_price: number | null; has_free: boolean };

/** Explore: public communities and upcoming events. Private groups never appear here. */
export default function Explore() {
  const { session } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [comms, setComms] = useState<Comm[] | null>(null);
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      rpc<Comm[]>("explore_communities", { _q: q.trim() || null, _category: cat || null }).then(setComms).catch(() => setComms([]));
      rpc<Ev[]>("discover_events", { _q: q.trim() || null, _limit: 10 }).then(setEvents).catch(() => setEvents([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, cat]);

  async function join(c: Comm) {
    if (!session) return nav(`/auth?mode=signup&next=/explore`);
    if (c.is_member) return nav(`/c/${c.id}`);
    setBusy(c.id);
    try {
      const r = await rpc<{ status: string }>("join_community", { _id: c.id });
      if (r.status === "member") { toast(`Welcome to ${c.name}!`, "ok"); nav(`/c/${c.id}`); }
      else { toast("Request sent. An admin will approve you soon.", "ok"); setComms((x) => x && x.map((i) => i.id === c.id ? { ...i, has_request: true } : i)); }
    } catch (e) { toast(errText(e), "err"); }
    setBusy(null);
  }

  return (
    <Shell>
      <PageHead title="Explore" />
      <div className="page">
        <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search communities and events" aria-label="Search" /></label>

        {events && events.length > 0 && !cat && (
          <>
            <div className="section-head"><h2>Happening soon</h2><Link to="/events" className="link">See all</Link></div>
            <div className="hscroll">
              {events.map((e) => (
                <Link key={e.id} to={`/e/${e.id}`} className="mini-event">
                  <div className="me-cover"><EventCover title={e.title} poster={e.poster_path} category={e.category} /></div>
                  <strong className="ellipsis">{e.title}</strong>
                  <small className="muted ellipsis">{dateTime(e.starts_at)}</small>
                  <small className="accent-text">{e.min_price == null ? "" : e.has_free ? "Free" : "From " + naira(e.min_price)}</small>
                </Link>
              ))}
            </div>
          </>
        )}

        <div className="section-head"><h2>Communities</h2>{session && <Link to="/communities/new" className="link"><Icon name="plus" size={16} /> Create</Link>}</div>
        <div className="chips" style={{ marginBottom: 12 }}>
          <button className={"chip" + (!cat ? " on" : "")} onClick={() => setCat("")}>All</button>
          {GROUP_CATS.map((c) => <button key={c.id} className={"chip" + (cat === c.id ? " on" : "")} onClick={() => setCat(cat === c.id ? "" : c.id)}>{c.icon} {c.label.split(" &")[0]}</button>)}
        </div>
        {!comms && <Spinner />}
        {comms && comms.length === 0 && (
          <Empty title={q || cat ? "No communities match" : "No public communities yet"}
            text="Start one for your school, department, club or interest. Public communities show up here."
            action={session ? <Link className="btn primary" to="/communities/new">Start a community</Link> : undefined} />
        )}
        <div className="comm-grid">
          {comms?.map((c) => {
            const gc = groupCat(c.category);
            return (
              <div key={c.id} className="comm-card">
                <Link to={`/c/${c.id}`} className="cc-top">
                  <Avatar name={c.name} seed={c.id} path={c.avatar_path} size={52} />
                  <span className="grow"><strong className="ellipsis">{c.name}</strong><small className="muted">{c.member_count} {c.member_count === 1 ? "member" : "members"} · {c.room_count} {c.room_count === 1 ? "room" : "rooms"}{gc ? ` · ${gc.icon} ${gc.label.split(" &")[0]}` : ""}</small></span>
                </Link>
                {c.description && <p className="cc-desc">{c.description}</p>}
                <button className={"btn sm block " + (c.is_member ? "" : c.has_request ? "" : "primary")} disabled={busy === c.id || (c.has_request && !c.is_member) || (c.joining_paused && !c.is_member)} onClick={() => join(c)}>
                  {c.is_member ? "Open" : c.has_request ? "Request sent" : c.joining_paused ? "Joining paused" : c.join_mode === "auto" ? "Join" : "Request to join"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </Shell>
  );
}
