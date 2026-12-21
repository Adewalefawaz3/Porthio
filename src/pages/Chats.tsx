import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Empty, ErrorBox, Icon, Spinner } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { ago, clock, dayLabel } from "../lib/util";

type G = { id: string; name: string; role: string; member_count: number; unread: number; pending_requests: number; last_body: string | null; last_kind: string | null; last_at: string | null; last_sender: string | null; created_at: string };

export default function Chats() {
  const { profile } = useAuth();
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
    const ch = supabase.channel("my-inbox").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => load()).subscribe();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { supabase.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [load]);

  const todays = today.filter((t) => t.section === "today");
  const upcoming = today.filter((t) => t.section === "upcoming");
  const preview = (g: G) => !g.last_at ? "No messages yet" :
    `${g.last_sender ? g.last_sender.split(" ")[0] + ": " : ""}${g.last_kind === "voice" ? "Voice note" : g.last_kind === "file" ? "File" : g.last_body || ""}`;

  return (
    <Shell>
      <PageHead title={<>Hi{profile ? ", " + profile.display_name.split(" ")[0] : ""}</>}
        action={<Link to="/chats/new" className="btn primary sm"><Icon name="plus" size={18} /> New group</Link>} />
      <div className="page">
        {(todays.length > 0 || upcoming.length > 0) && (
          <section className="card today">
            <h2>Today</h2>
            {todays.length === 0 && <p className="muted">Nothing scheduled today.</p>}
            {todays.map((t) => (
              <Link to={`/g/${t.group_id}?tab=schedule`} key={t.id} className="trow">
                <span className="ttime">{t.start_time ? clock(t.start_time) : "All day"}</span>
                <span className="tbar" />
                <span className="tinfo"><strong>{t.title}</strong><small>{[t.venue, t.group_name].filter(Boolean).join(" · ")}</small></span>
              </Link>
            ))}
            {upcoming.length > 0 && <h3>Coming up</h3>}
            {upcoming.map((t) => (
              <Link to={`/g/${t.group_id}?tab=schedule`} key={t.id} className="trow">
                <span className="ttime">{dayLabel(t.on_date)}</span>
                <span className="tbar warn" />
                <span className="tinfo"><strong>{t.title}</strong><small>{t.kind} · {t.group_name}</small></span>
              </Link>
            ))}
          </section>
        )}

        <div className="row gap">
          <Link to="/join" className="btn block"><Icon name="link" size={18} /> Join with a link or code</Link>
        </div>

        {waiting.length > 0 && (
          <section className="card">
            <h3>Waiting for approval</h3>
            {waiting.map((w) => (
              <div key={w.group_id} className="row between"><span>{w.name}</span><small className="muted">Requested {ago(w.created_at)}</small></div>
            ))}
          </section>
        )}

        {error && <ErrorBox error={error} onRetry={load} />}
        {!groups && !error && <Spinner />}
        {groups && groups.length === 0 && (
          <Empty title="No groups yet" text="Create a group for your class, hostel or club, or join one with a link from a friend."
            action={<Link to="/chats/new" className="btn primary">Create a group</Link>} />
        )}
        <ul className="list">
          {groups?.map((g) => (
            <li key={g.id}>
              <Link to={`/g/${g.id}`} className="list-row">
                <Avatar name={g.name} seed={g.id} size={46} />
                <span className="grow">
                  <span className="row between"><strong className="ellipsis">{g.name}</strong><small className="muted">{ago(g.last_at || g.created_at)}</small></span>
                  <span className="row between">
                    <small className="muted ellipsis">{preview(g)}</small>
                    <span className="row gap-xs">
                      {g.pending_requests > 0 && <span className="pill warn">{g.pending_requests} waiting</span>}
                      {g.unread > 0 && <span className="pill accent">{g.unread > 99 ? "99+" : g.unread}</span>}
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
