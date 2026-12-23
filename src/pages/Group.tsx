import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pushCall } from "../lib/push";
import { setInCallGroup } from "../components/CallCenter";
import { joinBlip, startRingback } from "../lib/ring";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Shell } from "../components/Shell";
import { Avatar, Icon, Spinner, toast } from "../components/ui";
import { useVoiceRoom } from "../lib/voice";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import Chat from "../components/group/Chat";
import Info, { type InfoTab } from "../components/group/Info";
import type { Ctx, Group as G, Member } from "../components/group/types";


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
  useEffect(() => {
    loadRequests();
    if (!isAdmin) return;
    const ch = supabase.channel(`g:${id}:req`).on("postgres_changes", { event: "*", schema: "public", table: "join_requests", filter: `group_id=eq.${id}` }, () => loadRequests()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, isAdmin, loadRequests]);

  const ctx: Ctx | null = useMemo(() => group ? { group, me, myRole, isAdmin, members, reloadMembers: loadMembers } : null, [group, me, myRole, isAdmin, members, loadMembers]);
  const setInfo = (t: InfoTab | null) => { const p = new URLSearchParams(params); if (t) p.set("info", t); else p.delete("info"); setParams(p, { replace: true }); };
  const refresh = () => { loadGroup(); loadMembers(); loadRequests(); };

  const [commName, setCommName] = useState("");
  useEffect(() => {
    if (!group?.community_id) return;
    supabase.from("communities").select("name").eq("id", group.community_id).maybeSingle().then(({ data }) => setCommName(data?.name || ""));
  }, [group?.community_id]);
  const voice = useVoiceRoom(id, me, profile?.display_name || "Member", profile?.avatar_path || null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const callId = useRef<string | null>(null);
  const stopBack = useRef<(() => void) | null>(null);
  const [ringing, setRinging] = useState(false);
  function stopRingback() { stopBack.current?.(); stopBack.current = null; setRinging(false); }
  async function startVoice() {
    setVoiceOpen(true);
    if (voice.joined) return;
    const starting = voice.people.length === 0;
    try { await voice.join(); } catch (e) { toast(errText(e), "err"); setVoiceOpen(false); return; }
    if (starting) {
      // ring everyone else in the group
      try { callId.current = await rpc<string>("start_call", { _group: id }); } catch { callId.current = null; }
      pushCall(id!, callId.current); // ring phones where Porthio is closed
      stopBack.current = startRingback(); setRinging(true);
      setTimeout(() => { if (stopBack.current) { stopRingback(); toast("No one has answered yet. You can stay in the call or leave."); } }, 45000);
    }
  }
  async function leaveVoice() {
    const alone = voice.people.filter((p) => p.id !== me).length === 0;
    stopRingback();
    await voice.leave();
    if (callId.current && alone) rpc("end_call", { _id: callId.current }).catch(() => {});
    callId.current = null;
  }
  // someone picked up
  const others = voice.people.filter((p) => p.id !== me).length;
  const prevOthers = useRef(0);
  useEffect(() => {
    if (voice.joined && others > prevOthers.current) { if (stopBack.current) stopRingback(); joinBlip(); }
    prevOthers.current = others;
  }, [others, voice.joined]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setInCallGroup(voice.joined ? id : null); }, [voice.joined, id]);
  useEffect(() => () => { stopBack.current?.(); setInCallGroup(null); }, []);
  // answered from the incoming-call screen: /g/<id>?call=1
  useEffect(() => {
    if (params.get("call") !== "1" || !voice.ready || !group) return;
    const next = new URLSearchParams(params); next.delete("call"); setParams(next, { replace: true });
    startVoice();
  }, [voice.ready, group, params]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const inCall = voice.people.length;

  return (
    <Shell hideNav>
      <div className="group-page">
        <header className="group-head">
          <Link to={group.community_id ? `/c/${group.community_id}` : "/chats"} className="icon-btn" aria-label="Back"><Icon name="back" /></Link>
          <button className="group-title" onClick={() => setInfo("members")}>
            <Avatar name={group.name} seed={group.id} path={group.avatar_path} size={40} />
            <span className="grow"><strong className="ellipsis">{group.community_id ? "# " : ""}{group.name}</strong>
              <small className="muted ellipsis">{inCall ? `🔊 ${inCall} on a call · tap the phone to join` : group.community_id ? `${commName || "Community"} · ${members.size} in this room` : memberLine}</small></span>
          </button>
          <button className={"icon-btn voice-btn" + (inCall ? " live" : "")} onClick={startVoice} aria-label="Voice call" title="Voice call"><Icon name="phone" /></button>
          <button className="icon-btn badge-wrap" onClick={() => setInfo(isAdmin && requests ? "members" : "members")} aria-label="Group info">
            <Icon name="info" />{isAdmin && requests > 0 && <span className="badge">{requests}</span>}
          </button>
        </header>
        {inCall > 0 && !voice.joined && (
          <button className="voice-bar" onClick={startVoice}>
            <span className="vb-avs">{voice.people.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} seed={p.id} path={p.avatar} size={24} />)}</span>
            <span className="grow">Voice chat is live · {inCall} {inCall === 1 ? "person" : "people"}</span>
            <span className="btn sm primary">Join</span>
          </button>
        )}
        {voice.joined && !voiceOpen && (
          <button className="voice-bar on" onClick={() => setVoiceOpen(true)}>
            <span className="live-dot" /><span className="grow">You're in voice chat{voice.muted ? " (muted)" : ""}</span><span className="muted small">Tap to open</span>
          </button>
        )}
        <div className="group-body"><Chat ctx={ctx} /></div>
      </div>
      <Info ctx={ctx} open={!!info} tab={info || "members"} setTab={(t) => setInfo(t)} onClose={() => setInfo(null)} onChanged={refresh} requests={requests} onVoice={startVoice} />
      <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} voice={voice} group={group} me={me} ringing={ringing} onLeave={leaveVoice} />
    </Shell>
  );
}

