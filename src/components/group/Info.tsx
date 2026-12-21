import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Avatar, Empty, Icon, ReportSheet, Sheet, Spinner, Tabs, toast } from "../ui";
import { errText, rpc } from "../../lib/supabase";
import { ago, shareOrCopy } from "../../lib/util";
import type { Ctx, Member } from "./types";

export type InfoTab = "overview" | "members" | "requests" | "settings";

export default function Info({ ctx, open, tab, setTab, onClose, onChanged, requests }: {
  ctx: Ctx; open: boolean; tab: InfoTab; setTab: (t: InfoTab) => void; onClose: () => void; onChanged: () => void; requests: number;
}) {
  const items: { id: InfoTab; label: string; badge?: number }[] = [{ id: "overview", label: "Overview" }, { id: "members", label: `Members (${ctx.members.size})` }];
  if (ctx.isAdmin) items.push({ id: "requests", label: "Requests", badge: requests }, { id: "settings", label: "Settings" });
  return (
    <Sheet open={open} title="Group info" onClose={onClose} wide>
      <Tabs value={tab} onChange={setTab} items={items} />
      {tab === "overview" && <Overview ctx={ctx} onChanged={onChanged} />}
      {tab === "members" && <Members ctx={ctx} />}
      {tab === "requests" && ctx.isAdmin && <Requests ctx={ctx} onChanged={onChanged} />}
      {tab === "settings" && ctx.isAdmin && <Settings ctx={ctx} onChanged={onChanged} />}
    </Sheet>
  );
}

function Overview({ ctx, onChanged }: { ctx: Ctx; onChanged: () => void }) {
  const { group } = ctx;
  const nav = useNavigate();
  const [report, setReport] = useState<{ type: "group"; id: string } | null>(null);
  const link = `${window.location.origin}/j/${group.invite_code}`;
  async function reset() {
    if (!confirm("Make a new link? The old link and code stop working. Members stay in.")) return;
    try { await rpc("rotate_invite", { _group: group.id }); onChanged(); toast("New link ready", "ok"); } catch (e) { toast(errText(e), "err"); }
  }
  async function leave() {
    const owner = ctx.myRole === "owner";
    if (!confirm(owner && ctx.members.size === 1 ? "You are the only member. Leaving deletes the group. Continue?" : "Leave this group?")) return;
    try { await rpc("leave_group", { _group: group.id }); nav("/chats", { replace: true }); } catch (e) { toast(errText(e), "err"); }
  }
  return (
    <div className="stack">
      <div className="center">
        <Avatar name={group.name} seed={group.id} size={72} />
        <h2>{group.name}</h2>
        <p className="muted">{ctx.members.size} {ctx.members.size === 1 ? "member" : "members"} · {group.join_mode === "auto" ? "Anyone with the link can join" : "Admins approve new members"}{group.joining_paused ? " · Joining paused" : ""}</p>
        {group.description && <p>{group.description}</p>}
      </div>
      <div className="card">
        <span className="label">Invite link</span>
        <div className="code-box">{link}</div>
        <small className="muted">Code: <strong>{group.invite_code}</strong></small>
        <div className="row gap wrap">
          <button className="btn sm" onClick={async () => { await navigator.clipboard?.writeText(link); toast("Link copied"); }}><Icon name="copy" size={16} /> Copy</button>
          <button className="btn sm" onClick={() => shareOrCopy(`Join ${group.name} on Porthio`, link)}><Icon name="share" size={16} /> Share</button>
          {ctx.isAdmin && <button className="btn sm" onClick={reset}><Icon name="link" size={16} /> New link</button>}
        </div>
      </div>
      <button className="btn block" onClick={() => setReport({ type: "group", id: group.id })}><Icon name="flag" size={16} /> Report group</button>
      <button className="btn block danger" onClick={leave}>Leave group</button>
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </div>
  );
}

