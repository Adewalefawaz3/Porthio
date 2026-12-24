import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import QRCode from "qrcode";
import { Avatar, Empty, Icon, ReportSheet, Sheet, Spinner, toast } from "../ui";
import { errText, rpc, signedUrl, supabase } from "../../lib/supabase";
import { openDm } from "../../lib/dm";
import { squareAvatar } from "../../lib/image";
import { ago, fileSize, shareOrCopy, timeOnly, dayLabel } from "../../lib/util";
import { FileChip } from "./Chat";
import Schedule from "./Schedule";
import { PollCard, usePolls } from "./PollKit";
import type { Ctx, Member, Msg } from "./types";
import { groupCat } from "../../lib/categories";
import { CategorySelect } from "../CategorySelect";

export type InfoTab = "members" | "media" | "settings";

/** Full-screen group info, laid out like WhatsApp / Telegram group profiles. */
export default function Info({ ctx, open, tab, setTab, onClose, onChanged, requests, onVoice }: {
  ctx: Ctx; open: boolean; tab: InfoTab; setTab: (t: InfoTab) => void; onClose: () => void; onChanged: () => void; requests: number; onVoice: () => void;
}) {
  const { group } = ctx;
  const [invite, setInvite] = useState(false);
  const [search, setSearch] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  if (!open) return null;
  const dm = !!group.is_direct;
  const tabs: InfoTab[] = dm ? ["media", "settings"] : ["members", "media", "settings"];
  const t: InfoTab = tabs.includes(tab) ? tab : tabs[0];

  async function setPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true);
    try {
      const blob = await squareAvatar(f, 512);
      const path = `${group.id}/group-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (error) throw error;
      await rpc("update_group", { _group: group.id, _avatar_path: path });
      onChanged(); toast("Group photo updated", "ok");
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }

  return (
    <div className="info-page" role="dialog" aria-label="Group info">
      <div className="ip-top">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
        <span className="grow" />
      </div>
      <div className="ip-scroll">
        <div className="ip-hero">
          {dm ? <span className="ip-photo"><Avatar name={ctx.peer?.display_name || "Private chat"} seed={ctx.peer?.id || group.id} path={ctx.peer?.avatar_path || null} size={112} /></span> : <button className="ip-photo" disabled={!ctx.isAdmin || busy} onClick={() => photoRef.current?.click()} aria-label={ctx.isAdmin ? "Change group photo" : "Group photo"}>
            <Avatar name={group.name} seed={group.id} path={group.avatar_path} size={112} />
            {ctx.isAdmin && <span className="ip-cam">{busy ? "…" : <Icon name="camera" size={16} />}</span>}
          </button>}
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={setPhoto} />
          <h1>{dm ? ctx.peer?.display_name || "Private chat" : group.name}</h1>
          {dm ? <p className="muted">Private chat{ctx.peer?.username ? <> · <Link to={`/u/${ctx.peer.username}`}>@{ctx.peer.username}</Link></> : null}</p>
            : <p className="muted">Group · {ctx.members.size} {ctx.members.size === 1 ? "member" : "members"}</p>}
          {group.description && (
            <p className={"ip-desc" + (more ? " open" : "")} onClick={() => setMore(!more)}>{group.description}</p>
          )}
          <div className="ip-actions">
            <button onClick={() => { onClose(); onVoice(); }}><Icon name="phone" size={22} /><span>Voice call</span></button>
            {dm ? ctx.peer?.username && <Link to={`/u/${ctx.peer.username}`}><Icon name="user" size={22} /><span>Profile</span></Link>
              : <button onClick={() => setInvite(true)}><Icon name="share" size={22} /><span>Invite</span></button>}
            <button onClick={() => setSearch(true)}><Icon name="search" size={22} /><span>Search</span></button>
          </div>
        </div>

        <div className="ip-tabs" role="tablist">
          {tabs.map((x) => (
            <button key={x} role="tab" aria-selected={t === x} className={t === x ? "on" : ""} onClick={() => setTab(x)}>
              {x === "members" ? "Members" : x === "media" ? "Media" : "Settings"}
              {x === "members" && ctx.isAdmin && requests > 0 && <b className="tab-dot">{requests}</b>}
            </button>
          ))}
        </div>

        <div className="ip-body">
          {t === "members" && <Members ctx={ctx} onInvite={() => setInvite(true)} onChanged={onChanged} requests={requests} />}
          {t === "media" && <Media ctx={ctx} />}
          {t === "settings" && <Settings ctx={ctx} onChanged={onChanged} onInvite={() => setInvite(true)} />}
        </div>
      </div>
      <InviteSheet ctx={ctx} open={invite} onClose={() => setInvite(false)} onChanged={onChanged} />
      <SearchSheet ctx={ctx} open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
function InviteSheet({ ctx, open, onClose, onChanged }: { ctx: Ctx; open: boolean; onClose: () => void; onChanged: () => void }) {
  const g = ctx.group;
  const link = `${window.location.origin}/j/${g.invite_code}`;
  const [qr, setQr] = useState("");
  useEffect(() => { if (open) QRCode.toDataURL(link, { margin: 1, width: 360 }).then(setQr); }, [open, link]);
  async function reset() {
    if (!confirm("Create a new link? The old link and code will stop working. Current members stay in.")) return;
    try { await rpc("rotate_invite", { _group: g.id }); onChanged(); toast("New invite link ready", "ok"); } catch (e) { toast(errText(e), "err"); }
  }
  return (
    <Sheet open={open} title="Invite to group" onClose={onClose}>
      <div className="stack center">
        {qr && <img className="invite-qr" src={qr} alt="QR code for the invite link" />}
        <small className="muted">Scan to join, or share the link</small>
        <div className="code-box">{link}</div>
        <p className="muted small">Code: <strong className="mono">{g.invite_code}</strong> · {g.joining_paused ? "New joins are paused" : g.join_mode === "auto" ? "Members are auto-accepted" : "An admin approves each new member"}</p>
        <div className="row gap wrap" style={{ justifyContent: "center" }}>
          <button className="btn primary" onClick={() => shareOrCopy(`Join "${g.name}" on Porthio`, link).then((r) => r === "copied" && toast("Link copied"))}><Icon name="share" size={18} /> Share link</button>
          <button className="btn" onClick={async () => { await navigator.clipboard?.writeText(link); toast("Link copied"); }}><Icon name="copy" size={18} /> Copy</button>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(`Join "${g.name}" on Porthio: ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        </div>
        {ctx.isAdmin && <button className="link" onClick={reset}>Reset link</button>}
      </div>
    </Sheet>
  );
}

