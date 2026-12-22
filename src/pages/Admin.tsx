import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { naira } from "../lib/util";
import EventCover from "../components/EventCover";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Icon, Spinner, Tabs, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, rpc } from "../lib/supabase";
import { ago, dateTime } from "../lib/util";

type R = { id: string; target_type: "message" | "group" | "event"; target_id: string; reason: string; note: string | null; snapshot: any; status: string; reporter: string; created_at: string };

/** Hidden owner console. Its address is secret, it isn't linked anywhere, and anyone who isn't a
 * platform admin just sees "Page not found". The database also refuses the data to non-admins. */
// Address: /ops-w4zh29wbr3wm (set in App.tsx). Keep it private.

const NotFound = () => <Shell><div className="page narrow center stack"><h2>Page not found</h2><Link className="btn primary" to="/">Go home</Link></div></Shell>;

export default function Admin() {
  const { isAdmin, loading, session } = useAuth();
  const [tab, setTab] = useState<"stats" | "review" | "reports">("stats");
  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m);
    const t = document.title; document.title = "Porthio";
    return () => { m.remove(); document.title = t; };
  }, []);
  if (loading) return <Shell hideNav><Spinner /></Shell>;
  if (!session || !isAdmin) return <NotFound />;
  return (
    <Shell hideNav>
      <PageHead title="Owner console" back="/me" />
      <div className="page">
        <Tabs value={tab} onChange={setTab} items={[{ id: "stats", label: "Analytics" }, { id: "review", label: "Event reviews" }, { id: "reports", label: "Reports" }]} />
        {tab === "stats" ? <Stats /> : tab === "review" ? <Reviews /> : <Reports />}
      </div>
    </Shell>
  );
}

type Row = { name: string; n: number };
type St = {
  days: number;
  users: { total: number; today: number; week: number; month: number; active_day: number; active_week: number; active_month: number; online: number };
  signups: { d: string; n: number }[]; messages_daily: { d: string; n: number }[];
  countries: Row[]; cities: Row[]; devices: Row[]; schools: Row[];
  content: { groups: number; communities: number; rooms: number; messages: number; messages_today: number; voice_notes: number; calls: number; events: number; tickets: number; revenue_kobo: number; orders_paid: number };
  top_groups: (Row & { community: boolean })[];
  recent: { name: string; school: string | null; at: string; location: string | null; device: string }[];
};

function Stats() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [st, setSt] = useState<St | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setError(""); rpc<St>("admin_stats", { _days: Number(days) }).then(setSt).catch((e) => setError(errText(e))); }, [days]);
  useEffect(() => { load(); }, [load]);
  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!st) return <Spinner />;
  const u = st.users, c = st.content;
  const fmt = (n: number) => n.toLocaleString();
  return (
    <div className="stack an">
      <div className="row between"><strong className="an-h">Users</strong><button className="btn sm ghost" onClick={load}><Icon name="refresh" size={14} /> Refresh</button></div>
      <div className="an-grid">
        <Tile big label="Total users" value={fmt(u.total)} sub={`+${u.today} today · +${u.week} this week`} />
        <Tile label="Online now" value={fmt(u.online)} sub="last 10 minutes" dot />
        <Tile label="Active today" value={fmt(u.active_day)} />
        <Tile label="Active this week" value={fmt(u.active_week)} />
        <Tile label="Active this month" value={fmt(u.active_month)} />
        <Tile label="New this month" value={fmt(u.month)} />
      </div>

      <div className="card">
        <div className="row between"><strong>Daily activity</strong>
          <div className="seg">{(["7", "30", "90"] as const).map((d) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d}d</button>)}</div>
        </div>
        <Bars title="New sign-ups" data={st.signups} />
        <Bars title="Messages sent" data={st.messages_daily} alt />
      </div>

      <div className="an-two">
        <List title="Countries" icon="globe" rows={st.countries} total={u.total} />
        <List title="Top cities" icon="pin" rows={st.cities} total={u.total} empty="Cities appear as people open the app" />
        <List title="Devices" icon="phone" rows={st.devices} total={u.total} />
        <List title="Schools" icon="book" rows={st.schools} total={u.total} empty="No schools filled in yet" />
      </div>

      <strong className="an-h">Platform</strong>
      <div className="an-grid">
        <Tile label="Groups" value={fmt(c.groups)} />
        <Tile label="Communities" value={fmt(c.communities)} sub={`${fmt(c.rooms)} rooms`} />
        <Tile label="Messages" value={fmt(c.messages)} sub={`${fmt(c.messages_today)} today`} />
        <Tile label="Voice notes" value={fmt(c.voice_notes)} />
        <Tile label="Calls started" value={fmt(c.calls)} />
        <Tile label="Live events" value={fmt(c.events)} />
        <Tile label="Tickets issued" value={fmt(c.tickets)} />
        <Tile label="Ticket sales" value={naira(c.revenue_kobo)} sub={`${fmt(c.orders_paid)} paid orders`} />
      </div>

      <div className="an-two">
        <List title="Busiest chats (7 days)" icon="chat" rows={st.top_groups.map((g) => ({ name: g.name + (g.community ? " · room" : ""), n: g.n }))} unit="msgs" empty="No messages this week" />
        <div className="card">
          <strong>Newest users</strong>
          <div className="an-recent">
            {st.recent.map((r, i) => (
              <div key={i} className="row gap"><span className="grow"><b>{r.name}</b><small className="muted block">{[r.location, r.device !== "Unknown" ? r.device : null, r.school].filter(Boolean).join(" · ") || "Hasn't opened the app since signing up"}</small></span><small className="muted">{ago(r.at)}</small></div>
            ))}
          </div>
        </div>
      </div>
      <p className="muted small">Location and device come from each person's latest sign-in (the internet connection's city). People count as active when they open the app or send a message.</p>
    </div>
  );
}

