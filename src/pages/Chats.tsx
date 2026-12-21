import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell } from "../components/Shell";
import { Avatar, ErrorBox, Icon, Spinner } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { ago, clock, dayLabel } from "../lib/util";

type G = { id: string; name: string; role: string; member_count: number; unread: number; pending_requests: number; last_body: string | null; last_kind: string | null; last_at: string | null; last_sender: string | null; created_at: string; avatar_path?: string | null };

export default function Chats() {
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
  useEffect(() => {
    load();
    // new messages refresh the list, at most about once a second (keeps busy groups smooth)
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { if (!t) t = setTimeout(() => { t = undefined; load(); }, 900); };
    const ch = supabase.channel("my-inbox").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, soon).subscribe();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearTimeout(t); supabase.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [load]);

  const todays = today.filter((t) => t.section === "today");
  const upcoming = today.filter((t) => t.section === "upcoming");
  const preview = (g: G) => !g.last_at ? "No messages yet" :
    `${g.last_sender ? g.last_sender.split(" ")[0] + ": " : ""}${g.last_kind === "voice" ? "🎤 Voice note" : g.last_kind === "file" ? "📎 File" : g.last_kind === "poll" ? "📊 " + (g.last_body || "Poll") : g.last_body || ""}`;

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "admin">("all");
  const unreadCount = (groups || []).filter((g) => g.unread > 0).length;
  const shown = (groups || []).filter((g) =>
    (!q || g.name.toLowerCase().includes(q.toLowerCase())) &&
    (filter === "all" || (filter === "unread" && g.unread > 0) || (filter === "admin" && g.role !== "member")));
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
            <Link to="/join" className="icon-btn" aria-label="Join with a link or code" title="Join with a link or code"><Icon name="link" /></Link>
            <Link to="/chats/new" className="icon-btn accent-btn" aria-label="New group" title="New group"><Icon name="plus" /></Link>
          </div>
        </div>
        <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" /></label>
        <div className="chips">
          <button className={"chip" + (filter === "all" ? " on" : "")} onClick={() => setFilter("all")}>All</button>
          <button className={"chip" + (filter === "unread" ? " on" : "")} onClick={() => setFilter("unread")}>Unread{unreadCount ? <b>{unreadCount}</b> : null}</button>
          <button className={"chip" + (filter === "admin" ? " on" : "")} onClick={() => setFilter("admin")}>Admin</button>
        </div>
      </header>
      <div className="page chats-page">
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
        {!groups && !error && <Spinner />}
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
        {groups && groups.length > 0 && shown.length === 0 && <p className="muted center" style={{ padding: 24 }}>No chats match.</p>}
        <ul className="list chat-list">
          {shown.map((g) => (
            <li key={g.id}>
              <Link to={`/g/${g.id}`} className={"chat-row" + (g.unread > 0 ? " unread" : "")}>
                <Avatar name={g.name} seed={g.id} path={g.avatar_path} size={52} />
                <span className="grow">
                  <span className="cr-line"><strong className="ellipsis">{g.name}</strong><small className="cr-time">{timeLabel(g.last_at || g.created_at)}</small></span>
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
    </Shell>
  );
}
