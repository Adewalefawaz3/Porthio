import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import QRCode from "qrcode";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Empty, Icon, ReportSheet, Sheet, Spinner, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, rpc, supabase } from "../lib/supabase";
import { squareAvatar } from "../lib/image";
import { GROUP_CATS, groupCat } from "../lib/categories";
import { ago, shareOrCopy } from "../lib/util";

type Room = { id: string; name: string; description: string | null; room_access: "open" | "private"; posting: "everyone" | "admins"; auto_join: boolean; member_count: number; is_member: boolean; has_request: boolean; unread: number };
type Detail = {
  community: { id: string; name: string; description: string | null; rules: string | null; avatar_path: string | null; category: string | null; visibility: "public" | "private"; join_mode: "auto" | "approval"; joining_paused: boolean; owner_id: string; created_at: string; invite_code: string | null };
  member_count: number; my_role: "owner" | "admin" | "member" | null; has_request: boolean; pending_requests: number; rooms: Room[];
};
type Tab = "rooms" | "members" | "about" | "settings";

export default function Community() {
  const { id = "" } = useParams();
  const { session } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState<Detail | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("rooms");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(false);
  const [roomSheet, setRoomSheet] = useState<Room | "new" | null>(null);
  const [report, setReport] = useState<{ type: "group"; id: string } | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => rpc<Detail | null>("community_detail", { _id: id }).then(setD).catch(() => setD(null)), [id]);
  useEffect(() => { load(); }, [load]);

  if (d === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!d) return <Shell><div className="page narrow center stack"><h2>Community not available</h2><p className="muted">It may be private or deleted. Ask a member for an invite link.</p><Link className="btn" to="/explore">Explore communities</Link></div></Shell>;
  const c = d.community;
  const member = !!d.my_role;
  const admin = d.my_role === "owner" || d.my_role === "admin";
  const cat = groupCat(c.category);

  async function join() {
    if (!session) return nav(`/auth?mode=signup&next=/c/${id}`);
    setBusy(true);
    try {
      const r = await rpc<{ status: string }>("join_community", { _id: id });
      toast(r.status === "member" ? `Welcome to ${c.name}!` : "Request sent. An admin will approve you soon.", "ok");
      load();
    } catch (e) { toast(errText(e), "err"); }
    setBusy(false);
  }
  async function openRoom(r: Room) {
    if (r.is_member) return nav(`/g/${r.id}`);
    try {
      const out = await rpc<{ status: string }>("open_room", { _group: r.id });
      if (out.status === "member") nav(`/g/${r.id}`);
      else { toast("Request sent to the room admins", "ok"); load(); }
    } catch (e) { toast(errText(e), "err"); }
  }
  async function setPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true);
    try {
      const blob = await squareAvatar(f, 512);
      const path = `${id}/community-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (error) throw error;
      await rpc("update_community", { _id: id, _avatar_path: path });
      toast("Community photo updated", "ok"); load();
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }

  return (
    <Shell>
      <PageHead title="" back="/chats" action={<>
        {admin && <button className="icon-btn" onClick={() => setInvite(true)} aria-label="Invite"><Icon name="link" /></button>}
        {!admin && c.visibility === "public" && <button className="icon-btn" aria-label="Share" onClick={async () => { if ((await shareOrCopy(c.name, `${location.origin}/c/${id}`)) === "copied") toast("Link copied"); }}><Icon name="share" /></button>}
      </>} />
      <div className="page narrow comm-page">
        <div className="comm-hero">
          <div className="comm-banner" style={{ background: cat?.grad || "var(--grad)" }}><span>{cat?.icon || "✨"}</span></div>
          <button className="ip-photo comm-photo" disabled={!admin || busy} onClick={() => photoRef.current?.click()} aria-label={admin ? "Change community photo" : "Community photo"}>
            <Avatar name={c.name} seed={c.id} path={c.avatar_path} size={92} />
            {admin && <span className="ip-cam">{busy ? "…" : <Icon name="camera" size={15} />}</span>}
          </button>
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={setPhoto} />
          <h1>{c.name}</h1>
          <p className="muted">
            Community · {d.member_count} {d.member_count === 1 ? "member" : "members"}
            {cat ? ` · ${cat.icon} ${cat.label.split(" &")[0]}` : ""}
          </p>
          <div className="row gap-xs" style={{ justifyContent: "center" }}>
            <span className="pill">{c.visibility === "public" ? "Public" : "Private"}</span>
            <span className="pill">{c.join_mode === "auto" ? "Open to join" : "Approval needed"}</span>
            {d.my_role && d.my_role !== "member" && <span className="pill accent">{d.my_role === "owner" ? "Owner" : "Admin"}</span>}
          </div>
          {c.description && <p className="comm-desc">{c.description}</p>}
          {!member && (
            <div className="stack" style={{ width: "100%", maxWidth: 360 }}>
              <button className="btn primary lg block" disabled={busy || d.has_request || c.joining_paused} onClick={join}>
                {d.has_request ? "Request sent" : c.joining_paused ? "Joining paused" : c.join_mode === "auto" ? "Join community" : "Request to join"}
              </button>
              {c.rules && <small className="muted center">By joining you agree to the community rules below.</small>}
            </div>
          )}
        </div>

        <div className="ip-tabs" role="tablist">
          {(["rooms", "members", "about", ...(admin ? ["settings"] : [])] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "rooms" ? "Rooms" : t === "members" ? "Members" : t === "about" ? "About" : "Settings"}
              {t === "members" && admin && d.pending_requests > 0 && <b className="tab-dot">{d.pending_requests}</b>}
            </button>
          ))}
        </div>

        {tab === "rooms" && (
          <div className="stack">
            {!member && <p className="muted small center">{d.rooms.length ? "Join to enter these rooms." : "Join to see the rooms."}</p>}
            <div className="menu">
              {d.rooms.map((r) => (
                <button key={r.id} className="menu-row room-row" disabled={!member} onClick={() => openRoom(r)}>
                  <span className={"room-icon" + (r.room_access === "private" ? " priv" : "")}>{r.posting === "admins" ? <Icon name="megaphone" size={18} /> : r.room_access === "private" ? <Icon name="lock" size={17} /> : "#"}</span>
                  <span className="grow">
                    <strong className="ellipsis">{r.name}</strong>
                    <small className="muted ellipsis">{r.description || (r.posting === "admins" ? "Only admins post here" : r.room_access === "private" ? "Private room" : `${r.member_count} in this room`)}</small>
                  </span>
                  {r.unread > 0 && <span className="unread-badge">{r.unread}</span>}
                  {member && !r.is_member && (r.has_request ? <span className="muted small">Requested</span> : <span className="pill">{r.room_access === "private" ? "Request" : "Join"}</span>)}
                  {admin && <span className="icon-btn sm-icon" role="button" aria-label={`Edit ${r.name}`} onClick={(e) => { e.stopPropagation(); setRoomSheet(r); }}><Icon name="edit" size={16} /></span>}
                </button>
              ))}
              {admin && <button className="menu-row" onClick={() => setRoomSheet("new")}><span className="room-icon add"><Icon name="plus" size={18} /></span><span className="grow"><strong>Add a room</strong><small className="muted">e.g. Academics, Projects, Resources</small></span></button>}
            </div>
            {d.rooms.length === 0 && !admin && <Empty title="No rooms yet" />}
          </div>
        )}
        {tab === "members" && (member ? <Members d={d} onChanged={load} /> : <p className="muted center">Join to see who's here.</p>)}
        {tab === "about" && (
          <div className="stack">
            <div className="card"><h3>About</h3><p className="pre">{c.description || "No description yet."}</p><small className="muted">Created {ago(c.created_at)} ago</small></div>
            <div className="card"><h3>Rules</h3><p className="pre">{c.rules || "Follow the Porthio community guidelines: be respectful, no scams, no spam."}</p><Link to="/guidelines" className="link small">Porthio community guidelines</Link></div>
            {member && d.my_role !== "owner" && <div className="menu">
              <button className="menu-row" onClick={() => setReport({ type: "group", id: d.rooms[0]?.id || id })}><span className="tile t-gray"><Icon name="flag" size={18} /></span><span className="grow"><strong>Report community</strong></span></button>
              <button className="menu-row" onClick={async () => { if (!confirm(`Leave ${c.name}? You'll leave all its rooms.`)) return; try { await rpc("leave_community", { _id: id }); nav("/chats"); } catch (e) { toast(errText(e), "err"); } }}><span className="tile t-red"><Icon name="logout" size={18} /></span><span className="grow"><strong className="danger-text">Leave community</strong></span></button>
            </div>}
          </div>
        )}
        {tab === "settings" && admin && <Settings d={d} onChanged={load} onInvite={() => setInvite(true)} />}
      </div>

      <InviteSheet d={d} open={invite} onClose={() => setInvite(false)} onChanged={load} />
      <RoomSheet communityId={id} room={roomSheet} onClose={() => setRoomSheet(null)} onChanged={load} />
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </Shell>
  );
}