function Tile({ label, value, sub, big, dot }: { label: string; value: string; sub?: string; big?: boolean; dot?: boolean }) {
  return <div className={"an-tile" + (big ? " big" : "")}><small>{dot && <i className="live-dot" />}{label}</small><b>{value}</b>{sub && <small className="muted">{sub}</small>}</div>;
}
function Bars({ title, data, alt }: { title: string; data: { d: string; n: number }[]; alt?: boolean }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  const total = data.reduce((a, x) => a + x.n, 0);
  return (
    <div className="an-bars">
      <div className="row between"><small className="muted">{title}</small><small><b>{total.toLocaleString()}</b> total</small></div>
      <div className={"bars" + (alt ? " alt" : "")}>
        {data.map((x) => <span key={x.d} title={`${new Date(x.d).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${x.n}`} style={{ height: Math.max(3, (x.n / max) * 100) + "%" }} />)}
      </div>
      <div className="row between"><small className="muted">{fmtD(data[0]?.d)}</small><small className="muted">Today</small></div>
    </div>
  );
}
const fmtD = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
function List({ title, icon, rows, total, unit, empty }: { title: string; icon: string; rows: Row[]; total?: number; unit?: string; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="card">
      <strong className="row gap"><Icon name={icon} size={16} />{title}</strong>
      {rows.length === 0 && <small className="muted">{empty || "Nothing yet"}</small>}
      <div className="an-list">
        {rows.slice(0, 10).map((r) => (
          <div key={r.name} className="an-li">
            <div className="row between"><span className="ellipsis">{r.name}</span><small><b>{r.n.toLocaleString()}</b>{unit ? " " + unit : total ? ` · ${Math.round((r.n / Math.max(1, total)) * 100)}%` : ""}</small></div>
            <i style={{ width: (r.n / max) * 100 + "%" }} />
          </div>
        ))}
      </div>
    </div>
  );
}