function Members({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [bans, setBans] = useState<any[]>([]);
  const list = [...ctx.members.values()].filter((m) => m.display_name.toLowerCase().includes(q.toLowerCase()));
  const isOwner = ctx.myRole === "owner";
  const loadBans = useCallback(() => { if (ctx.isAdmin) rpc<any[]>("group_bans_list", { _group: ctx.group.id }).then(setBans).catch(() => {}); }, [ctx.isAdmin, ctx.group.id]);
  useEffect(() => { loadBans(); }, [loadBans]);
  async function act(m: Member, a: "admin" | "member" | "owner" | "remove" | "ban") {
    const msg = { admin: `Make ${m.display_name} an admin?`, member: `Remove ${m.display_name} as admin?`, owner: `Make ${m.display_name} the owner? You will become an admin.`, remove: `Remove ${m.display_name} from the group?`, ban: `Ban ${m.display_name}? They can't rejoin with the link.` }[a];
    if (!confirm(msg)) return;
    try {
      if (a === "admin" || a === "member") await rpc("set_member_role", { _group: ctx.group.id, _user: m.user_id, _role: a });
      if (a === "owner") await rpc("transfer_ownership", { _group: ctx.group.id, _user: m.user_id });
      if (a === "remove" || a === "ban") await rpc("remove_member", { _group: ctx.group.id, _user: m.user_id, _ban: a === "ban" });
      setOpen(null); ctx.reloadMembers(); loadBans();
    } catch (e) { toast(errText(e), "err"); }
  }
  const canManage = (m: Member) => ctx.isAdmin && m.user_id !== ctx.me && m.role !== "owner" && (isOwner || m.role === "member");
  return (
    <div className="stack">
      <input className="search" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="list">
        {list.map((m) => (
          <li key={m.user_id}>
            <div className="list-row static">
              <Avatar name={m.display_name} seed={m.user_id} size={38} />
              <span className="grow"><strong>{m.display_name}{m.user_id === ctx.me && " (you)"}</strong><small className="muted">{m.school || "Joined " + ago(m.joined_at) + " ago"}</small></span>
              {m.role !== "member" && <span className="pill accent">{m.role === "owner" ? "Owner" : "Admin"}</span>}
              {canManage(m) && <button className="link" onClick={() => setOpen(open === m.user_id ? null : m.user_id)}>{open === m.user_id ? "Done" : "Manage"}</button>}
            </div>
            {open === m.user_id && (
              <div className="row gap wrap manage">
                {isOwner && (m.role === "member" ? <button className="btn sm" onClick={() => act(m, "admin")}>Make admin</button> : <button className="btn sm" onClick={() => act(m, "member")}>Remove admin</button>)}
                {isOwner && <button className="btn sm" onClick={() => act(m, "owner")}>Make owner</button>}
                <button className="btn sm" onClick={() => act(m, "remove")}>Remove</button>
                <button className="btn sm danger" onClick={() => act(m, "ban")}>Ban</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {ctx.isAdmin && bans.length > 0 && (
        <div className="card">
          <h3>Banned</h3>
          {bans.map((b) => (
            <div key={b.user_id} className="row between">
              <span>{b.display_name}</span>
              <button className="link" onClick={async () => { await rpc("unban_member", { _group: ctx.group.id, _user: b.user_id }).catch((e) => toast(errText(e), "err")); loadBans(); }}>Unban</button>
            </div>
          ))}
        </div>
      )}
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
  if (!rows.length) return <Empty title="No requests" text={ctx.group.join_mode === "auto" ? "Your group lets people in straight away. Switch to Ask me first in Settings to review each person." : "New requests from your invite link appear here."} />;
  return (
    <div className="stack">
      <button className="btn primary" onClick={all}>Approve all ({rows.length})</button>
      <ul className="list">
        {rows.map((r) => (
          <li key={r.user_id} className="list-row static">
            <Avatar name={r.display_name} seed={r.user_id} size={38} />
            <span className="grow"><strong>{r.display_name}</strong><small className="muted">{[r.school, "asked " + ago(r.created_at) + " ago"].filter(Boolean).join(" · ")}</small></span>
            <button className="btn sm" onClick={() => decide(r.user_id, false)}>Decline</button>
            <button className="btn sm primary" onClick={() => decide(r.user_id, true)}>Approve</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Settings({ ctx, onChanged }: { ctx: Ctx; onChanged: () => void }) {
  const g = ctx.group;
  const nav = useNavigate();
  const [name, setName] = useState(g.name);
  const [desc, setDesc] = useState(g.description || "");
  const [confirmName, setConfirmName] = useState("");
  async function save(patch: Record<string, unknown>) {
    try { await rpc("update_group", { _group: g.id, ...patch }); onChanged(); toast("Saved", "ok"); } catch (e) { toast(errText(e), "err"); }
  }
  async function del() {
    try { await rpc("delete_group", { _group: g.id, _confirm_name: confirmName }); nav("/chats", { replace: true }); } catch (e) { toast(errText(e), "err"); }
  }
  return (
    <div className="stack">
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); save({ _name: name, _description: desc }); }}>
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
        <label className="field"><span>Description</span><textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} /></label>
        <button className="btn primary">Save details</button>
      </form>
      <div className="card stack">
        <span className="label">When someone opens the invite link</span>
        <div className="seg">
          <button className={g.join_mode === "approval" ? "on" : ""} onClick={() => save({ _join_mode: "approval" })}>Ask me first</button>
          <button className={g.join_mode === "auto" ? "on" : ""} onClick={() => save({ _join_mode: "auto" })}>Let them in</button>
        </div>
        <label className="check"><input type="checkbox" checked={g.joining_paused} onChange={(e) => save({ _joining_paused: e.target.checked })} />
          <span><strong>Pause joining</strong><br /><small className="muted">Nobody new can join or ask to join until you turn this off.</small></span></label>
      </div>
      <div className="card stack">
        <span className="label">Who can send messages</span>
        <div className="seg">
          <button className={g.posting === "everyone" ? "on" : ""} onClick={() => save({ _posting: "everyone" })}>Everyone</button>
          <button className={g.posting === "admins" ? "on" : ""} onClick={() => save({ _posting: "admins" })}>Admins only</button>
        </div>
        <label className="field"><span>Slow mode</span>
          <select value={g.slow_mode_s} onChange={(e) => save({ _slow_mode_s: Number(e.target.value) })}>
            <option value={0}>Off</option><option value={10}>10 seconds</option><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={300}>5 minutes</option>
          </select>
        </label>
      </div>
      {ctx.myRole === "owner" && (
        <div className="card stack danger-zone">
          <strong>Delete group</strong>
          <small className="muted">This removes the group for everyone. Type the group name to confirm.</small>
          <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={g.name} />
          <button className="btn danger" disabled={confirmName.trim() !== g.name} onClick={del}>Delete group</button>
        </div>
      )}
    </div>
  );
}
