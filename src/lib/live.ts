// Live connection saver. Each open Porthio tab holds one live (realtime) connection, and the
// Supabase plan caps how many can be open at once. When Porthio has been in the background for
// a while (2 minutes with phone alerts on, 10 without), we close it; the moment the person comes back we reconnect, every live screen
// subscribes again and catches up. Push notifications cover what happens while they're away.
// Never while someone is on a call.
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

// 2 minutes when phone alerts are on (they cover messages and calls), 10 minutes otherwise
const idleMs = () => { try { return localStorage.getItem("porthio.push") === "1" ? 2 * 60e3 : 10 * 60e3; } catch { return 10 * 60e3; } };
let epoch = 0;
let paused = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let busy: () => boolean = () => false;
const subs = new Set<(n: number) => void>();

/** Something that must keep the connection open (a call in progress). */
export function setLiveBusy(fn: () => boolean) { busy = fn; }
export const livePaused = () => paused;

async function pause() {
  timer = undefined;
  if (paused || !document.hidden || busy()) return;
  paused = true;
  try { await supabase.removeAllChannels(); } catch { /* ignore */ }
  try { await supabase.realtime.disconnect(); } catch { /* ignore */ }
}
function resume() {
  if (timer) { clearTimeout(timer); timer = undefined; }
  if (!paused) return;
  paused = false;
  try { supabase.realtime.connect(); } catch { /* ignore */ }
  epoch++;
  subs.forEach((f) => f(epoch)); // screens re-subscribe and reload what they missed
}

let started = false;
export function startLiveSaver() {
  if (started || typeof document === "undefined") return;
  started = true;
  const onVis = () => {
    if (document.hidden) { if (!timer && !paused) timer = setTimeout(pause, idleMs()); }
    else resume();
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pageshow", () => { if (!document.hidden) resume(); });
  window.addEventListener("focus", () => resume());
  window.addEventListener("online", () => { if (!document.hidden) resume(); });
}

/** Changes every time the live connection comes back, so effects that open channels run again. */
export function useLiveEpoch() {
  const [n, setN] = useState(epoch);
  useEffect(() => { subs.add(setN); return () => { subs.delete(setN); }; }, []);
  return n;
}