type Pending = { id: string; title: string; starts_at: string; venue: string | null; organizer_name: string; organizer_username: string | null; poster_path: string | null; category: string | null; description: string | null; submitted_at: string | null; paid: boolean };
function Reviews() {
  const [rows, setRows] = useState<Pending[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setError(""); rpc<Pending[]>("admin_pending_events").then(setRows).catch((e) => setError(errText(e))); }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(id: string, approve: boolean) {
    let note: string | null = null;
    if (!approve) { note = prompt("What should the organiser change? (they'll see this)"); if (note === null) return; }
    try { await rpc("admin_review_event", { _id: id, _approve: approve, _note: note }); toast(approve ? "Approved and live" : "Sent back to the organiser", "ok"); load(); }
    catch (e) { toast(errText(e), "err"); }
  }
  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="Nothing to review" text="New events show up here before they go live." />;
  return (
    <div className="stack">
      {rows.map((e) => (
        <div key={e.id} className="card review-card">
          <div className="rv-cover"><EventCover title={e.title} poster={e.poster_path} category={e.category} /></div>
          <div className="stack grow">
            <div><strong>{e.title}</strong><small className="muted block">{dateTime(e.starts_at)}{e.venue ? " · " + e.venue : ""}</small>
              <small className="muted block">by {e.organizer_name}{e.organizer_username ? " (@" + e.organizer_username + ")" : ""}{e.paid ? " · paid tickets" : " · free"}{e.submitted_at ? " · sent " + ago(e.submitted_at) + " ago" : ""}</small></div>
            {e.description && <p className="small rv-desc">{e.description}</p>}
            <div className="row gap wrap">
              <button className="btn primary sm" onClick={() => decide(e.id, true)}><Icon name="check" size={15} /> Approve</button>
              <button className="btn sm danger" onClick={() => decide(e.id, false)}>Needs changes</button>
              <Link className="btn sm" to={`/e/${e.id}`}>Open page</Link>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Reports() {
  const [status, setStatus] = useState<"open" | "resolved" | "dismissed">("open");
  const [rows, setRows] = useState<R[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setRows(null); rpc<R[]>("admin_reports", { _status: status }).then(setRows).catch((e) => setError(errText(e))); }, [status]);
  useEffect(() => { load(); }, [load]);

  async function act(r: R, st: string, action = "none") {
    const label = { none: st === "dismissed" ? "Dismiss this report?" : "Mark as resolved?", delete_message: "Delete this message for everyone?", remove_group: "Remove the whole group?", cancel_event: "Cancel this event?" }[action];
    if (!confirm(label)) return;
    try { await rpc("resolve_report", { _id: r.id, _status: st, _action: action }); toast("Done", "ok"); load(); }
    catch (e) { toast(errText(e), "err"); }
  }
  const s = (r: R) => r.snapshot || {};
  return (
    <div>
        <Tabs value={status} onChange={setStatus} items={[{ id: "open", label: "Open" }, { id: "resolved", label: "Resolved" }, { id: "dismissed", label: "Dismissed" }]} />
        {error && <ErrorBox error={error} onRetry={load} />}
        {!rows && !error && <Spinner />}
        {rows?.length === 0 && <Empty title="Nothing here" text="No reports in this list." />}
        <div className="stack">
          {rows?.map((r) => (
            <div className="card stack" key={r.id}>
              <div className="row between"><span className="pill warn">{r.target_type} · {r.reason}</span><small className="muted">{ago(r.created_at)} by {r.reporter}</small></div>
              {r.note && <p>"{r.note}"</p>}
              <div className="snapshot">
                {r.target_type === "message" && <><small className="muted">{s(r).sender} in {s(r).group}</small><p>{s(r).body || s(r).file_name || "(no text)"}</p></>}
                {r.target_type === "group" && <><strong>{s(r).name}</strong><small className="muted block">{s(r).members} members</small></>}
                {r.target_type === "event" && <><strong>{s(r).title}</strong> <Link className="link" to={`/e/${r.target_id}`}>Open</Link></>}
              </div>
              {r.status === "open" && (
                <div className="row gap wrap">
                  {r.target_type === "message" && <button className="btn sm danger" onClick={() => act(r, "resolved", "delete_message")}>Delete message</button>}
                  {(r.target_type === "group" || r.target_type === "message") && <button className="btn sm danger" onClick={() => act(r, "resolved", "remove_group")}>Remove group</button>}
                  {r.target_type === "event" && <button className="btn sm danger" onClick={() => act(r, "resolved", "cancel_event")}>Cancel event</button>}
                  <button className="btn sm" onClick={() => act(r, "resolved")}>Resolved</button>
                  <button className="btn sm ghost" onClick={() => act(r, "dismissed")}>Dismiss</button>
                </div>
              )}
            </div>
          ))}
        </div>
    </div>
  );
}
