import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { naira } from "../lib/util";
import EventCover from "../components/EventCover";
import { Empty, ErrorBox, Icon, Logo, Spinner, Tabs, toast } from "../components/ui";
import { errText } from "../lib/supabase";
import { arpc, ops } from "../lib/adminClient";
import { ago, dateTime } from "../lib/util";

type R = { id: string; target_type: "message" | "group" | "event" | "resource" | "idea"; target_id: string; reason: string; note: string | null; snapshot: any; status: string; reporter: string; created_at: string };

/** Porthio Ops: the owner console. It lives at a secret address, is not linked anywhere,
 * and has its own sign-in (separate from the app). Only platform admins get in; the database
 * refuses the data to anyone else. Address: /ops-w4zh29wbr3wm (set in App.tsx). Keep it private. */

type Sec = "overview" | "review" | "events" | "payouts" | "reports" | "users" | "admins";
const NAV: { id: Sec; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "chart" },
  { id: "review", label: "Event reviews", icon: "calendar" },
  { id: "events", label: "All events", icon: "ticket" },
  { id: "payouts", label: "Payouts", icon: "download" },
  { id: "reports", label: "Reports", icon: "flag" },
  { id: "users", label: "Users", icon: "users" },
  { id: "admins", label: "Admins", icon: "shield" },
];

export default function Admin() {
  const [state, setState] = useState<"loading" | "out" | "denied" | "in">("loading");
  const [email, setEmail] = useState("");
  const [sec, setSec] = useState<Sec>(() => { try { return (sessionStorage.getItem("ops.sec") as Sec) || "overview"; } catch { return "overview"; } });
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m);
    const t = document.title; document.title = "Porthio Ops";
    document.documentElement.classList.add("ops-mode");
    return () => { m.remove(); document.title = t; document.documentElement.classList.remove("ops-mode"); };
  }, []);
  const check = useCallback(async () => {
    const { data } = await ops.auth.getSession();
    const s = data.session;
    if (!s) { setState("out"); return; }
    setEmail(s.user.email || "");
    const { data: a } = await ops.from("platform_admins").select("user_id").eq("user_id", s.user.id).maybeSingle();
    setState(a ? "in" : "denied");
  }, []);
  useEffect(() => { check(); const { data } = ops.auth.onAuthStateChange(() => { check(); }); return () => data.subscription.unsubscribe(); }, [check]);
  function go(s: Sec) { setSec(s); setMenu(false); try { sessionStorage.setItem("ops.sec", s); } catch { /* ignore */ } }

  if (state === "loading") return <div className="ops ops-center"><Spinner /></div>;
  if (state === "out") return <OpsLogin />;
  if (state === "denied") return (
    <div className="ops ops-center"><div className="ops-login">
      <div className="ops-brand"><Logo size={30} /><span>Porthio <b>Ops</b></span></div>
      <h1>No admin access</h1>
      <p className="muted">{email} is a normal Porthio account. Sign in with an admin account.</p>
      <button className="btn block" onClick={() => ops.auth.signOut()}>Use another account</button>
    </div></div>
  );
  return (
    <div className={"ops ops-app" + (menu ? " menu-open" : "")}>
      <aside className="ops-side">
        <div className="ops-brand"><Logo size={26} /><span>Porthio <b>Ops</b></span></div>
        <nav>{NAV.map((n) => <button key={n.id} className={sec === n.id ? "on" : ""} onClick={() => go(n.id)}><Icon name={n.icon} size={18} />{n.label}</button>)}</nav>
        <div className="ops-me"><small className="muted ellipsis">{email}</small><button className="btn sm ghost block" onClick={() => ops.auth.signOut()}><Icon name="logout" size={15} /> Sign out</button></div>
      </aside>
      <div className="ops-scrim" onClick={() => setMenu(false)} />
      <main className="ops-main">
        <header className="ops-top">
          <button className="icon-btn ops-burger" onClick={() => setMenu(true)} aria-label="Menu"><Icon name="menu" /></button>
          <h1>{NAV.find((n) => n.id === sec)?.label}</h1>
          <span className="ops-env">Admin</span>
        </header>
        <div className="ops-body">
          {sec === "overview" && <Stats />}
          {sec === "review" && <Reviews />}
          {sec === "events" && <AllEvents />}
          {sec === "payouts" && <Payouts />}
          {sec === "reports" && <Reports />}
          {sec === "users" && <Users />}
          {sec === "admins" && <Admins />}
        </div>
      </main>
    </div>
  );
}

