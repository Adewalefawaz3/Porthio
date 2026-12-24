import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import EventCover from "../components/EventCover";
import { EVENT_CATS } from "../lib/categories";
import { Empty, ErrorBox, Icon, Spinner, Tabs } from "../components/ui";
import { errText, posterUrl, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { dateTime, naira } from "../lib/util";
import { usePageMeta } from "../lib/seo";

type Ev = { id: string; title: string; starts_at: string; venue: string | null; school: string | null; poster_path: string | null; category?: string | null; organizer_name?: string; min_price?: number | null; has_free?: boolean; sold_out?: boolean; status?: string; my_role?: string };
export const STATUS_LABEL: Record<string, string> = { draft: "Draft", pending: "In review", published: "Live", rejected: "Needs changes", cancelled: "Cancelled" };

const dd = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", ...o }).format(new Date(iso));

export function EventCard({ e }: { e: Ev }) {
  const img = posterUrl(e.poster_path);
  const price = e.min_price == null ? "" : e.has_free ? "Free" : "From " + naira(e.min_price);
  return (
    <Link to={`/e/${e.id}`} className="event-card">
      <div className="poster">
        <EventCover title={e.title} poster={e.poster_path} category={e.category} />
        <span className="date-chip"><b>{dd(e.starts_at, { day: "numeric" })}</b>{dd(e.starts_at, { month: "short" })}</span>
        {price && <span className="price-chip">{price}</span>}
      </div>
      <div className="ev-body">
        <small className="accent-text">{dateTime(e.starts_at)}</small>
        <strong>{e.title}</strong>
        <small className="muted ellipsis">{[e.venue, e.school].filter(Boolean).join(" · ")}</small>
        <div className="row gap-xs">
          {e.sold_out && <span className="pill warn">Sold out</span>}
          {e.status && e.status !== "published" && <span className="pill">{STATUS_LABEL[e.status] || e.status}</span>}
        </div>
      </div>
    </Link>
  );
}

export default function Events() {
  usePageMeta("Events near you", "Find parties, concerts, campus events and meetups across Nigeria. Free or paid tickets with a QR pass.");
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const t0 = params.get("tab");
  const tab: "discover" | "saved" | "mine" = session && (t0 === "saved" || t0 === "mine") ? t0 : "discover";
  const setTab = (v: string) => setParams(v === "discover" ? {} : { tab: v }, { replace: true });
  const [q, setQ] = useState("");
  const [school, setSchool] = useState("");
  const [price, setPrice] = useState("all");
  const [cat, setCat] = useState("");
  const [rows, setRows] = useState<Ev[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setRows(null); setError("");
    const t = setTimeout(async () => {
      try {
        if (tab === "discover") setRows(await rpc<Ev[]>("discover_events", { _q: q.trim() || null, _school: school.trim() || null, _price: price, _category: cat || null }));
        else if (tab === "saved") {
          const { data, error } = await supabase.from("event_saves").select("events(id,title,starts_at,venue,school,poster_path,status,category)").order("created_at", { ascending: false });
          if (error) throw error;
          setRows((data || []).map((r: any) => r.events).filter(Boolean));
        } else setRows(await rpc<Ev[]>("my_managed_events"));
      } catch (e) { setError(errText(e)); }
    }, 250);
    return () => clearTimeout(t);
  }, [tab, q, school, price, cat]);

  return (
    <Shell>
      <PageHead title="Events" action={session && <div className="row gap-xs"><Link to="/tickets" className="btn sm"><Icon name="ticket" size={16} /> My tickets</Link><Link to="/events/new" className="btn primary sm"><Icon name="plus" size={18} /> Create</Link></div>} />
      <div className="page">
        {session && <Tabs value={tab} onChange={setTab} items={[{ id: "discover", label: "Discover" }, { id: "saved", label: "Saved" }, { id: "mine", label: "My events" }]} />}
        {tab === "discover" && (
          <div className="filters">
            <input className="search" placeholder="Search events or venues" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="row gap">
              <input className="grow" placeholder="City, school or area" value={school} onChange={(e) => setSchool(e.target.value)} />
              <select value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Price">
                <option value="all">All</option><option value="free">Free</option><option value="paid">Paid</option>
              </select>
            </div>
            <div className="chips">
              <button className={"chip" + (!cat ? " on" : "")} onClick={() => setCat("")}>All</button>
              {EVENT_CATS.map((c) => <button key={c.id} className={"chip" + (cat === c.id ? " on" : "")} onClick={() => setCat(cat === c.id ? "" : c.id)}>{c.icon} {c.label.split(" &")[0]}</button>)}
            </div>
          </div>
        )}
        {tab === "discover" && rows && rows.length > 0 && !q && !school && price === "all" && !cat && (
          <>
            <div className="section-head"><h2>Featured</h2><Link to="/events/feed" className="link"><Icon name="feed" size={16} /> Swipe view</Link></div>
            <div className="featured">
              {rows.slice(0, 6).map((e) => {
                const img = posterUrl(e.poster_path);
                return (
                  <Link key={e.id} to={`/e/${e.id}`} className="feat-card">
                    <EventCover title={e.title} poster={e.poster_path} category={e.category} big />
                    <span className="feat-info"><small>{dateTime(e.starts_at)}</small><strong>{e.title}</strong><small>{e.venue || e.school || ""}</small></span>
                  </Link>
                );
              })}
            </div>
            <div className="section-head"><h2>All upcoming</h2></div>
          </>
        )}
        {error && <ErrorBox error={error} />}
        {!rows && !error && <Spinner />}
        {rows && rows.length === 0 && (
          tab === "mine" ? <Empty title="No events yet" text="Create an event, add free or paid tickets and share the link." action={<Link className="btn primary" to="/events/new">Create event</Link>} />
          : tab === "saved" ? <Empty title="Nothing saved" text="Tap Save on an event to keep it here." />
          : <Empty title="No upcoming events" text="Check back soon, or create the first one." />
        )}
        <div className="event-grid">
          {rows?.map((e) => tab === "mine"
            ? <Link key={e.id} to={e.my_role === "scanner" ? `/scan/${e.id}` : `/e/${e.id}/manage`} className="card row between mine-row">
                <span><strong>{e.title}</strong><br /><small className="muted">{dateTime(e.starts_at)}{e.my_role && e.my_role !== "organizer" ? ` · You're a ${e.my_role}` : ""}</small></span>
                {e.my_role === "scanner" ? <span className="pill accent"><Icon name="scan" size={14} /> Scan</span> : <span className={"pill st-" + e.status}>{STATUS_LABEL[e.status || ""] || e.status}</span>}
              </Link>
            : <EventCard key={e.id} e={e} />)}
        </div>
      </div>
    </Shell>
  );
}
