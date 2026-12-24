// Network helpers for calls (the call itself lives in lib/call.tsx).
import { supabase } from "./supabase";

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

export function iceServers(): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (turn && turn.until > Date.now()) list.push(...turn.servers);
  const url = import.meta.env.VITE_TURN_URL as string | undefined;
  if (url) list.push({ urls: url.split(","), username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string });
  return list;
}