function OpsLogin() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await ops.auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (error) setErr(/invalid/i.test(error.message) ? "Wrong email or password" : error.message);
  }
  return (
    <div className="ops ops-center">
      <form className="ops-login" onSubmit={submit}>
        <div className="ops-brand"><Logo size={30} /><span>Porthio <b>Ops</b></span></div>
        <h1>Admin sign in</h1>
        <p className="muted">For the Porthio team only. This is separate from your normal Porthio sign-in.</p>
        <label className="field"><span>Admin email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
        <label className="field"><span>Password</span><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required /></label>
        {err && <div className="notice err">{err}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );
}

const rel = (iso: string) => { const a = ago(iso); return /^\d+\s?[a-z]+$/i.test(a) ? a + " ago" : a; };
type U = { id: string; display_name: string; username: string | null; school: string | null; created_at: string; last_seen: string | null; location: string | null; is_admin: boolean; groups: number; tickets: number };
function Users() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<U[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { const t = setTimeout(() => { setError(""); arpc<U[]>("admin_users", { _q: q.trim() || null, _limit: 100 }).then(setRows).catch((e) => setError(errText(e))); }, 250); return () => clearTimeout(t); }, [q]);
  return (
    <div className="stack">
      <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, @username or school" /></label>
      {error && <ErrorBox error={error} />}
      {!rows && !error && <Spinner />}
      {rows && (
        <div className="ops-table-wrap"><table className="ops-table">
          <thead><tr><th>User</th><th>Joined</th><th>Last seen</th><th>Location</th><th>Groups</th><th>Tickets</th><th>Verified</th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id}>
              <td><b>{u.display_name}</b>{u.is_admin && <span className="pill accent ops-tag">admin</span>}<small className="muted block">{u.username ? "@" + u.username : ""}{u.school ? " · " + u.school : ""}</small></td>
              <td>{rel(u.created_at)}</td>
              <td>{u.last_seen ? rel(u.last_seen) : "—"}</td>
              <td>{u.location || "—"}</td>
              <td>{u.groups}</td>
              <td>{u.tickets}</td>
              <td><button className={"btn sm" + ((u as any).verified ? " primary" : "")} onClick={async () => {
                const next = !(u as any).verified;
                if (!confirm(next ? `Give ${u.display_name} the verified tick? Only do this after checking who they are.` : `Remove ${u.display_name}'s verified tick?`)) return;
                try { await arpc("admin_set_verified", { _user: u.id, _verified: next }); setRows((rs) => rs?.map((x) => x.id === u.id ? { ...x, verified: next } as U : x) || rs); toast(next ? "Verified" : "Tick removed", "ok"); }
                catch (e) { toast(errText(e), "err"); }
              }}>{(u as any).verified ? "✓ Verified" : "Verify"}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

type A = { user_id: string; display_name: string; username: string | null; is_me: boolean };
function Admins() {
  const [rows, setRows] = useState<A[] | null>(null);
  const [who, setWho] = useState("");
  const load = useCallback(() => arpc<A[]>("admin_list_admins").then(setRows).catch((e) => toast(errText(e), "err")), []);
  useEffect(() => { load(); }, [load]);
  async function set(w: string, on: boolean) {
    if (!on && !confirm(`Remove admin access for ${w}?`)) return;
    try { const nm = await arpc<string>("admin_set_admin", { _who: w, _on: on }); toast(on ? `${nm} is now an admin` : `${nm} is no longer an admin`, "ok"); setWho(""); load(); }
    catch (e) { toast(errText(e), "err"); }
  }
  return (
    <div className="stack">
      <div className="card stack">
        <strong>Add an admin</strong>
        <small className="muted">They need a Porthio account first. Use a separate account for admin work, not your personal one.</small>
        <form className="row gap" onSubmit={(e) => { e.preventDefault(); set(who.trim(), true); }}>
          <input className="grow" value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username or email" required autoCapitalize="none" />
          <button className="btn primary">Add</button>
        </form>
      </div>
      {!rows ? <Spinner /> : (
        <div className="menu">{rows.map((a) => (
          <div key={a.user_id} className="menu-row">
            <span className="tile t-blue"><Icon name="shield" size={18} /></span>
            <span className="grow"><strong>{a.display_name}{a.is_me ? " (you)" : ""}</strong><small className="muted">{a.username ? "@" + a.username : ""}</small></span>
            <button className="link danger-text" onClick={() => set(a.username ? "@" + a.username : a.user_id, false)}>Remove</button>
          </div>
        ))}</div>
      )}
    </div>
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
  const load = useCallback(() => { setError(""); arpc<St>("admin_stats", { _days: Number(days) }).then(setSt).catch((e) => setError(errText(e))); }, [days]);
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
  const load = useCallback(() => { setError(""); arpc<Pending[]>("admin_pending_events").then(setRows).catch((e) => setError(errText(e))); }, []);
  useEffect(() => { load(); }, [load]);
  async function decide(id: string, approve: boolean) {
    let note: string | null = null;
    if (!approve) { note = prompt("What should the organiser change? (they'll see this)"); if (note === null) return; }
    try { await arpc("admin_review_event", { _id: id, _approve: approve, _note: note }); toast(approve ? "Approved and live" : "Sent back to the organiser", "ok"); load(); }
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

type AE = { id: string; title: string; status: string; starts_at: string; ends_at: string; venue: string | null; category: string | null; poster_path: string | null; organizer_name: string; organizer_username: string | null; tickets: number; paid_orders: number; revenue_kobo: number; created_at: string };
const ST: Record<string, string> = { draft: "Draft", pending: "In review", published: "Live", rejected: "Needs changes", cancelled: "Cancelled" };

/** Organiser payout accounts. Paystack holds the first payout to a new or changed account until it is
 * verified in the Paystack dashboard, so unverified ones are listed first. */
type PayoutRow = { user_id: string; name: string | null; username: string | null; bank_name: string; account_name: string; account_last4: string;
  subaccount_code: string | null; updated_at: string; verified: boolean | null; active: boolean | null; sales: number; gross_kobo: number; organiser_kobo: number };
function Payouts() {
  const [rows, setRows] = useState<PayoutRow[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    setErr(""); setRows(null);
    const { data, error } = await ops.functions.invoke("payouts", { body: { action: "admin_list" } });
    if (error || data?.error) setErr(data?.error || "Couldn't load payout accounts. Try again."); else setRows(data.payouts);
  }, []);
  useEffect(() => { load(); }, [load]);
  const waiting = (rows || []).filter((r) => r.verified === false).length;
  return (
    <div className="stack">
      <div className={"card row gap" + (waiting ? " ops-alert" : "")}>
        <span className="grow">
          <strong>{rows === null ? "Checking with Paystack…" : waiting ? `${waiting} payout account${waiting === 1 ? "" : "s"} waiting for verification` : "All payout accounts are verified"}</strong>
          <small className="muted block">Paystack holds an organiser's first payout until you verify their account: Paystack → Subaccounts → tick it → Verify Subaccounts. Check the name matches the organiser first.</small>
        </span>
        <a className="btn primary sm" href="https://dashboard.paystack.com/#/subaccounts" target="_blank" rel="noreferrer">Open Paystack</a>
        <button className="btn sm" onClick={load}>Refresh</button>
      </div>
      {err && <p className="danger-text">{err}</p>}
      {!rows && !err && <Spinner />}
      {rows && rows.length === 0 && <p className="muted">No organiser has added a payout account yet.</p>}
      {rows && rows.length > 0 && (
        <div className="ops-table-wrap"><table className="ops-table">
          <thead><tr><th>Organiser</th><th>Account</th><th>Paystack code</th><th>Status</th><th>Paid sales</th><th>Their share</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.user_id}>
              <td><strong>{r.name || "?"}</strong>{r.username && <small className="muted block">@{r.username}</small>}</td>
              <td>{r.account_name}<small className="muted block">{r.bank_name} ····{r.account_last4}</small></td>
              <td><code>{r.subaccount_code || "none"}</code></td>
              <td>{r.verified === null ? <span className="pill">Unknown</span> : r.verified ? <span className="pill ok">Verified</span> : <span className="pill warn">Needs verifying</span>}{r.active === false && <span className="pill warn">Inactive</span>}</td>
              <td>{r.sales}<small className="muted block">{r.gross_kobo ? naira(r.gross_kobo) : "₦0"}</small></td>
              <td>{r.organiser_kobo ? naira(r.organiser_kobo) : "₦0"}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function AllEvents() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<AE[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setError(""); arpc<AE[]>("admin_events", { _q: q.trim() || null, _status: status }).then(setRows).catch((e) => setError(errText(e))); }, [q, status]);
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);
  async function cancel(e: AE) {
    if (!confirm(`Cancel "${e.title}"? Ticket holders will see it as cancelled.`)) return;
    try { await arpc("admin_set_event_status", { _id: e.id, _status: "cancelled" }); toast("Event cancelled", "ok"); load(); } catch (err) { toast(errText(err), "err"); }
  }
  async function remove(e: AE) {
    if (e.paid_orders > 0) return toast("This event has paid tickets. Cancel it instead, and refund buyers on Paystack.", "err");
    const typed = prompt(`Delete "${e.title}" for good? Its tickets, guest list and event chat go too. This can't be undone.\n\nType DELETE to confirm.`);
    if (typed?.trim().toUpperCase() !== "DELETE") return;
    try { await arpc("admin_delete_event", { _id: e.id }); toast("Event deleted", "ok"); load(); } catch (err) { toast(errText(err), "err"); }
  }
  return (
    <div className="stack">
      <div className="row gap wrap">
        <label className="search-pill grow"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, venue or organiser" /></label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">All statuses</option>{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {error && <ErrorBox error={error} onRetry={load} />}
      {!rows && !error && <Spinner />}
      {rows?.length === 0 && <Empty title="No events" text="Nothing matches that search." />}
      {rows?.map((e) => (
        <div key={e.id} className="card review-card">
          <div className="rv-cover"><EventCover title={e.title} poster={e.poster_path} category={e.category} /></div>
          <div className="stack grow">
            <div>
              <div className="row between"><strong>{e.title}</strong><span className={"pill st-" + e.status}>{ST[e.status] || e.status}</span></div>
              <small className="muted block">{dateTime(e.starts_at)}{e.venue ? " · " + e.venue : ""}</small>
              <small className="muted block">by {e.organizer_name}{e.organizer_username ? " (@" + e.organizer_username + ")" : ""} · {e.tickets} tickets{e.paid_orders ? ` · ${naira(e.revenue_kobo)} paid` : ""}</small>
            </div>
            <div className="row gap wrap">
              <Link className="btn sm" to={`/e/${e.id}`}>Open page</Link>
              {e.status !== "cancelled" && <button className="btn sm" onClick={() => cancel(e)}>Cancel</button>}
              <button className="btn sm danger" onClick={() => remove(e)}><Icon name="trash" size={15} /> Delete</button>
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
  const load = useCallback(() => { setRows(null); arpc<R[]>("admin_reports", { _status: status }).then(setRows).catch((e) => setError(errText(e))); }, [status]);
  useEffect(() => { load(); }, [load]);

  async function act(r: R, st: string, action = "none") {
    const label = { none: st === "dismissed" ? "Dismiss this report?" : "Mark as resolved?", delete_message: "Delete this message for everyone?", remove_group: "Remove the whole group?", cancel_event: "Cancel this event?" }[action];
    if (!confirm(label)) return;
    try { await arpc("resolve_report", { _id: r.id, _status: st, _action: action }); toast("Done", "ok"); load(); }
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
                {r.target_type === "resource" && <><strong>{s(r).title}</strong><small className="muted block">{[s(r).course, s(r).school, "by " + s(r).uploader].filter(Boolean).join(" · ")}</small>{s(r).url && <a className="link" href={s(r).url} target="_blank" rel="noreferrer noopener nofollow">Open link</a>}</>}
                {r.target_type === "idea" && <><strong>{s(r).title}</strong><small className="muted block">by {s(r).author}</small>{s(r).body && <p>{s(r).body}</p>}</>}
              </div>
              {r.status === "open" && (
                <div className="row gap wrap">
                  {r.target_type === "message" && <button className="btn sm danger" onClick={() => act(r, "resolved", "delete_message")}>Delete message</button>}
                  {(r.target_type === "group" || r.target_type === "message") && <button className="btn sm danger" onClick={() => act(r, "resolved", "remove_group")}>Remove group</button>}
                  {r.target_type === "event" && <button className="btn sm danger" onClick={() => act(r, "resolved", "cancel_event")}>Cancel event</button>}
                  {(r.target_type === "resource" || r.target_type === "idea") && <button className="btn sm danger" onClick={async () => {
                    if (!confirm(`Hide this ${r.target_type} from everyone?`)) return;
                    try { await arpc("admin_hide_content", { _type: r.target_type, _id: r.target_id, _hidden: true }); await arpc("resolve_report", { _id: r.id, _status: "resolved", _action: "none" }); toast("Hidden", "ok"); load(); }
                    catch (e) { toast(errText(e), "err"); }
                  }}>Hide it</button>}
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
