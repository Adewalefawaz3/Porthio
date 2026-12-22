// Group voice room: small "mesh" WebRTC call (best for up to ~8 people).
// Signalling runs over a PRIVATE Supabase Realtime channel that only group
// members can use (see the "voice rooms" policies in the database).
import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type VoicePeer = { id: string; name: string; avatar: string | null; muted: boolean; inCall: boolean };
const MAX = 8;

// Relay servers (TURN) let calls connect on mobile data and strict networks where direct
// phone-to-phone links fail. They come from our /api/turn endpoint (signed-in users only).
let turn: { servers: RTCIceServer[]; until: number } | null = null;
let turnLoading: Promise<void> | null = null;
export function loadTurn(): Promise<void> {
  if (turn && turn.until > Date.now()) return Promise.resolve();
  if (turnLoading) return turnLoading;
  turnLoading = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const r = await fetch("/api/turn", { headers: { authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const j = await r.json();
      if (Array.isArray(j.iceServers) && j.iceServers.length) turn = { servers: j.iceServers, until: Date.now() + Math.max(600, (j.ttl || 3600) - 600) * 1000 };
    } catch { /* fall back to direct connections */ } finally { turnLoading = null; }
  })();
  return turnLoading;
}

function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (turn && turn.until > Date.now()) list.push(...turn.servers);
  const url = import.meta.env.VITE_TURN_URL as string | undefined;
  if (url) list.push({ urls: url.split(","), username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string });
  return list;
}

export function useVoiceRoom(groupId: string, me: string, myName: string, myAvatar: string | null) {
  const [people, setPeople] = useState<VoicePeer[]>([]);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [ready, setReady] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const sinkRef = useRef<string>("");
  const chan = useRef<RealtimeChannel | null>(null);
  const local = useRef<MediaStream | null>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const audios = useRef(new Map<string, HTMLAudioElement>());
  const joinedRef = useRef(false);

  const send = (event: string, payload: Record<string, unknown>) =>
    chan.current?.send({ type: "broadcast", event, payload: { ...payload, from: me } });

  const dropPeer = useCallback((id: string) => {
    pcs.current.get(id)?.close(); pcs.current.delete(id);
    const a = audios.current.get(id); if (a) { a.srcObject = null; a.remove(); audios.current.delete(id); }
  }, []);

  const makePc = useCallback((peer: string) => {
    dropPeer(peer);
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
    pc.onicecandidate = (e) => { if (e.candidate) send("ice", { to: peer, candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      let a = audios.current.get(peer);
      if (!a) { a = document.createElement("audio"); a.autoplay = true; a.setAttribute("playsinline", ""); a.style.display = "none"; document.body.appendChild(a); audios.current.set(peer, a); }
      a.srcObject = e.streams[0];
      if (sinkRef.current && (a as any).setSinkId) (a as any).setSinkId(sinkRef.current).catch(() => {});
      a.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") pc.restartIce?.(); };
    pcs.current.set(peer, pc);
    return pc;
  }, [dropPeer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Always listen, so the group can show "3 people in voice chat".
  useEffect(() => {
    const ch = supabase.channel(`voice:${groupId}`, { config: { private: true, presence: { key: me }, broadcast: { self: false } } });
    ch.on("presence", { event: "sync" }, () => {
      setReady(true);
      const state = ch.presenceState() as Record<string, any[]>;
      const list: VoicePeer[] = Object.entries(state).map(([id, metas]) => ({ id, ...metas[metas.length - 1] })).filter((p) => p.inCall);
      setPeople(list);
      if (joinedRef.current) pcs.current.forEach((_pc, id) => { if (!list.some((p) => p.id === id)) dropPeer(id); });
    });
    ch.on("broadcast", { event: "offer" }, async ({ payload }) => {
      if (payload.to !== me || !joinedRef.current) return;
      const pc = makePc(payload.from);
      await pc.setRemoteDescription(payload.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send("answer", { to: payload.from, sdp: pc.localDescription });
    });
    ch.on("broadcast", { event: "answer" }, async ({ payload }) => {
      if (payload.to !== me) return;
      const pc = pcs.current.get(payload.from);
      if (pc && pc.signalingState === "have-local-offer") await pc.setRemoteDescription(payload.sdp);
    });
    ch.on("broadcast", { event: "ice" }, async ({ payload }) => {
      if (payload.to !== me) return;
      try { await pcs.current.get(payload.from)?.addIceCandidate(payload.candidate); } catch { /* late candidate */ }
    });
    ch.subscribe();
    chan.current = ch;
    return () => { leaveInner(); supabase.removeChannel(ch); chan.current = null; };
  }, [groupId, me]); // eslint-disable-line react-hooks/exhaustive-deps

  function leaveInner() {
    joinedRef.current = false;
    pcs.current.forEach((_p, id) => dropPeer(id));
    local.current?.getTracks().forEach((t) => t.stop()); local.current = null;
  }

  useEffect(() => { if (groupId) loadTurn(); }, [groupId]);

  async function join() {
    if (joinedRef.current) return;
    await Promise.race([loadTurn(), new Promise((r) => setTimeout(r, 2500))]);
    if (people.length >= MAX) throw new Error(`Voice chat is full (${MAX} people max for now)`);
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Error("This browser can't do voice calls");
    setConnecting(true);
    try {
      local.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch { setConnecting(false); throw new Error("Allow the microphone to join voice chat"); }
    joinedRef.current = true; setJoined(true); setMuted(false);
    const others = people.filter((p) => p.id !== me);
    await chan.current?.track({ name: myName, avatar: myAvatar, muted: false, inCall: true });
    for (const p of others) {
      const pc = makePc(p.id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      send("offer", { to: p.id, sdp: pc.localDescription });
    }
    setConnecting(false);
  }
  async function leave() {
    leaveInner(); setJoined(false);
    await chan.current?.untrack();
  }
  async function toggleMute() {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
    await chan.current?.track({ name: myName, avatar: myAvatar, muted: next, inCall: true });
  }
  /** Loudspeaker vs earpiece. Works where the browser lets a page pick the audio output (Chrome on Android/computers). */
  async function toggleSpeaker(): Promise<boolean> {
    const next = !speaker;
    const proto = HTMLMediaElement.prototype as any;
    if (!proto.setSinkId || !navigator.mediaDevices?.enumerateDevices) { setSpeaker(next); return false; }
    try {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
      const pick = next
        ? outs.find((d) => /speaker/i.test(d.label)) || outs.find((d) => d.deviceId === "default")
        : outs.find((d) => /earpiece|receiver|handset|headset|earphone|headphone/i.test(d.label));
      if (!pick) { setSpeaker(next); return outs.length > 1; }
      sinkRef.current = pick.deviceId;
      await Promise.all([...audios.current.values()].map((a) => (a as any).setSinkId(pick.deviceId).catch(() => {})));
      setSpeaker(next); return true;
    } catch { setSpeaker(next); return false; }
  }
  return { people, joined, muted, connecting, ready, speaker, join, leave, toggleMute, toggleSpeaker };
}
