import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect } from "react";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Icon, Spinner, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, rpc } from "../lib/supabase";
import { GROUP_CATS } from "../lib/categories";

const STARTER = [
  { name: "General", note: "Everyone, added automatically", locked: true },
  { name: "Announcements", note: "Only admins post, everyone reads", locked: true },
  { name: "Academics", note: "Courses, notes, past questions" },
  { name: "Projects", note: "Team work and showcases" },
  { name: "Questions", note: "Ask anything" },
  { name: "Resources", note: "Links, files and guides" },
  { name: "Events", note: "Meetups and what's happening" },
];

export default function NewCommunity() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [cat, setCat] = useState("campus");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [mode, setMode] = useState<"auto" | "approval">("auto");
  const [rooms, setRooms] = useState<string[]>(["General", "Announcements", "Academics"]);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (r: string) => setRooms(rooms.includes(r) ? rooms.filter((x) => x !== r) : [...rooms, r]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return toast("Give the community a name", "err");
    setBusy(true);
    try {
      const id = await rpc<string>("create_community", { _name: name, _description: desc, _category: cat, _visibility: visibility, _join_mode: mode, _rooms: rooms });
      toast("Community created! Invite people with your link.", "ok");
      nav(`/c/${id}`, { replace: true });
    } catch (err) { toast(errText(err), "err"); setBusy(false); }
  }

  return (
    <Shell hideNav>
      <PageHead title="New community" back="/chats" />
      <form className="page narrow stack new-group" onSubmit={create}>
        <div className="ng-hero">
          <div className="ng-avatar"><Avatar name={name || "Community"} seed={name || "c"} size={84} /></div>
          <input className="ng-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Community name, e.g. UNILORIN Tech" autoFocus aria-label="Community name" />
        </div>
        <p className="muted small center">A community is a bigger space with its own members, admins and several rooms. For a small chat with a few people, <Link to="/chats/new" className="link">create a group</Link> instead.</p>
        <label className="field"><span>Description</span><textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={1000} placeholder="What brings this community together?" /></label>
        <div className="field"><span>Category</span>
          <div className="chips wrap-chips">{GROUP_CATS.map((c) => <button type="button" key={c.id} className={"chip" + (cat === c.id ? " on" : "")} onClick={() => setCat(c.id)}>{c.icon} {c.label}</button>)}</div>
        </div>
        <div className="field"><span>Starter rooms</span>
          <div className="menu">
            {STARTER.map((r) => (
              <label key={r.name} className="menu-row room-pick">
                <span className="room-icon">{r.name === "Announcements" ? <Icon name="megaphone" size={17} /> : "#"}</span>
                <span className="grow"><strong>{r.name}</strong><small className="muted">{r.note}</small></span>
                <input type="checkbox" checked={rooms.includes(r.name)} disabled={r.name === "General"} onChange={() => toggle(r.name)} />
              </label>
            ))}
            {rooms.filter((r) => !STARTER.some((s) => s.name === r)).map((r) => (
              <div key={r} className="menu-row"><span className="room-icon">#</span><span className="grow"><strong>{r}</strong></span><button type="button" className="icon-btn" onClick={() => toggle(r)} aria-label={`Remove ${r}`}><Icon name="x" size={16} /></button></div>
            ))}
          </div>
          <div className="row gap-xs" style={{ marginTop: 8 }}>
            <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={80} placeholder="Add your own room, e.g. Hostel gist" />
            <button type="button" className="btn" disabled={custom.trim().length < 2 || rooms.length >= 12} onClick={() => { setRooms([...rooms, custom.trim()]); setCustom(""); }}>Add</button>
          </div>
          <small className="muted">You can add private rooms (like "Exco only") after creating.</small>
        </div>
        <div className="field"><span>Who can find it</span>
          <div className="choice-grid">
            <button type="button" className={"choice-card" + (visibility === "public" ? " on" : "")} onClick={() => setVisibility("public")}><Icon name="compass" /><strong>Public</strong><small>Listed in Explore</small></button>
            <button type="button" className={"choice-card" + (visibility === "private" ? " on" : "")} onClick={() => setVisibility("private")}><Icon name="lock" /><strong>Private</strong><small>Invite link only</small></button>
          </div>
        </div>
        <div className="field"><span>New members</span>
          <div className="seg">
            <button type="button" className={mode === "auto" ? "on" : ""} onClick={() => setMode("auto")}>Auto-accept</button>
            <button type="button" className={mode === "approval" ? "on" : ""} onClick={() => setMode("approval")}>Approve each</button>
          </div>
        </div>
        <div className="wizard-bar"><button className="btn primary lg grow-btn" disabled={busy || name.trim().length < 2}>{busy ? "Creating..." : "Create community"}</button></div>
      </form>
    </Shell>
  );
}

/** Invite link for a community: /cj/CODE */
export function CommunityInvite() {
  const { code = "" } = useParams();
  const { session } = useAuth();
  const nav = useNavigate();
  const [c, setC] = useState<any>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { rpc<any[]>("community_preview", { _code: code }).then((r) => setC(r[0] || null)).catch(() => setC(null)); }, [code]);
  if (c === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!c) return <Shell><div className="page narrow center stack"><h2>Invite link not valid</h2><p className="muted">It may have been reset. Ask for a new link.</p><Link to="/explore" className="btn">Explore communities</Link></div></Shell>;
  async function join() {
    if (!session) return nav(`/auth?mode=signup&next=/cj/${code}`);
    setBusy(true);
    try {
      const r = await rpc<{ status: string; community_id: string }>("join_community", { _code: code });
      if (r.status === "member") nav(`/c/${r.community_id}`, { replace: true });
      else { toast("Request sent. An admin will approve you soon.", "ok"); setC({ ...c, has_request: true }); }
    } catch (e) { toast(errText(e), "err"); }
    setBusy(false);
  }
  return (
    <Shell hideNav>
      <PageHead title="Community invite" back="/chats" />
      <div className="page narrow center stack" style={{ alignItems: "center" }}>
        <Avatar name={c.name} seed={c.id} path={c.avatar_path} size={96} />
        <h1 style={{ margin: 0 }}>{c.name}</h1>
        <p className="muted">Community · {c.member_count} members · {c.visibility === "public" ? "Public" : "Private"}</p>
        {c.description && <p>{c.description}</p>}
        {c.rules && <div className="card" style={{ textAlign: "left", width: "100%" }}><h3>Rules</h3><p className="pre">{c.rules}</p></div>}
        {c.is_member ? <Link className="btn primary lg" to={`/c/${c.id}`}>Open community</Link>
          : <button className="btn primary lg" disabled={busy || c.has_request || c.joining_paused} onClick={join}>{c.has_request ? "Request sent" : c.joining_paused ? "Joining paused" : c.join_mode === "auto" ? "Join community" : "Request to join"}</button>}
      </div>
    </Shell>
  );
}
