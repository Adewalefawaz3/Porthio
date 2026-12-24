import { useCallback, useEffect, useState } from "react";
import { useLiveEpoch } from "../lib/live";
import { enableNotify, notifyState, type NotifyState } from "../lib/notify";
import { Link, useNavigate } from "react-router-dom";
import { openDm } from "../lib/dm";
import { Shell } from "../components/Shell";
import { Avatar, ErrorBox, Icon, Sheet } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { ago, clock, dayLabel } from "../lib/util";
import { usePageMeta } from "../lib/seo";

type G = { id: string; name: string; role: string; member_count: number; unread: number; pending_requests: number; last_body: string | null; last_kind: string | null; last_at: string | null; last_sender: string | null; created_at: string; avatar_path?: string | null; community_id?: string | null; community_name?: string | null; is_direct?: boolean; peer_id?: string | null; peer_username?: string | null };
type MyComm = { id: string; name: string; avatar_path: string | null; role: string; unread: number; pending_requests: number };

export default function Chats() {
  usePageMeta("Chats");
  const [groups, setGroups] = useState<G[] | null>(null);
  const [today, setToday] = useState<any[]>([]);
  const [waiting, setWaiting] = useState<any[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [g, t, w] = await Promise.all([rpc<G[]>("my_groups"), rpc<any[]>("my_today"), rpc<any[]>("my_join_requests")]);
      setGroups(g); setToday(t); setWaiting(w);
    } catch (e) { setError(errText(e)); }
  }, []);
  const liveEpoch = useLiveEpoch();
  useEffect(() => {
    load();
    // new messages refresh the list, at most about once a second (keeps busy groups smooth)
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { if (!t) t = setTimeout(() => { t = undefined; load(); }, 900); };
    const ch = supabase.channel("my-inbox").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, soon).subscribe();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearTimeout(t); supabase.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [load, liveEpoch]);

  const todays = today.filter((t) => t.section === "today");
  const upcoming = today.filter((t) => t.section === "upcoming");
  const preview = (g: G) => !g.last_at ? "No messages yet" :
    `${g.last_sender ? g.last_sender.split(" ")[0] + ": " : ""}${g.last_kind === "voice" ? "🎤 Voice note" : g.last_kind === "file" ? "📎 File" : g.last_kind === "poll" ? "📊 " + (g.last_body || "Poll") : g.last_body || ""}`;

  const [q, setQ] = useState("");
  const [comms, setComms] = useState<MyComm[]>([]);
  useEffect(() => { rpc<MyComm[]>("my_communities").then(setComms).catch(() => {}); }, [groups]);
  const [filter, setFilter] = useState<"all" | "unread" | "private" | "groups" | "rooms">("all");
  const [newDm, setNewDm] = useState(false);
  const unreadCount = (groups || []).filter((g) => g.unread > 0).length;
  const shown = (groups || []).filter((g) =>
    (!q || g.name.toLowerCase().includes(q.toLowerCase())) &&
    (filter === "all" || (filter === "unread" && g.unread > 0) || (filter === "private" && !!g.is_direct) || (filter === "groups" && !g.community_id && !g.is_direct) || (filter === "rooms" && !!g.community_id)));
  const timeLabel = (iso: string) => {
    const d = new Date(iso); const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true });
    if (now.getTime() - d.getTime() < 6 * 864e5) return d.toLocaleDateString("en-NG", { weekday: "short" });
    return d.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
  };

  return (
    <Shell>
      <header className="chats-head">
        <div className="ch-top">
          <h1>Chats</h1>
          <div className="row gap-xs">
            <button className="icon-btn" onClick={() => setNewDm(true)} aria-label="New private chat" title="New private chat"><Icon name="edit" /></button>
            <Link to="/join" className="icon-btn" aria-label="Join with a link or code" title="Join with a link or code"><Icon name="link" /></Link>
          </div>
        </div>
        <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" /></label>
        <div className="chips">
          <button className={"chip" + (filter === "all" ? " on" : "")} onClick={() => setFilter("all")}>All</button>
          <button className={"chip" + (filter === "unread" ? " on" : "")} onClick={() => setFilter("unread")}>Unread{unreadCount ? <b>{unreadCount}</b> : null}</button>
          <button className={"chip" + (filter === "private" ? " on" : "")} onClick={() => setFilter("private")}>Private</button>
          <button className={"chip" + (filter === "groups" ? " on" : "")} onClick={() => setFilter("groups")}>Groups</button>
          <button className={"chip" + (filter === "rooms" ? " on" : "")} onClick={() => setFilter("rooms")}>Community rooms</button>
        </div>
      </header>
      <div className="page chats-page">
        <NotifyPrompt />
        <div className="comm-strip-head"><span className="label">Communities</span><Link to="/explore" className="link small">Explore</Link></div>
        <div className="comm-strip">
          <Link to="/communities/new" className="cs-item new"><span className="cs-av"><Icon name="plus" size={22} /></span><small>New</small></Link>
          {comms.map((c) => (
            <Link key={c.id} to={`/c/${c.id}`} className="cs-item">
              <span className="cs-av"><Avatar name={c.name} seed={c.id} path={c.avatar_path} size={54} />{(c.unread > 0 || c.pending_requests > 0) && <b className="cs-dot">{c.unread || c.pending_requests}</b>}</span>
              <small className="ellipsis">{c.name}</small>
            </Link>
          ))}
          {comms.length === 0 && <Link to="/explore" className="cs-item"><span className="cs-av cs-explore"><Icon name="compass" size={22} /></span><small>Explore</small></Link>}
        </div>
        {(todays.length > 0 || upcoming.length > 0) && (
          <div className="today-strip">
            {[...todays, ...upcoming].map((t) => (
              <Link to={`/g/${t.group_id}?tab=schedule`} key={t.id} className={"today-chip" + (t.section === "today" ? " now" : "")}>
                <small>{t.section === "today" ? (t.start_time ? "Today " + clock(t.start_time) : "Today") : dayLabel(t.on_date)}</small>
                <strong className="ellipsis">{t.title}</strong>
                <small className="ellipsis">{[t.venue, t.group_name].filter(Boolean).join(" · ")}</small>
              </Link>
            ))}
          </div>
        )}

        {waiting.map((w) => (
          <div key={w.group_id} className="chat-row pending-row">
            <span className="tile t-gray"><Icon name="lock" size={18} /></span>
            <span className="grow"><strong className="ellipsis">{w.name}</strong><small className="muted">Request sent · waiting for admin approval</small></span>
          </div>
        ))}

        {error && <ErrorBox error={error} onRetry={load} />}
        {!groups && !error && <div className="skel-list" aria-label="Loading chats">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel-row"><span className="skel skel-av" /><span className="grow"><span className="skel skel-l1" /><span className="skel skel-l2" /></span></div>)}</div>}
        {groups && groups.length === 0 && (
          <div className="chats-empty">
            <div className="bubbles-art" aria-hidden><span /><span /><span /></div>
            <h2>Start your first chat</h2>
            <p className="muted">Create a group for your class, hostel or club, or join one with a link from a friend.</p>
            <div className="row gap wrap" style={{ justifyContent: "center" }}>
              <Link to="/chats/new" className="btn primary"><Icon name="plus" size={18} /> New group</Link>
              <Link to="/join" className="btn"><Icon name="link" size={18} /> Join with code</Link>
            </div>
          </div>
        )}
        {groups && groups.length > 0 && shown.length === 0 && (filter === "private"
          ? <div className="center stack" style={{ padding: 24 }}><p className="muted">No private chats yet.</p><button className="btn primary" onClick={() => setNewDm(true)}><Icon name="edit" size={16} /> Message someone</button></div>
          : <p className="muted center" style={{ padding: 24 }}>No chats match.</p>)}
        <ul className="list chat-list">
          {shown.map((g) => (
            <li key={g.id}>
              <Link to={`/g/${g.id}`} className={"chat-row" + (g.unread > 0 ? " unread" : "")}>
                <Avatar name={g.name} seed={g.is_direct ? g.peer_id || g.id : g.id} path={g.avatar_path} size={52} />
                <span className="grow">
                  {g.community_name && <small className="cr-comm ellipsis">{g.community_name} ›</small>}
                  <span className="cr-line"><strong className="ellipsis">{g.community_name ? "# " : ""}{g.name}</strong><small className="cr-time">{timeLabel(g.last_at || g.created_at)}</small></span>
                  <span className="cr-line">
                    <small className="cr-prev ellipsis">{g.last_kind === "announcement" && <b className="accent-text">📣 </b>}{preview(g)}</small>
                    <span className="row gap-xs">
                      {g.pending_requests > 0 && <span className="req-pill" title="Join requests">{g.pending_requests}+</span>}
                      {g.unread > 0 && <span className="unread-badge">{g.unread > 99 ? "99+" : g.unread}</span>}
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <NewDmSheet open={newDm} onClose={() => setNewDm(false)} />
    </Shell>
  );
}

type Person = { id: string; display_name: string; username: string; avatar_path: string | null; school: string | null };
function NewDmSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Person[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRows(null); return; }
    const t = setTimeout(() => rpc<Person[]>("find_people", { _q: q.trim() }).then(setRows).catch(() => setRows([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Sheet open={open} title="New private chat" onClose={onClose}>
      <div className="stack">
        <label className="search-pill"><Icon name="search" size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or @username" aria-label="Find someone" /></label>
        {rows === null && <p className="muted small">Type at least 2 letters of their name or @username.</p>}
        {rows && rows.length === 0 && <p className="muted small">No one found. Check the spelling, or ask them for their @username.</p>}
        <div className="menu">
          {rows?.map((p) => (
            <button key={p.id} className="menu-row" onClick={() => { onClose(); openDm(p.id, nav); }}>
              <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size={40} />
              <span className="grow"><strong className="ellipsis">{p.display_name}</strong><small className="muted ellipsis">@{p.username}{p.school ? " · " + p.school : ""}</small></span>
              <Icon name="chat" size={18} />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

function NotifyPrompt() {
  const [st, setSt] = useState<NotifyState>(notifyState());
  const [hide, setHide] = useState(() => { try { return localStorage.getItem("porthio.notifyAsk") === "0"; } catch { return false; } });
  if (hide || (st !== "off" && st !== "install")) return null;
  const close = () => { setHide(true); try { localStorage.setItem("porthio.notifyAsk", "0"); } catch { /* ignore */ } };
  return (
    <div className="notify-card">
      <span className="tile t-orange"><Icon name="bell" size={18} /></span>
      <span className="grow">
        <strong>Don't miss calls and messages</strong>
        <small className="muted">{st === "install" ? "On iPhone, tap Share → Add to Home Screen, open Porthio from your Home Screen, then turn on notifications." : "Turn on notifications to hear when someone calls or messages you."}</small>
      </span>
      {st === "off" && <button className="btn sm primary" onClick={async () => setSt(await enableNotify())}>Turn on</button>}
      <button className="icon-btn" onClick={close} aria-label="Not now"><Icon name="x" size={16} /></button>
    </div>
  );
}