function SearchSheet({ ctx, open, onClose }: { ctx: Ctx; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Msg[] | null>(null);
  useEffect(() => {
    const term = q.trim().replace(/[%_,()]/g, "");
    if (!open || term.length < 2) { setRows(null); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from("messages").select("*").eq("group_id", ctx.group.id).is("deleted_at", null)
        .or(`body.ilike.%${term}%,file_name.ilike.%${term}%`).order("id", { ascending: false }).limit(50);
      setRows((data || []) as Msg[]);
    }, 300);
    return () => clearTimeout(t);
  }, [q, open, ctx.group.id]);
  return (
    <Sheet open={open} title="Search messages" onClose={onClose}>
      <div className="stack">
        <label className="search-pill"><Icon name="search" size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this group" autoFocus /></label>
        {rows?.length === 0 && <p className="muted center">No messages found.</p>}
        {rows?.map((m) => (
          <div key={m.id} className="search-hit">
            <small className="muted">{ctx.members.get(m.user_id)?.display_name || "Member"} · {dayLabel(m.created_at)} {timeOnly(m.created_at)}</small>
            <span>{m.body || m.file_name}</span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
function Members({ ctx, onInvite, onChanged, requests }: { ctx: Ctx; onInvite: () => void; onChanged: () => void; requests: number }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Member | null>(null);
  const [showReq, setShowReq] = useState(false);
  const [bans, setBans] = useState<any[]>([]);
  const isOwner = ctx.myRole === "owner";
  const all = [...ctx.members.values()].sort((a, b) => (a.user_id === ctx.me ? -1 : b.user_id === ctx.me ? 1 : 0));
  const list = all.filter((m) => m.display_name.toLowerCase().includes(q.toLowerCase()));
  const loadBans = useCallback(() => { if (ctx.isAdmin) rpc<any[]>("group_bans_list", { _group: ctx.group.id }).then(setBans).catch(() => {}); }, [ctx.isAdmin, ctx.group.id]);
  useEffect(() => { loadBans(); }, [loadBans]);
  const canManage = (m: Member) => ctx.isAdmin && m.user_id !== ctx.me && m.role !== "owner" && (isOwner || m.role === "member");

  async function act(m: Member, a: "admin" | "member" | "owner" | "remove" | "ban") {
    const msg = { admin: `Make ${m.display_name} a group admin?`, member: `Dismiss ${m.display_name} as admin?`, owner: `Make ${m.display_name} the group owner? You'll stay an admin.`, remove: `Remove ${m.display_name} from the group?`, ban: `Remove and block ${m.display_name}? They won't be able to rejoin with the link.` }[a];
    if (!confirm(msg)) return;
    try {
      if (a === "admin" || a === "member") await rpc("set_member_role", { _group: ctx.group.id, _user: m.user_id, _role: a });
      if (a === "owner") await rpc("transfer_ownership", { _group: ctx.group.id, _user: m.user_id });
      if (a === "remove" || a === "ban") await rpc("remove_member", { _group: ctx.group.id, _user: m.user_id, _ban: a === "ban" });
      setSel(null); ctx.reloadMembers(); loadBans(); onChanged();
    } catch (e) { toast(errText(e), "err"); }
  }

  return (
    <div className="stack">
      <div className="row between"><span className="ip-count">{ctx.members.size} members</span>
        <label className="search-pill sm"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search members" /></label></div>
      <div className="menu">
        <button className="menu-row" onClick={onInvite}><span className="tile t-orange"><Icon name="plus" size={18} /></span><span className="grow"><strong>Add members</strong><small className="muted">Share the invite link or QR code</small></span><Icon name="chevron" size={16} /></button>
        {ctx.isAdmin && (
          <button className="menu-row" onClick={() => setShowReq(!showReq)}><span className="tile t-blue"><Icon name="users" size={18} /></span>
            <span className="grow"><strong>Join requests</strong><small className="muted">{requests ? `${requests} waiting` : ctx.group.join_mode === "auto" ? "Not needed: people join straight away" : "No one waiting"}</small></span>
            {requests > 0 ? <span className="unread-badge">{requests}</span> : <Icon name="chevron" size={16} />}</button>
        )}
        {showReq && ctx.isAdmin && <Requests ctx={ctx} onChanged={onChanged} />}
        {list.map((m) => (
          <button key={m.user_id} className="menu-row" onClick={() => setSel(m)}>
            <Avatar name={m.display_name} seed={m.user_id} path={m.avatar_path} size={42} />
            <span className="grow"><strong>{m.user_id === ctx.me ? "You" : m.display_name}</strong><small className="muted">{m.school || `Joined ${ago(m.joined_at)} ago`}</small></span>
            {m.role !== "member" && <span className="role-label">{m.role === "owner" ? "Owner" : "Admin"}</span>}
            <Icon name="chevron" size={16} />
          </button>
        ))}
      </div>
      {ctx.isAdmin && bans.length > 0 && (
        <div className="menu">
          <small className="menu-label">Blocked from this group</small>
          {bans.map((b) => (
            <div key={b.user_id} className="menu-row">
              <Avatar name={b.display_name} seed={b.user_id} size={36} /><span className="grow">{b.display_name}</span>
              <button className="link" onClick={async () => { await rpc("unban_member", { _group: ctx.group.id, _user: b.user_id }).catch((e) => toast(errText(e), "err")); loadBans(); }}>Unblock</button>
            </div>
          ))}
        </div>
      )}
      <Sheet open={!!sel} title={sel?.display_name || ""} onClose={() => setSel(null)}>
        {sel && (
          <div className="stack">
            <div className="center"><Avatar name={sel.display_name} seed={sel.user_id} path={sel.avatar_path} size={72} /><p className="muted">{sel.role === "owner" ? "Group owner" : sel.role === "admin" ? "Group admin" : "Member"}{sel.school ? " · " + sel.school : ""}</p></div>
            <MemberProfileLink userId={sel.user_id} me={ctx.me} />
            {canManage(sel) && <div className="menu">
              {isOwner && (sel.role === "member"
                ? <button className="menu-row" onClick={() => act(sel, "admin")}><span className="tile t-blue"><Icon name="shield" size={18} /></span><span className="grow"><strong>Make group admin</strong></span></button>
                : <button className="menu-row" onClick={() => act(sel, "member")}><span className="tile t-gray"><Icon name="shield" size={18} /></span><span className="grow"><strong>Dismiss as admin</strong></span></button>)}
              {isOwner && <button className="menu-row" onClick={() => act(sel, "owner")}><span className="tile t-purple"><Icon name="sparkle" size={18} /></span><span className="grow"><strong>Make group owner</strong></span></button>}
              <button className="menu-row" onClick={() => act(sel, "remove")}><span className="tile t-red"><Icon name="logout" size={18} /></span><span className="grow"><strong>Remove from group</strong></span></button>
              <button className="menu-row" onClick={() => act(sel, "ban")}><span className="tile t-red"><Icon name="x" size={18} /></span><span className="grow"><strong className="danger-text">Remove and block</strong><small className="muted">They can't rejoin with the link</small></span></button>
            </div>}
          </div>
        )}
      </Sheet>
    </div>
  );
}

/** Private chat: block or unblock the other person. */
function DmSafety({ ctx }: { ctx: Ctx }) {
  const peer = ctx.peer;
  const [blocked, setBlocked] = useState<boolean | null>(null);
  useEffect(() => {
    if (!peer) return;
    supabase.from("user_blocks").select("blocked").eq("blocker", ctx.me).eq("blocked", peer.id).maybeSingle().then(({ data }) => setBlocked(!!data));
  }, [peer, ctx.me]);
  if (!peer) return null;
  const first = peer.display_name.split(" ")[0];
  async function flip() {
    if (!blocked && !confirm(`Block ${first}? They won't be able to message you privately, and you won't be able to message them.`)) return;
    try { await rpc("set_block", { _user: peer!.id, _blocked: !blocked }); setBlocked(!blocked); toast(blocked ? `${first} is unblocked` : `${first} is blocked`, "ok"); }
    catch (e) { toast(errText(e), "err"); }
  }
  return (
    <div className="menu">
      <small className="menu-label">Privacy</small>
      <button className="menu-row" onClick={flip} disabled={blocked === null}>
        <span className="tile t-red"><Icon name="x" size={18} /></span>
        <span className="grow"><strong className={blocked ? "" : "danger-text"}>{blocked ? `Unblock ${first}` : `Block ${first}`}</strong><small className="muted">{blocked ? "You can message each other again" : "Stops private messages both ways"}</small></span>
      </button>
    </div>
  );
}

/** "View profile" button for a group member (looks up their @username). */
function MemberProfileLink({ userId, me }: { userId: string; me?: string }) {
  const nav = useNavigate();
  const [u, setU] = useState<string | null | undefined>(undefined);
  useEffect(() => { supabase.from("profiles").select("username").eq("id", userId).maybeSingle().then(({ data }) => setU(data?.username || null)); }, [userId]);
  return (
    <div className="row gap">
      {u && <Link className="btn grow" to={`/u/${u}`}><Icon name="user" size={16} /> View profile</Link>}
      {me && me !== userId && <button className="btn primary grow" onClick={() => openDm(userId, nav)}><Icon name="chat" size={16} /> Message</button>}
    </div>
  );
}

function Requests({ ctx, onChanged }: { ctx: Ctx; onChanged: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const load = useCallback(() => rpc<any[]>("group_requests", { _group: ctx.group.id }).then(setRows).catch((e) => toast(errText(e), "err")), [ctx.group.id]);
  useEffect(() => { load(); }, [load]);
  async function decide(u: string, approve: boolean) {
    try { await rpc("decide_request", { _group: ctx.group.id, _user: u, _approve: approve }); load(); onChanged(); ctx.reloadMembers(); } catch (e) { toast(errText(e), "err"); }
  }
  async function all() {
    try { const n = await rpc<number>("approve_all", { _group: ctx.group.id }); toast(`${n} approved`, "ok"); load(); onChanged(); ctx.reloadMembers(); } catch (e) { toast(errText(e), "err"); }
  }
  if (!rows) return <Spinner />;
  if (!rows.length) return <p className="muted small" style={{ padding: "4px 10px" }}>No one is waiting right now.</p>;
  return (
    <div className="req-box">
      {rows.length > 1 && <button className="btn sm primary" onClick={all}>Approve all {rows.length}</button>}
      {rows.map((r) => (
        <div key={r.user_id} className="menu-row">
          <Avatar name={r.display_name} seed={r.user_id} path={r.avatar_path} size={38} />
          <span className="grow"><strong>{r.display_name}</strong><small className="muted">{[r.school, ago(r.created_at) + " ago"].filter(Boolean).join(" · ")}</small></span>
          <button className="btn sm" onClick={() => decide(r.user_id, false)}>Decline</button>
          <button className="btn sm primary" onClick={() => decide(r.user_id, true)}>Approve</button>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
function Media({ ctx }: { ctx: Ctx }) {
  const [files, setFiles] = useState<Msg[] | null>(null);
  const [sec, setSec] = useState<"photos" | "docs" | "polls" | "timetable">("photos");
  const pollKit = usePolls(ctx.group.id, false);
  useEffect(() => {
    supabase.from("messages").select("*").eq("group_id", ctx.group.id).eq("kind", "file").is("deleted_at", null)
      .order("id", { ascending: false }).limit(300).then(({ data }) => setFiles((data || []) as Msg[]));
  }, [ctx.group.id]);
  const photos = (files || []).filter((m) => (m.file_mime || "").startsWith("image/"));
  const docs = (files || []).filter((m) => !(m.file_mime || "").startsWith("image/"));
  const polls = [...pollKit.polls.values()];
  return (
    <div className="stack">
      <div className="chips">
        <button className={"chip" + (sec === "photos" ? " on" : "")} onClick={() => setSec("photos")}><Icon name="image" size={15} /> Photos {photos.length ? <b>{photos.length}</b> : null}</button>
        <button className={"chip" + (sec === "docs" ? " on" : "")} onClick={() => setSec("docs")}><Icon name="file" size={15} /> Docs {docs.length ? <b>{docs.length}</b> : null}</button>
        <button className={"chip" + (sec === "polls" ? " on" : "")} onClick={() => setSec("polls")}><Icon name="chart" size={15} /> Polls {polls.length ? <b>{polls.length}</b> : null}</button>
        <button className={"chip" + (sec === "timetable" ? " on" : "")} onClick={() => setSec("timetable")}><Icon name="calendar2" size={15} /> Timetable</button>
      </div>
      {!files && sec !== "timetable" && <Spinner />}
      {sec === "photos" && files && (photos.length ? <div className="photo-grid">{photos.map((m) => <Thumb key={m.id} m={m} />)}</div> : <Empty title="No photos yet" text="Photos shared in the chat show up here." />)}
      {sec === "docs" && files && (docs.length ? <div className="menu">{docs.map((m) => (
        <div key={m.id} className="doc-row"><FileChip m={m} /><small className="muted">{ctx.members.get(m.user_id)?.display_name || "Member"} · {ago(m.created_at)} · {fileSize(m.file_size)}</small></div>
      ))}</div> : <Empty title="No documents yet" text="PDFs, slides and handouts shared in the chat show up here." />)}
      {sec === "polls" && (polls.length ? <div className="stack">{polls.map((p) => (
        <div className="card" key={p.id}><PollCard poll={p} canClose={p.created_by === ctx.me || ctx.isAdmin} onVote={(o) => pollKit.vote(p.id, o)} onClose={() => pollKit.close(p.id)} /></div>
      ))}</div> : <Empty title="No polls yet" text="Tap + in the chat and choose Poll." />)}
      {sec === "timetable" && <Schedule ctx={ctx} />}
    </div>
  );
}

function Thumb({ m }: { m: Msg }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { if (m.file_path) signedUrl(m.file_path).then(setSrc).catch(() => {}); }, [m.file_path]);
  return <button className="thumb" onClick={() => src && window.open(src, "_blank", "noopener")}>{src ? <img src={src} alt={m.file_name || ""} loading="lazy" /> : null}</button>;
}

/* ------------------------------------------------------------------ */
function Settings({ ctx, onChanged, onInvite }: { ctx: Ctx; onChanged: () => void; onInvite: () => void }) {
  const g = ctx.group;
  const nav = useNavigate();
  const admin = ctx.isAdmin;
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(g.name);
  const [desc, setDesc] = useState(g.description || "");
  const [pick, setPick] = useState<null | "posting" | "slow" | "cat" | "delete">(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [report, setReport] = useState<{ type: "group"; id: string } | null>(null);
  const admins = [...ctx.members.values()].filter((m) => m.role !== "member").map((m) => (m.user_id === ctx.me ? "You" : m.display_name));
  async function save(patch: Record<string, unknown>, msg = "Saved") {
    try { await rpc("update_group", { _group: g.id, ...patch }); onChanged(); toast(msg, "ok"); } catch (e) { toast(errText(e), "err"); }
  }
  async function leave() {
    const owner = ctx.myRole === "owner";
    if (!confirm(g.is_direct ? "Delete this chat from your list?" : owner && ctx.members.size === 1 ? "You're the only member. Leaving will delete the group. Continue?" : "Leave this group?")) return;
    try { await rpc("leave_group", { _group: g.id }); nav("/chats", { replace: true }); } catch (e) { toast(errText(e), "err"); }
  }
  const slowLabel = (s: number) => (s === 0 ? "Off" : s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : "5 minutes");
  // my notification setting for this group
  const [muted, setMuted] = useState<string | null | undefined>(undefined);
  const [muteSheet, setMuteSheet] = useState(false);
  useEffect(() => { supabase.from("group_members").select("muted_until").eq("group_id", g.id).eq("user_id", ctx.me).maybeSingle().then(({ data }) => setMuted((data as any)?.muted_until ?? null)); }, [g.id, ctx.me]);
  const mutedNow = !!muted && new Date(muted) > new Date();
  const muteLabel = !mutedNow ? "On" : new Date(muted!).getFullYear() > 9000 ? "Muted" : "Muted until " + new Date(muted!).toLocaleString("en-NG", { weekday: "short", hour: "numeric", minute: "2-digit" });
  async function mute(hours: number | null) {
    const until = hours === null ? null : hours < 0 ? "infinity" : new Date(Date.now() + hours * 3600e3).toISOString();
    try { await rpc("set_group_mute", { _group: g.id, _until: until }); setMuted(until === "infinity" ? "9999-12-31T00:00:00Z" : until); setMuteSheet(false); toast(hours === null ? "Notifications on" : "Muted", "ok"); }
    catch (e) { toast(errText(e), "err"); }
  }
  const Toggle = ({ on }: { on: boolean }) => <span className={"switch" + (on ? " on" : "")} aria-hidden><i /></span>;

  return (
    <div className="stack">
      {g.is_direct && <DmSafety ctx={ctx} />}
      {admin && !g.is_direct && (
        <div className="menu">
          <button className="menu-row" onClick={() => setEdit(true)}><span className="tile t-gray"><Icon name="edit" size={18} /></span><span className="grow"><strong>Edit group info</strong><small className="muted ellipsis">{g.description ? "Name and about" : "Add an about so people know what this group is for"}</small></span><Icon name="chevron" size={16} /></button>
        </div>
      )}
      {g.community_id && (
        <div className="menu">
          <small className="menu-label">Community</small>
          <button className="menu-row" onClick={() => nav(`/c/${g.community_id}`)}><span className="tile t-purple"><Icon name="compass" size={18} /></span><span className="grow"><strong>Open community</strong><small className="muted">Community admins choose who can join and post in this room</small></span><Icon name="chevron" size={16} /></button>
        </div>
      )}
      {!g.community_id && !g.is_direct && <div className="menu">
        <small className="menu-label">Invites</small>
        <button className="menu-row" onClick={onInvite}><span className="tile t-orange"><Icon name="link" size={18} /></span><span className="grow"><strong>Invite link</strong><small className="muted">{g.joining_paused ? "Turned off" : "Share the link or QR code"}</small></span><Icon name="chevron" size={16} /></button>
        <button className="menu-row" disabled={!admin} onClick={() => save({ _join_mode: g.join_mode === "approval" ? "auto" : "approval" }, g.join_mode === "approval" ? "People with the link can now join straight away" : "New members now need an admin's approval")}>
          <span className="tile t-blue"><Icon name="shield" size={18} /></span>
          <span className="grow"><strong>Approve new members</strong><small className="muted">{g.join_mode === "approval" ? "Admins accept each request" : "People join straight away"}</small></span>
          {admin ? <Toggle on={g.join_mode === "approval"} /> : <span className="muted small">{g.join_mode === "approval" ? "On" : "Off"}</span>}
        </button>
        <button className="menu-row" disabled={!admin} onClick={() => save({ _joining_paused: !g.joining_paused }, g.joining_paused ? "Invite link turned back on" : "Invite link turned off")}>
          <span className="tile t-gray"><Icon name="lock" size={18} /></span>
          <span className="grow"><strong>Invite link on</strong><small className="muted">{g.joining_paused ? "Off: nobody new can join for now" : "Anyone with the link can join or ask to join"}</small></span>
          {admin ? <Toggle on={!g.joining_paused} /> : <span className="muted small">{g.joining_paused ? "Off" : "On"}</span>}
        </button>
      </div>}
      <div className="menu">
        <small className="menu-label">Notifications</small>
        <button className="menu-row" onClick={() => setMuteSheet(true)}><span className="tile t-red"><Icon name="bell" size={18} /></span><span className="grow"><strong>Notifications</strong><small className="muted">{muted === undefined ? "…" : muteLabel}</small></span><Icon name="chevron" size={16} /></button>
      </div>
      <Sheet open={muteSheet} title="Notifications for this group" onClose={() => setMuteSheet(false)}>
        <div className="menu">
          {[["On", null], ["Mute for 1 hour", 1], ["Mute for 8 hours", 8], ["Mute for 1 week", 168], ["Mute until I turn it back on", -1]].map(([label, h]) => (
            <button key={String(label)} className="menu-row" onClick={() => mute(h as number | null)}><span className="grow"><strong>{label as string}</strong></span></button>
          ))}
        </div>
        <small className="muted">Muting stops alerts on your phone and computer. Messages still arrive in the chat.</small>
      </Sheet>
      {!g.is_direct && <div className="menu">
        <small className="menu-label">Chat permissions</small>
        <button className="menu-row" disabled={!admin} onClick={() => setPick("posting")}><span className="tile t-green"><Icon name="chat" size={18} /></span><span className="grow"><strong>Send messages</strong><small className="muted">{g.posting === "everyone" ? "All members" : "Only admins"}</small></span>{admin && <Icon name="chevron" size={16} />}</button>
        <button className="menu-row" disabled={!admin} onClick={() => setPick("slow")}><span className="tile t-purple"><Icon name="clock" size={18} /></span><span className="grow"><strong>Slow mode</strong><small className="muted">{g.slow_mode_s ? `Members wait ${slowLabel(g.slow_mode_s)} between messages` : "Off"}</small></span>{admin && <Icon name="chevron" size={16} />}</button>
        <div className="menu-row"><span className="tile t-blue"><Icon name="users" size={18} /></span><span className="grow"><strong>Admins</strong><small className="muted ellipsis">{admins.join(", ")}</small></span></div>
      </div>}
      <div className="menu">
        <button className="menu-row" onClick={leave}><span className="tile t-red"><Icon name="logout" size={18} /></span><span className="grow"><strong className="danger-text">{g.is_direct ? "Delete chat" : "Leave group"}</strong>{g.is_direct && <small className="muted">Removes it from your list. It comes back if they message you again.</small>}</span></button>
        <button className="menu-row" onClick={() => setReport({ type: "group", id: g.id })}><span className="tile t-red"><Icon name="flag" size={18} /></span><span className="grow"><strong className="danger-text">{g.is_direct ? "Report chat" : "Report group"}</strong></span></button>
        {ctx.myRole === "owner" && <button className="menu-row" onClick={() => { setConfirmName(""); setPick("delete"); }}><span className="tile t-red"><Icon name="trash" size={18} /></span><span className="grow"><strong className="danger-text">Delete group</strong><small className="muted">For everyone. Can't be undone.</small></span></button>}
      </div>

      <Sheet open={pick === "delete"} title="Delete group for everyone?" onClose={() => setPick(null)}>
        <div className="stack">
          <p className="muted">All messages, photos and files in <b>{g.name}</b> will be gone for every member, and the invite link will stop working. This can't be undone.</p>
          <label className="field"><span>Type the group name to confirm</span><input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={g.name} autoFocus /></label>
          <button className="btn danger block" disabled={confirmName.trim() !== g.name || deleting}
            onClick={async () => { setDeleting(true); try { await rpc("delete_group", { _group: g.id, _confirm_name: confirmName }); nav("/chats", { replace: true }); } catch (e) { toast(errText(e), "err"); setDeleting(false); } }}>{deleting ? "Deleting…" : "Delete group"}</button>
        </div>
      </Sheet>

      <Sheet open={edit} title="Edit group" onClose={() => setEdit(false)}>
        <form className="stack" onSubmit={async (e) => { e.preventDefault(); await save({ _name: name, _description: desc }); setEdit(false); }}>
          <label className="field"><span>Group name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
          <label className="field"><span>About</span><textarea rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder="What's this group for? Rules, links, anything members should know." /></label>
          {g.avatar_path && <button type="button" className="link" onClick={() => save({ _clear_avatar: true }, "Photo removed")}>Remove group photo</button>}
          <button className="btn primary block">Save</button>
        </form>
      </Sheet>
      <Sheet open={pick === "posting"} title="Who can send messages?" onClose={() => setPick(null)}>
        <div className="menu">
          {[["everyone", "Everyone", "All members can chat"], ["admins", "Only admins", "Good for announcement-only groups"]].map(([v, l, d]) => (
            <button key={v} className="menu-row" onClick={() => { save({ _posting: v }); setPick(null); }}><span className="grow"><strong>{l}</strong><small className="muted">{d}</small></span>{g.posting === v && <Icon name="check" size={18} />}</button>
          ))}
        </div>
      </Sheet>
      <Sheet open={pick === "cat"} title="Category" onClose={() => setPick(null)}>
        <CategorySelect value={g.category || ""} onChange={(v) => { save({ _category: v }); setPick(null); }} />
      </Sheet>
      <Sheet open={pick === "slow"} title="Slow mode" onClose={() => setPick(null)}>
        <div className="menu">
          {[0, 10, 30, 60, 300].map((v) => (
            <button key={v} className="menu-row" onClick={() => { save({ _slow_mode_s: v }); setPick(null); }}><span className="grow"><strong>{slowLabel(v)}</strong></span>{g.slow_mode_s === v && <Icon name="check" size={18} />}</button>
          ))}
        </div>
      </Sheet>
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </div>
  );
}
