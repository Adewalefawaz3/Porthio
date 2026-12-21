// Ringtones made with Web Audio (no sound files to download).
// Browsers only allow sound after the person has tapped the page once, so we unlock on the first tap.
let ctx: AudioContext | null = null;

function ac() {
  if (!ctx) { const C = window.AudioContext || (window as any).webkitAudioContext; if (C) ctx = new C(); }
  return ctx;
}
export function unlockAudio() {
  const once = () => { const c = ac(); c?.resume().catch(() => {}); window.removeEventListener("pointerdown", once); window.removeEventListener("keydown", once); };
  window.addEventListener("pointerdown", once); window.addEventListener("keydown", once);
}

function note(c: AudioContext, freq: number, at: number, len: number, vol = 0.22, type: OscillatorType = "sine") {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  o.connect(g).connect(c.destination);
  o.start(at); o.stop(at + len + 0.05);
}

function loop(play: (c: AudioContext, t: number) => void, every: number, vibrate?: number[]) {
  const c = ac(); if (!c) return () => {};
  c.resume().catch(() => {});
  let stopped = false;
  const tick = () => { if (stopped) return; play(c, c.currentTime + 0.05); if (vibrate) navigator.vibrate?.(vibrate); };
  tick();
  const id = window.setInterval(tick, every);
  return () => { stopped = true; clearInterval(id); navigator.vibrate?.(0); };
}

/** Incoming call: a bright four-note marimba-style phrase, twice, then a pause. Returns stop(). */
export function startRingtone() {
  return loop((c, t) => {
    const seq = [659.25, 783.99, 987.77, 1318.5];
    for (let r = 0; r < 2; r++) seq.forEach((f, i) => { note(c, f, t + r * 0.6 + i * 0.12, 0.35, 0.2, "triangle"); note(c, f * 2, t + r * 0.6 + i * 0.12, 0.15, 0.04); });
  }, 2600, [400, 200, 400]);
}

/** Outgoing call: soft "ring-ring" the caller hears while waiting for someone to pick up. */
export function startRingback() {
  return loop((c, t) => {
    note(c, 440, t, 0.45, 0.08); note(c, 480, t, 0.45, 0.08);
    note(c, 440, t + 0.6, 0.45, 0.08); note(c, 480, t + 0.6, 0.45, 0.08);
  }, 3000);
}

/** Short "pop" when someone joins the call. */
export function joinBlip() {
  const c = ac(); if (!c) return;
  note(c, 880, c.currentTime + 0.02, 0.12, 0.12); note(c, 1320, c.currentTime + 0.1, 0.16, 0.1);
}
