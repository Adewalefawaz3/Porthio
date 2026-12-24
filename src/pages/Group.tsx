import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveEpoch } from "../lib/live";
import { useCall, useCallPeople } from "../lib/call";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Shell } from "../components/Shell";
import { Avatar, Icon, Spinner, toast } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import Chat from "../components/group/Chat";
import Info, { type InfoTab } from "../components/group/Info";
import type { Ctx, Group as G, Member, Peer } from "../components/group/types";


export default function Group() {
  const { id = "" } = useParams();
  const { session, profile } = useAuth();
  const me = session!.user.id;
  const [params, setParams] = useSearchParams();
  const [group, setGroup] = useState<G | null | undefined>(undefined);
  const [members, setMembers] = useState<Map<string, Member>>(new Map());
  const [requests, setRequests] = useState(0);
  const [error, setError] = useState("");
  const info = params.get("info") as InfoTab | null;

  const loadGroup = useCallback(async () => {
    const { data, error } = await supabase.from("groups").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
    if (error) setError(errText(error));
    setGroup((data as G) || null);
  }, [id]);
  const loadMembers = useCallback(async () => {
    try {
      const rows = await rpc<Member[]>("group_members_list", { _group: id });
      setMembers(new Map(rows.map((r) => [r.user_id, r])));
    } catch { /* not a member */ }
  }, [id]);

  useEffect(() => { setGroup(undefined); loadGroup(); loadMembers(); }, [loadGroup, loadMembers]);
  const myRole = members.get(me)?.role || "member";
  // WhatsApp-style subtitle: "Tolu, Kemi, Ibrahim and you"
  const memberLine = useMemo(() => {
    const others = [...members.values()].filter((m) => m.user_id !== me).map((m) => (m.display_name || "Member").split(" ")[0]);
    if (!members.size) return "Tap for group info";
    if (!others.length) return "Only you so far · tap to invite people";
    const shown = others.slice(0, 3).join(", ");
    return others.length > 3 ? `${shown} and ${others.length - 3 + 1} others` : `${shown} and you`;
  }, [members, me]);
  const isAdmin = myRole === "owner" || myRole === "admin";

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    const { count } = await supabase.from("join_requests").select("user_id", { count: "exact", head: true }).eq("group_id", id);
    setRequests(count || 0);
  }, [id, isAdmin]);
  const liveEpoch = useLiveEpoch();
  useEffect(() => {
    loadRequests();
    if (!isAdmin) return;
    const ch = supabase.channel(`g:${id}:req`).on("postgres_changes", { event: "*", schema: "public", table: "join_requests", filter: `group_id=eq.${id}` }, () => loadRequests()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, isAdmin, loadRequests, liveEpoch]);

  const [peer, setPeer] = useState<Peer | null>(null);
  useEffect(() => { if (group?.is_direct) rpc<Peer | null>("dm_peer", { _group: group.id }).then(setPeer).catch(() => {}); else setPeer(null); }, [group?.id, group?.is_direct]);
  const ctx: Ctx | null = useMemo(() => group ? { group, me, myRole, isAdmin, members, reloadMembers: loadMembers, peer } : null, [group, me, myRole, isAdmin, members, loadMembers, peer]);
  const setInfo = (t: InfoTab | null) => { const p = new URLSearchParams(params); if (t) p.set("info", t); else p.delete("info"); setParams(p, { replace: true }); };
  const refresh = () => { loadGroup(); loadMembers(); loadRequests(); };

  const [commName, setCommName] = useState("");
  useEffect(() => {
    if (!group?.community_id) return;
    supabase.from("communities").select("name").eq("id", group.community_id).maybeSingle().then(({ data }) => setCommName(data?.name || ""));
  }, [group?.community_id]);
  const call = useCall();
  const live = useCallPeople(id);
  const inThis = call.joined && call.gid === id;
  async function startVoice() {
    if (!group) return;
    if (call.joined && call.gid !== id && !confirm(`You're on a call in ${call.gname}. Leave it and join this one?`)) return;
    try { await call.join(id, group.is_direct ? peer?.display_name || "Private chat" : group.name); } catch (e) { toast(errText(e), "err"); }
  }
  // answered from the incoming-call screen or a call notification: /g/<id>?call=1
  useEffect(() => {
    if (params.get("call") !== "1" || !live.ready || !group) return;
    const next = new URLSearchParams(params); next.delete("call"); setParams(next, { replace: true });
    startVoice();
  }, [live.ready, group, params]); // eslint-disable-line react-hooks/exhaustive-deps

  if (group === undefined) return <Shell hideNav><Spinner /></Shell>;
  if (!group || !ctx) return (
    <Shell>
      <div className="page narrow center">
        <h2>You can't see this group</h2>
        <p className="muted">{error || "You may not be a member yet, or the group was deleted. Ask for an invite link."}</p>
        <Link to="/chats" className="btn">Back to chats</Link>
      </div>
    </Shell>
  );
  const inCall = live.people.length;

  return (
    <Shell hideNav>
      <div className="group-page">
        <header className="group-head">
          <Link to={group.community_id ? `/c/${group.community_id}` : "/chats"} className="icon-btn" aria-label="Back"><Icon name="back" /></Link>
          {group.is_direct ? (
            <button className="group-title" onClick={() => setInfo("media")}>
              <Avatar name={peer?.display_name || "Private chat"} seed={peer?.id || group.id} path={peer?.avatar_path || null} size={40} />
              <span className="grow"><strong className="ellipsis">{peer?.display_name || "Private chat"}</strong>
                <small className="muted ellipsis">{inCall ? `🔊 On a call · tap the phone to join` : peer?.username ? `@${peer.username} · private chat` : "Private chat"}</small></span>
            </button>
          ) : (
          <button className="group-title" onClick={() => setInfo("members")}>
            <Avatar name={group.name} seed={group.id} path={group.avatar_path} size={40} />
            <span className="grow"><strong className="ellipsis">{group.community_id ? "# " : ""}{group.name}</strong>
              <small className="muted ellipsis">{inCall ? `🔊 ${inCall} on a call · tap the phone to join` : group.community_id ? `${commName || "Community"} · ${members.size} in this room` : memberLine}</small></span>
          </button>)}
          <button className={"icon-btn voice-btn" + (inCall ? " live" : "")} onClick={startVoice} aria-label="Voice call" title="Voice call"><Icon name="phone" /></button>
          <button className="icon-btn badge-wrap" onClick={() => setInfo(group.is_direct ? "media" : "members")} aria-label={group.is_direct ? "Chat info" : "Group info"}>
            <Icon name="info" />{isAdmin && requests > 0 && <span className="badge">{requests}</span>}
          </button>
        </header>
        {inCall > 0 && !inThis && (
          <button className="voice-bar" onClick={startVoice}>
            <span className="vb-avs">{live.people.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} seed={p.id} path={p.avatar} size={24} />)}</span>
            <span className="grow">Voice chat is live · {inCall} {inCall === 1 ? "person" : "people"}</span>
            <span className="btn sm primary">Join</span>
          </button>
        )}
        {inThis && !call.open && (
          <button className="voice-bar on" onClick={() => call.setOpen(true)}>
            <span className="live-dot" /><span className="grow">You're on the call{call.muted ? " (muted)" : ""}</span><span className="muted small">Tap to open</span>
          </button>
        )}
        <div className="group-body"><Chat ctx={ctx} /></div>
      </div>
      <Info ctx={ctx} open={!!info} tab={info || "members"} setTab={(t) => setInfo(t)} onClose={() => setInfo(null)} onChanged={refresh} requests={requests} onVoice={startVoice} />
    </Shell>
  );
}