function InviteSheet({ d, open, onClose, onChanged }: { d: Detail; open: boolean; onClose: () => void; onChanged: () => void }) {
  const code = d.community.invite_code || "";
  const link = `${location.origin}/cj/${code}`;
  const [qr, setQr] = useState("");
  useEffect(() => { if (open && code) QRCode.toDataURL(link, { margin: 1, width: 360 }).then(setQr); }, [open, link, code]);
  return (
    <Sheet open={open} title="Invite to community" onClose={onClose}>
      <div className="stack center">
        {qr && <img className="invite-qr" src={qr} alt="QR code for the invite link" />}
        <div className="code-box">{link}</div>
        <p className="muted small">{d.community.join_mode === "auto" ? "Anyone with this link can join." : "People with this link can request to join."}</p>
        <div className="row gap wrap" style={{ justifyContent: "center" }}>
          <button className="btn primary" onClick={() => shareOrCopy(`Join "${d.community.name}" on Porthio`, link).then((r) => r === "copied" && toast("Link copied"))}><Icon name="share" size={18} /> Share link</button>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`Join "${d.community.name}" on Porthio: ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        </div>
        <button className="link" onClick={async () => { if (!confirm("Create a new link? The old one stops working.")) return; try { await rpc("rotate_community_invite", { _id: d.community.id }); onChanged(); toast("New link ready", "ok"); } catch (e) { toast(errText(e), "err"); } }}>Reset link</button>
      </div>
    </Sheet>
  );
}

function RoomSheet({ communityId, room, onClose, onChanged }: { communityId: string; room: Room | "new" | null; onClose: () => void; onChanged: () => void }) {
  const isNew = room === "new";
  const r = room && room !== "new" ? room : null;
  const [name, setName] = useState(""); const [desc, setDesc] = useState("");
  const [access, setAccess] = useState<"open" | "private">("open");
  const [posting, setPosting] = useState<"everyone" | "admins">("everyone");
  const [autoJoin, setAutoJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(r?.name || ""); setDesc(r?.description || ""); setAccess(r?.room_access || "open"); setPosting(r?.posting || "everyone"); setAutoJoin(r?.auto_join || false);
  }, [room]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      if (isNew) await rpc("create_room", { _community: communityId, _name: name, _access: access, _posting: posting, _auto_join: autoJoin, _description: desc });
      else await rpc("update_room", { _group: r!.id, _name: name, _description: desc, _access: access, _posting: posting, _auto_join: autoJoin });
      toast(isNew ? "Room added" : "Room updated", "ok"); onClose(); onChanged();
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={!!room} title={isNew ? "Add a room" : "Edit room"} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field"><span>Room name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Academics" required /></label>
        <label className="field"><span>What's it for? (optional)</span><input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={300} placeholder="e.g. Course questions, notes and past questions" /></label>
        <div className="field"><span>Who can enter</span>
          <div className="choice-grid">
            <button type="button" className={"choice-card" + (access === "open" ? " on" : "")} onClick={() => setAccess("open")}><Icon name="users" /><strong>All members</strong><small>Any community member can join</small></button>
            <button type="button" className={"choice-card" + (access === "private" ? " on" : "")} onClick={() => setAccess("private")}><Icon name="lock" /><strong>Private</strong><small>Hidden; admins approve access</small></button>
          </div>
        </div>
        <div className="field"><span>Who can post</span>
          <div className="seg">
            <button type="button" className={posting === "everyone" ? "on" : ""} onClick={() => setPosting("everyone")}>Everyone</button>
            <button type="button" className={posting === "admins" ? "on" : ""} onClick={() => setPosting("admins")}>Only admins</button>
          </div>
        </div>
        {access === "open" && <label className="check"><input type="checkbox" checked={autoJoin} onChange={(e) => setAutoJoin(e.target.checked)} /><span><strong>Add every member automatically</strong><small className="muted block">Good for General and Announcements.</small></span></label>}
        <button className="btn primary block" disabled={busy}>{busy ? "Saving..." : isNew ? "Add room" : "Save"}</button>
        {!isNew && r && <button type="button" className="btn danger block" onClick={async () => { if (!confirm(`Delete the room "${r.name}" and its messages for everyone?`)) return; try { await rpc("delete_room", { _group: r.id }); onClose(); onChanged(); toast("Room deleted"); } catch (err) { toast(errText(err), "err"); } }}>Delete room</button>}
      </form>
    </Sheet>
  );
}

function Members({ d, onChanged }: { d: Detail; onChanged: () => void }) {
  const { session } = useAuth();
  const me = session?.user.id;
  const cid = d.community.id;
  const admin = d.my_role === "owner" || d.my_role === "admin";
  const owner = d.my_role === "owner";
  const [rows, setRows] = useState<any[] | null>(null);
  const [reqs, setReqs] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<any>(null);
  const load = useCallback(() => {
    rpc<any[]>("community_members_list", { _id: cid }).then(setRows).catch(() => setRows([]));
    if (admin) rpc<any[]>("community_requests_list", { _id: cid }).then(setReqs).catch(() => {});
  }, [cid, admin]);
  useEffect(() => { load(); }, [load]);
  async function decide(u: string, ok: boolean) { try { await rpc("decide_community_request", { _id: cid, _user: u, _approve: ok }); load(); onChanged(); } catch (e) { toast(errText(e), "err"); } }
  async function act(m: any, a: string) {
    const msg: Record<string, string> = { admin: `Make ${m.display_name} a community admin? They'll manage every room.`, member: `Dismiss ${m.display_name} as admin?`, owner: `Make ${m.display_name} the owner? You'll stay an admin.`, remove: `Remove ${m.display_name} from the community and all its rooms?`, ban: `Remove and block ${m.display_name}?` };
    if (!confirm(msg[a])) return;
    try {
      if (a === "admin" || a === "member") await rpc("set_community_role", { _id: cid, _user: m.user_id, _role: a });
      if (a === "owner") await rpc("transfer_community", { _id: cid, _user: m.user_id });
      if (a === "remove" || a === "ban") await rpc("remove_community_member", { _id: cid, _user: m.user_id, _ban: a === "ban" });
      setSel(null); load(); onChanged();
    } catch (e) { toast(errText(e), "err"); }
  }
  if (!rows) return <Spinner />;
  const list = rows.filter((r) => r.display_name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="stack">
      {admin && reqs.length > 0 && (
        <div className="menu">
          <small className="menu-label">Waiting to join ({reqs.length})</small>
          {reqs.map((r) => (
            <div key={r.user_id} className="menu-row">
              <Avatar name={r.display_name} seed={r.user_id} path={r.avatar_path} size={38} />
              <span className="grow"><strong>{r.display_name}</strong><small className="muted">{ago(r.created_at)} ago</small></span>
              <button className="btn sm" onClick={() => decide(r.user_id, false)}>Decline</button>
              <button className="btn sm primary" onClick={() => decide(r.user_id, true)}>Approve</button>
            </div>
          ))}
        </div>
      )}
      <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${rows.length} members`} /></label>
      <div className="menu">
        {list.map((m) => {
          const can = admin && m.user_id !== me && m.role !== "owner" && (owner || m.role === "member");
          return (
            <button key={m.user_id} className="menu-row" onClick={() => can && setSel(m)}>
              <Avatar name={m.display_name} seed={m.user_id} path={m.avatar_path} size={40} />
              <span className="grow"><strong>{m.user_id === me ? "You" : m.display_name}</strong><small className="muted">{m.school || `Joined ${ago(m.joined_at)} ago`}</small></span>
              {m.role !== "member" && <span className="role-label">{m.role === "owner" ? "Owner" : "Admin"}</span>}
              {can && <Icon name="chevron" size={16} />}
            </button>
          );
        })}
      </div>
      <Sheet open={!!sel} title={sel?.display_name || ""} onClose={() => setSel(null)}>
        {sel && <div className="menu">
          {owner && (sel.role === "member"
            ? <button className="menu-row" onClick={() => act(sel, "admin")}><span className="tile t-blue"><Icon name="shield" size={18} /></span><span className="grow"><strong>Make community admin</strong></span></button>
            : <button className="menu-row" onClick={() => act(sel, "member")}><span className="tile t-gray"><Icon name="shield" size={18} /></span><span className="grow"><strong>Dismiss as admin</strong></span></button>)}
          {owner && <button className="menu-row" onClick={() => act(sel, "owner")}><span className="tile t-purple"><Icon name="sparkle" size={18} /></span><span className="grow"><strong>Make owner</strong></span></button>}
          <button className="menu-row" onClick={() => act(sel, "remove")}><span className="tile t-red"><Icon name="logout" size={18} /></span><span className="grow"><strong>Remove from community</strong></span></button>
          <button className="menu-row" onClick={() => act(sel, "ban")}><span className="tile t-red"><Icon name="x" size={18} /></span><span className="grow"><strong className="danger-text">Remove and block</strong></span></button>
        </div>}
      </Sheet>
    </div>
  );
}