function VoiceSheet({ open, onClose, voice, group, me, ringing, onLeave }: { open: boolean; onClose: () => void; voice: ReturnType<typeof useVoiceRoom>; group: G; me: string; ringing: boolean; onLeave: () => Promise<void> }) {
  if (!open) return null;
  return (
    <div className="voice-sheet" role="dialog" aria-label="Voice chat">
      <div className="vs-top">
        <button className="icon-btn" onClick={onClose} aria-label="Minimise"><Icon name="back" /></button>
        <span className="grow center"><strong>{ringing ? "Ringing…" : "Voice chat"}</strong><small className="muted block">{group.name}</small></span>
        <span style={{ width: 40 }} />
      </div>
      <div className="vs-grid">
        {voice.connecting && !voice.people.length && <p className="muted">Connecting…</p>}
        {voice.people.map((p) => (
          <div key={p.id} className={"vs-person" + (p.muted ? " muted" : "")}>
            <Avatar name={p.name} seed={p.id} path={p.avatar} size={76} />
            <strong className="ellipsis">{p.id === me ? "You" : p.name}</strong>
            {p.muted && <span className="vs-mute"><Icon name="micoff" size={14} /></span>}
          </div>
        ))}
      </div>
      <p className="muted small center vs-note">Voice chat is for group members only. Works best for up to 8 people on a good network.</p>
      <div className="vs-controls">
        {voice.joined ? <>
          <button className={"vs-btn" + (voice.muted ? " off" : "")} onClick={voice.toggleMute}><Icon name={voice.muted ? "micoff" : "mic"} size={26} /><small>{voice.muted ? "Unmute" : "Mute"}</small></button>
          <button className={"vs-btn" + (voice.speaker ? " on" : "")} onClick={async () => {
            const ok = await voice.toggleSpeaker();
            if (!ok) toast(/iPhone|iPad/.test(navigator.userAgent) ? "On iPhone the browser picks the speaker. Use the volume buttons, or tap the AirPlay/audio icon in Control Center to switch." : "This browser doesn't let websites switch the speaker. Use your volume buttons.");
          }}><Icon name="speaker" size={26} /><small>Speaker</small></button>
          <button className="vs-btn leave" onClick={async () => { await onLeave(); onClose(); }}><Icon name="phone" size={26} /><small>{ringing ? "Cancel" : "Leave"}</small></button>
        </> : <button className="vs-btn join" onClick={() => voice.join().catch((e) => toast(errText(e), "err"))}><Icon name="mic" size={26} /><small>Join</small></button>}
      </div>
    </div>
  );
}
