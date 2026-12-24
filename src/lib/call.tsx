// Group voice calls, app-wide. The call keeps going while you move around Porthio
// (chat list, events, your profile…); a bar at the top takes you back to it.
//
// Audio goes through Cloudflare Realtime SFU: each person has ONE connection that sends their
// microphone and receives everyone else, so a call holds up to MAX people.
// Who is in the call is shared on a PRIVATE Supabase Realtime presence channel (`voice:<group>`),
// which only group members can join; each person publishes their SFU session id there.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { errText, rpc, supabase } from "./supabase";
import { useAuth } from "./auth";
import { iceServers, loadTurn } from "./voice";
import { setLiveBusy, useLiveEpoch } from "./live";
import { pushCall } from "./push";
import { joinBlip, startRingback } from "./ring";
import { setInCallGroup } from "../components/CallCenter";
import { Avatar, Icon, toast } from "../components/ui";

export const CALL_MAX = 50;
export type CallPeer = { id: string; name: string; avatar: string | null; muted: boolean; inCall: boolean; sid?: string };
type Entry = { ch: RealtimeChannel; refs: number };

type CallApi = {
  gid: string | null; gname: string; joined: boolean; connecting: boolean; muted: boolean; speaker: boolean; ringing: boolean;
  open: boolean; setOpen: (v: boolean) => void;
  join: (gid: string, gname: string) => Promise<void>; leave: () => Promise<void>;
  toggleMute: () => void; toggleSpeaker: () => Promise<boolean>;
  people: Record<string, CallPeer[]>; ready: Record<string, boolean>;
  acquire: (gid: string) => void; release: (gid: string) => void;
};
const Ctx = createContext<CallApi | null>(null);
export const useCall = () => useContext(Ctx)!;
/** Who is on a call in this group right now (also when you're not in it). */
export function useCallPeople(gid: string | null | undefined) {
  const c = useCall();
  useEffect(() => { if (!gid) return; c.acquire(gid); return () => c.release(gid); }, [gid]); // eslint-disable-line react-hooks/exhaustive-deps
  return { people: (gid && c.people[gid]) || [], ready: !!(gid && c.ready[gid]) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sfu(path: string, method: "POST" | "PUT", body?: unknown) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/sfu${path}`, {
    method, headers: { authorization: `Bearer ${data.session?.access_token || ""}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errorCode) throw new Error(j.errorDescription || j.error || "The call server didn't answer. Try again.");
  return j;
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const me = session?.user.id || "";
  const [people, setPeople] = useState<Record<string, CallPeer[]>>({});
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const peopleRef = useRef<Record<string, CallPeer[]>>({});
  const chans = useRef(new Map<string, Entry>());
  const [gid, setGid] = useState<string | null>(null);
  const gidRef = useRef<string | null>(null);
  const [gname, setGname] = useState("");
  const [joined, setJoined] = useState(false);
  const joinedRef = useRef(false);
  const [connecting, setConnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [ringing, setRinging] = useState(false);
  const [open, setOpen] = useState(false);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const sid = useRef("");
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pulled = useRef(new Map<string, { sid: string; mid: string }>());
  const midPeer = useRef(new Map<string, string>());
  const audios = useRef(new Map<string, HTMLAudioElement>());
  const sink = useRef("");
  const callId = useRef<string | null>(null);
  const stopBack = useRef<(() => void) | null>(null);
  const syncRef = useRef<(list: CallPeer[]) => void>(() => {});

  // one mutation at a time on our SFU session
  const run = <T,>(fn: () => Promise<T>) => { const p = queue.current.then(fn, fn); queue.current = p.catch(() => {}); return p; };

  const openChan = (g: string, refs: number) => {
    const ch = supabase.channel(`voice:${g}`, { config: { private: true, presence: { key: me }, broadcast: { self: false } } });
    chans.current.set(g, { ch, refs });
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState() as Record<string, any[]>;
      const list: CallPeer[] = Object.entries(st).map(([id, metas]) => ({ id, ...metas[metas.length - 1] })).filter((p) => p.inCall);
      peopleRef.current = { ...peopleRef.current, [g]: list };
      setPeople(peopleRef.current);
      setReady((r) => (r[g] ? r : { ...r, [g]: true }));
      if (gidRef.current === g && joinedRef.current) syncRef.current(list);
    });
    ch.subscribe();
  };
  const acquire = useCallback((g: string) => {
    if (!me) return;
    const e = chans.current.get(g);
    if (e) { e.refs++; return; }
    openChan(g, 1);
  }, [me]); // eslint-disable-line react-hooks/exhaustive-deps
  // the live connection came back after a pause: open the watched groups' channels again
  const liveEpoch = useLiveEpoch();
  useEffect(() => {
    if (!liveEpoch) return;
    [...chans.current.entries()].forEach(([g, e]) => { supabase.removeChannel(e.ch); openChan(g, e.refs); });
  }, [liveEpoch]); // eslint-disable-line react-hooks/exhaustive-deps
  // never pause the connection during a call
  useEffect(() => { setLiveBusy(() => joinedRef.current || !!stopBack.current); }, []);
  const release = useCallback((g: string) => {
    const e = chans.current.get(g);
    if (!e || --e.refs > 0) return;
    supabase.removeChannel(e.ch); chans.current.delete(g);
    const { [g]: _drop, ...rest } = peopleRef.current; peopleRef.current = rest; setPeople(rest);
    setReady((r) => { const { [g]: _x, ...n } = r; return n; });
  }, []);

  function dropAudio(peer: string) {
    const a = audios.current.get(peer);
    if (a) { a.srcObject = null; a.remove(); audios.current.delete(peer); }
  }
  async function answerSfu(desc: RTCSessionDescriptionInit) {
    const p = pc.current!;
    await p.setRemoteDescription(desc);
    await p.setLocalDescription(await p.createAnswer());
    await sfu(`/sessions/${sid.current}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: p.localDescription!.sdp } });
  }
  async function closePeer(peer: string) {
    const t = pulled.current.get(peer);
    pulled.current.delete(peer); dropAudio(peer);
    if (!t || !pc.current) return;
    midPeer.current.delete(t.mid);
    try {
      pc.current.getTransceivers().find((x) => x.mid === t.mid)?.stop();
      await pc.current.setLocalDescription(await pc.current.createOffer());
      const j = await sfu(`/sessions/${sid.current}/tracks/close`, "PUT", { tracks: [{ mid: t.mid }], sessionDescription: { type: "offer", sdp: pc.current.localDescription!.sdp }, force: false });
      if (j.sessionDescription) await pc.current.setRemoteDescription(j.sessionDescription);
    } catch { /* the SFU drops it when the call ends anyway */ }
  }
  async function pull(p: CallPeer) {
    if (!pc.current || !p.sid || !sid.current) return;
    const prev = pulled.current.get(p.id);
    if (prev?.sid === p.sid) return;
    if (prev) await closePeer(p.id);
    const j = await sfu(`/sessions/${sid.current}/tracks/new`, "POST", { tracks: [{ location: "remote", sessionId: p.sid, trackName: "mic" }] });
    const t = j.tracks?.[0];
    if (!t || t.errorCode || !t.mid) throw new Error(t?.errorDescription || "Couldn't connect to one person");
    midPeer.current.set(t.mid, p.id); pulled.current.set(p.id, { sid: p.sid, mid: t.mid });
    if (j.requiresImmediateRenegotiation) await answerSfu(j.sessionDescription);
  }
  syncRef.current = (list: CallPeer[]) => {
    for (const p of list) if (p.id !== me && p.sid) run(() => pull(p)).catch(() => {});
    for (const id of [...pulled.current.keys()]) if (!list.some((p) => p.id === id && p.sid)) run(() => closePeer(id)).catch(() => {});
  };

  function teardown() {
    pc.current?.close(); pc.current = null; sid.current = "";
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
    [...audios.current.keys()].forEach(dropAudio);
    pulled.current.clear(); midPeer.current.clear();
    queue.current = Promise.resolve();
  }
  function stopRingback() { stopBack.current?.(); stopBack.current = null; setRinging(false); }

  async function waitReady(g: string) {
    for (let i = 0; i < 30 && !peopleRef.current[g]; i++) await sleep(100);
    return peopleRef.current[g] || [];
  }

  async function join(g: string, name: string) {
    if (joinedRef.current && gidRef.current === g) { setOpen(true); return; }
    if (joinedRef.current) await leave();
    acquire(g);
    gidRef.current = g; setGid(g); setGname(name); setOpen(true); setConnecting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Error("This browser can't do voice calls. Try Chrome.");
      await Promise.race([loadTurn(), sleep(2500)]);
      const already = await waitReady(g);
      if (already.filter((p) => p.id !== me).length >= CALL_MAX) throw new Error(`This call is full (${CALL_MAX} people).`);
      try {
        local.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch { throw new Error("Allow the microphone to join the call."); }
      const p = new RTCPeerConnection({ iceServers: iceServers(), bundlePolicy: "max-bundle" });
      pc.current = p;
      p.ontrack = (e) => {
        const peer = e.transceiver.mid ? midPeer.current.get(e.transceiver.mid) : undefined;
        if (!peer) return;
        let a = audios.current.get(peer);
        if (!a) { a = document.createElement("audio"); a.autoplay = true; a.setAttribute("playsinline", ""); a.style.display = "none"; document.body.appendChild(a); audios.current.set(peer, a); }
        a.srcObject = new MediaStream([e.track]);
        if (sink.current && (a as any).setSinkId) (a as any).setSinkId(sink.current).catch(() => {});
        a.play().catch(() => {});
      };
      p.onconnectionstatechange = () => { if (p.connectionState === "failed" && joinedRef.current) toast("Your connection dropped. Leave and join the call again.", "err"); };
      const tr = p.addTransceiver(local.current.getAudioTracks()[0], { direction: "sendonly" });
      const s = await sfu("/sessions/new", "POST");
      sid.current = s.sessionId;
      await p.setLocalDescription(await p.createOffer());
      const j = await sfu(`/sessions/${sid.current}/tracks/new`, "POST", {
        sessionDescription: { type: "offer", sdp: p.localDescription!.sdp },
        tracks: [{ location: "local", mid: tr.mid, trackName: "mic" }],
      });
      await p.setRemoteDescription(j.sessionDescription);
      joinedRef.current = true; setJoined(true); setMuted(false); setInCallGroup(g);
      await chans.current.get(g)?.ch.track({ name: profile?.display_name || "Member", avatar: profile?.avatar_path || null, muted: false, inCall: true, sid: sid.current });
      syncRef.current(peopleRef.current[g] || []);
      // one call per group: ring only if nobody else has a call going
      const r = await rpc<{ id: string; fresh: boolean }>("join_call", { _group: g }).catch(() => null);
      callId.current = r?.id || null;
      if (r?.fresh) {
        pushCall(g, r.id);
        stopBack.current = startRingback(); setRinging(true);
        setTimeout(() => { if (stopBack.current) { stopRingback(); if (joinedRef.current) toast("No one has answered yet. You can stay in the call or leave."); } }, 45000);
      }
    } catch (e) {
      teardown(); joinedRef.current = false; setJoined(false); setOpen(false);
      release(g); gidRef.current = null; setGid(null); setInCallGroup(null);
      throw e;
    } finally { setConnecting(false); }
  }

  async function leave() {
    const g = gidRef.current;
    if (!g) return;
    const alone = (peopleRef.current[g] || []).filter((p) => p.id !== me).length === 0;
    stopRingback();
    joinedRef.current = false; setJoined(false); setOpen(false);
    try { await chans.current.get(g)?.ch.untrack(); } catch { /* channel gone */ }
    teardown();
    if (callId.current && alone) rpc("end_call", { _id: callId.current }).catch(() => {});
    callId.current = null;
    release(g); gidRef.current = null; setGid(null); setInCallGroup(null);
  }

  function toggleMute() {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
    const g = gidRef.current;
    if (g) chans.current.get(g)?.ch.track({ name: profile?.display_name || "Member", avatar: profile?.avatar_path || null, muted: next, inCall: true, sid: sid.current });
  }
  async function toggleSpeaker(): Promise<boolean> {
    const next = !speaker;
    const proto = HTMLMediaElement.prototype as any;
    if (!proto.setSinkId || !navigator.mediaDevices?.enumerateDevices) { setSpeaker(next); return false; }
    try {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
      const pick = next ? outs.find((d) => /speaker/i.test(d.label)) || outs.find((d) => d.deviceId === "default")
        : outs.find((d) => /earpiece|receiver|handset|headset|earphone|headphone/i.test(d.label));
      if (!pick) { setSpeaker(next); return outs.length > 1; }
      sink.current = pick.deviceId;
      await Promise.all([...audios.current.values()].map((a) => (a as any).setSinkId(pick.deviceId).catch(() => {})));
      setSpeaker(next); return true;
    } catch { setSpeaker(next); return false; }
  }

  // someone picked up: stop the ringback, play a blip
  const count = gid ? (people[gid] || []).filter((p) => p.id !== me).length : 0;
  const prevCount = useRef(0);
  useEffect(() => {
    if (joined && count > prevCount.current) { if (stopBack.current) stopRingback(); joinBlip(); }
    prevCount.current = count;
  }, [count, joined]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the call marked live while we're in it
  useEffect(() => {
    if (!joined) return;
    const t = setInterval(() => { if (callId.current) rpc("call_heartbeat", { _id: callId.current }).catch(() => {}); }, 30000);
    return () => clearInterval(t);
  }, [joined]);

  // warn before closing the tab mid-call; show the call on the lock screen / notification shade
  useEffect(() => {
    if (!joined) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    try {
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: gname || "Group call", artist: "Porthio call", artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] });
        try { navigator.mediaSession.setActionHandler("hangup" as MediaSessionAction, () => { leave(); }); } catch { /* not supported */ }
      }
    } catch { /* ignore */ }
    return () => { window.removeEventListener("beforeunload", h); try { if ("mediaSession" in navigator) navigator.mediaSession.metadata = null; } catch { /* ignore */ } };
  }, [joined, gname]); // eslint-disable-line react-hooks/exhaustive-deps

  // signed out: hang up
  useEffect(() => { if (!me && joinedRef.current) leave(); }, [me]); // eslint-disable-line react-hooks/exhaustive-deps

  const api: CallApi = { gid, gname, joined, connecting, muted, speaker, ringing, open, setOpen, join, leave, toggleMute, toggleSpeaker, people, ready, acquire, release };
  return <Ctx.Provider value={api}>{children}<CallBar /><CallSheet /></Ctx.Provider>;
}

/** Green bar on every other page while you're in a call. */
function CallBar() {
  const c = useCall();
  const loc = useLocation();
  if (!c.joined || !c.gid || c.open || loc.pathname === `/g/${c.gid}`) return null;
  const n = (c.people[c.gid] || []).length;
  return (
    <div className="call-float" role="status">
      <Link to={`/g/${c.gid}`} className="cf-main" onClick={() => c.setOpen(true)}>
        <span className="live-dot" /><span className="grow ellipsis"><strong>{c.ringing ? "Ringing…" : "On a call"}</strong> · {c.gname} · {n} {n === 1 ? "person" : "people"}</span>
      </Link>
      <button className={"cf-btn" + (c.muted ? " off" : "")} onClick={c.toggleMute} aria-label={c.muted ? "Unmute" : "Mute"}><Icon name={c.muted ? "micoff" : "mic"} size={18} /></button>
      <button className="cf-btn leave" onClick={() => c.leave()} aria-label="Leave call"><Icon name="phone" size={18} /></button>
    </div>
  );
}

function CallSheet() {
  const c = useCall();
  const nav = useNavigate();
  const { session } = useAuth();
  if (!c.open || !c.gid) return null;
  const list = c.people[c.gid] || [];
  const me = session?.user.id;
  return (
    <div className="voice-sheet" role="dialog" aria-label="Voice call">
      <div className="vs-top">
        <button className="icon-btn" onClick={() => c.setOpen(false)} aria-label="Minimise"><Icon name="back" /></button>
        <span className="grow center"><strong>{c.ringing ? "Ringing…" : c.connecting ? "Connecting…" : "Voice call"}</strong><small className="muted block">{c.gname} · {list.length} {list.length === 1 ? "person" : "people"}</small></span>
        <button className="icon-btn" onClick={() => { c.setOpen(false); nav(`/g/${c.gid}`); }} aria-label="Open chat"><Icon name="chat" /></button>
      </div>
      <div className="vs-grid">
        {c.connecting && !list.length && <p className="muted">Connecting…</p>}
        {list.map((p) => (
          <div key={p.id} className={"vs-person" + (p.muted ? " muted" : "")}>
            <Avatar name={p.name} seed={p.id} path={p.avatar} size={76} />
            <strong className="ellipsis">{p.id === me ? "You" : p.name}</strong>
            {p.muted && <span className="vs-mute"><Icon name="micoff" size={14} /></span>}
          </div>
        ))}
      </div>
      <p className="muted small center vs-note">Only group members can join. Up to {CALL_MAX} people. You can keep using Porthio while you talk: tap the back arrow.</p>
      <div className="vs-controls">
        {c.joined ? <>
          <button className={"vs-btn" + (c.muted ? " off" : "")} onClick={c.toggleMute}><Icon name={c.muted ? "micoff" : "mic"} size={26} /><small>{c.muted ? "Unmute" : "Mute"}</small></button>
          <button className={"vs-btn" + (c.speaker ? " on" : "")} onClick={async () => {
            const ok = await c.toggleSpeaker();
            if (!ok) toast(/iPhone|iPad/.test(navigator.userAgent) ? "On iPhone the browser picks the speaker. Use the volume buttons, or Control Center to switch." : "This browser doesn't let websites switch the speaker. Use your volume buttons.");
          }}><Icon name="speaker" size={26} /><small>Speaker</small></button>
          <button className="vs-btn leave" onClick={() => c.leave()}><Icon name="phone" size={26} /><small>{c.ringing ? "Cancel" : "Leave"}</small></button>
        </> : <button className="vs-btn join" disabled={c.connecting} onClick={() => c.join(c.gid!, c.gname).catch((e) => toast(errText(e), "err"))}><Icon name="mic" size={26} /><small>{c.connecting ? "Connecting…" : "Join"}</small></button>}
      </div>
    </div>
  );
}