function Settings({ d, onChanged, onInvite }: { d: Detail; onChanged: () => void; onInvite: () => void }) {
  const c = d.community;
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(c.name); const [desc, setDesc] = useState(c.description || ""); const [rules, setRules] = useState(c.rules || "");
  const [cat, setCat] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);
  async function save(patch: Record<string, unknown>, msg = "Saved") { try { await rpc("update_community", { _id: c.id, ...patch }); onChanged(); toast(msg, "ok"); } catch (e) { toast(errText(e), "err"); } }
  const Toggle = ({ on }: { on: boolean }) => <span className={"switch" + (on ? " on" : "")} aria-hidden><i /></span>;
  return (
    <div className="stack">
      <div className="menu">
        <small className="menu-label">Community info</small>
        <button className="menu-row" onClick={() => setEdit(true)}><span className="tile t-gray"><Icon name="edit" size={18} /></span><span className="grow"><strong>Name, description and rules</strong></span><Icon name="chevron" size={16} /></button>
        <button className="menu-row" onClick={() => setCat(true)}><span className="tile t-gray"><Icon name="sparkle" size={18} /></span><span className="grow"><strong>Category</strong></span><span className="muted small">{groupCat(c.category)?.label.split(" &")[0] || "None"}</span><Icon name="chevron" size={16} /></button>
      </div>
      <div className="menu">
        <small className="menu-label">Who can find and join</small>
        <button className="menu-row" onClick={() => save({ _visibility: c.visibility === "public" ? "private" : "public" }, c.visibility === "public" ? "Now private: invite link only" : "Now public: listed in Explore")}>
          <span className="tile t-purple"><Icon name="compass" size={18} /></span><span className="grow"><strong>Public community</strong><small className="muted">{c.visibility === "public" ? "On: listed in Explore; rooms and members stay members-only" : "Off: only people with your invite link can find it"}</small></span><Toggle on={c.visibility === "public"} /></button>
        <button className="menu-row" onClick={() => save({ _join_mode: c.join_mode === "auto" ? "approval" : "auto" })}>
          <span className="tile t-blue"><Icon name="shield" size={18} /></span><span className="grow"><strong>Approve new members</strong><small className="muted">{c.join_mode === "approval" ? "On: admins approve each new member" : "Off: anyone who finds it can join"}</small></span><Toggle on={c.join_mode === "approval"} /></button>
        <button className="menu-row" onClick={() => save({ _joining_paused: !c.joining_paused })}>
          <span className="tile t-gray"><Icon name="lock" size={18} /></span><span className="grow"><strong>Pause new joins</strong></span><Toggle on={c.joining_paused} /></button>
        <button className="menu-row" onClick={onInvite}><span className="tile t-orange"><Icon name="link" size={18} /></span><span className="grow"><strong>Invite link and QR code</strong></span><Icon name="chevron" size={16} /></button>
      </div>
      {d.my_role === "owner" && (
        <div className="menu danger-zone">
          <small className="menu-label">Delete community</small>
          <div className="stack" style={{ padding: "4px 10px 10px" }}>
            <small className="muted">Everyone loses access to this community and all {d.rooms.length} rooms, their messages and files. This can't be undone from the app. Type the community name to confirm.</small>
            <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={c.name} />
            <button className="btn danger" disabled={confirmName.trim() !== c.name || deleting} onClick={async () => { if (!confirm(`Delete "${c.name}" for everyone?`)) return; setDeleting(true); try { await rpc("delete_community", { _id: c.id, _confirm_name: confirmName }); nav("/chats", { replace: true }); } catch (e) { toast(errText(e), "err"); setDeleting(false); } }}>{deleting ? "Deleting..." : "Delete community"}</button>
          </div>
        </div>
      )}
      <Sheet open={edit} title="Edit community" onClose={() => setEdit(false)}>
        <form className="stack" onSubmit={async (e) => { e.preventDefault(); await save({ _name: name, _description: desc, _rules: rules }); setEdit(false); }}>
          <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
          <label className="field"><span>Description</span><textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={1000} /></label>
          <label className="field"><span>Rules</span><textarea rows={5} value={rules} onChange={(e) => setRules(e.target.value)} maxLength={2000} placeholder={"1. Be respectful\n2. No spam or adverts\n3. Stay on topic in each room"} /></label>
          <button className="btn primary block">Save</button>
        </form>
      </Sheet>
      <Sheet open={cat} title="Category" onClose={() => setCat(false)}>
        <div className="menu">{GROUP_CATS.map((x) => <button key={x.id} className="menu-row" onClick={() => { save({ _category: x.id }); setCat(false); }}><span className="grow"><strong>{x.icon} {x.label}</strong></span>{c.category === x.id && <Icon name="check" size={18} />}</button>)}</div>
      </Sheet>
    </div>
  );
}
