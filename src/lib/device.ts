// Works out a friendly device name ("iPhone 12 Pro Max", "Samsung Galaxy A15", "Windows 11 PC")
// and the approximate city, then saves them on this sign-in so the Signed-in devices page can show them.
import { rpc } from "./supabase";

// iPhones don't say their model, so we match the screen size (CSS points, portrait) and pixel density.
// Same screen = same answer, so each entry lists every model with that screen; the person picks theirs once.
const IPHONES: Record<string, string[]> = {
  "440x956@3": ["iPhone 16 Pro Max", "iPhone 17 Pro Max"],
  "420x912@3": ["iPhone Air"],
  "430x932@3": ["iPhone 14 Pro Max", "iPhone 15 Pro Max", "iPhone 15 Plus", "iPhone 16 Plus"],
  "428x926@3": ["iPhone 12 Pro Max", "iPhone 13 Pro Max", "iPhone 14 Plus"],
  "402x874@3": ["iPhone 16 Pro", "iPhone 17 Pro", "iPhone 17"],
  "393x852@3": ["iPhone 14 Pro", "iPhone 15", "iPhone 15 Pro", "iPhone 16"],
  "390x844@3": ["iPhone 12", "iPhone 12 Pro", "iPhone 13", "iPhone 13 Pro", "iPhone 14", "iPhone 16e"],
  "375x812@3": ["iPhone X", "iPhone XS", "iPhone 11 Pro", "iPhone 12 mini", "iPhone 13 mini"],
  "414x896@3": ["iPhone XS Max", "iPhone 11 Pro Max"],
  "414x896@2": ["iPhone XR", "iPhone 11"],
  "414x736@3": ["iPhone 6 Plus", "iPhone 7 Plus", "iPhone 8 Plus"],
  "375x667@2": ["iPhone SE", "iPhone 8", "iPhone 7", "iPhone 6s"],
  "320x568@2": ["iPhone SE (1st gen)"],
};

function iphoneModels(): string[] {
  const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height);
  return IPHONES[`${w}x${h}@${Math.round(devicePixelRatio)}`] || [];
}
function iphoneName() {
  const m = iphoneModels();
  if (m.length === 1) return m[0];
  if (!m.length) return "iPhone";
  // "iPhone 12 Pro Max", "iPhone 13 Pro Max" -> "iPhone 12 Pro Max or similar"
  return m[0] + " (or similar)";
}

const NAME_KEY = "porthio.deviceName";
/** A name the person chose for this phone/computer (kept on this browser). */
export function savedDeviceName(): string { try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; } }
/** Models that look identical to a website, so we ask which one it is. Empty when we already know. */
export function modelChoices(): string[] {
  if (savedDeviceName()) return [];
  if (/iPhone/.test(navigator.userAgent)) { const m = iphoneModels(); return m.length > 1 ? m : []; }
  return [];
}
export async function nameThisDevice(name: string) {
  const n = name.trim().slice(0, 60);
  try { n ? localStorage.setItem(NAME_KEY, n) : localStorage.removeItem(NAME_KEY); } catch { /* private mode */ }
  await rpc("set_device", { _name: n || (await deviceName()), _location: null });
}

// Samsung model codes -> marketing names, e.g. SM-A155F -> Galaxy A15, SM-S918B -> Galaxy S23 Ultra
function samsungName(code: string) {
  const m = code.toUpperCase().match(/^SM-([AMFE])(\d)(\d)(\d)/);
  if (m) return `Samsung Galaxy ${m[1]}${m[2]}${m[3]}`;
  const s = code.toUpperCase().match(/^SM-S9(\d)(\d)/);
  if (s) return `Samsung Galaxy S${20 + Number(s[1])}${s[2] === "6" ? "+" : s[2] === "8" ? " Ultra" : ""}`;
  const z = code.toUpperCase().match(/^SM-F(7|9)(\d)/);
  if (z) return `Samsung Galaxy Z ${z[1] === "7" ? "Flip" : "Fold"}${Number(z[2]) + 1}`;
  return "Samsung " + code;
}

function prettyAndroid(model: string) {
  const m = model.trim();
  if (!m || m === "K") return "Android phone";
  if (/^SM-/i.test(m)) return samsungName(m);
  if (/^(TECNO|Infinix|itel|Redmi|POCO|Xiaomi|OPPO|vivo|realme|Nokia|moto|Pixel|OnePlus|HUAWEI|HONOR)/i.test(m)) return m;
  if (/^(CPH|RMX)\d/i.test(m)) return (/^CPH/i.test(m) ? "OPPO " : "realme ") + m;
  if (/^(KI|KJ|KL|CK|CL|BG|LH)\d/i.test(m)) return "TECNO " + m;
  if (/^X6\d{3}/i.test(m)) return "Infinix " + m;
  return m;
}

export async function deviceName(): Promise<string> {
  const chosen = savedDeviceName();
  if (chosen) return chosen;
  const ua = navigator.userAgent;
  const uad = (navigator as any).userAgentData;
  if (/iPhone/.test(ua)) return iphoneName();
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) {
    let model = "";
    try { model = (await uad?.getHighEntropyValues?.(["model"]))?.model || ""; } catch { /* not allowed */ }
    if (!model) model = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1] || "";
    const n = prettyAndroid(model);
    return n === "Android phone" && !/Mobile/.test(ua) ? "Android tablet" : n;
  }
  if (/Windows/.test(ua)) {
    try {
      const v = (await uad?.getHighEntropyValues?.(["platformVersion"]))?.platformVersion;
      if (v) return Number(v.split(".")[0]) >= 13 ? "Windows 11 PC" : "Windows 10 PC";
    } catch { /* ignore */ }
    return "Windows PC";
  }
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/CrOS/.test(ua)) return "Chromebook";
  if (/Linux/.test(ua)) return "Linux computer";
  return "";
}

const COUNTRY = (cc: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(cc) || cc; } catch { return cc; } };

export async function approxLocation(): Promise<string> {
  try {
    const r = await fetch("/api/where", { cache: "no-store" });
    if (!r.ok) return "";
    const j = await r.json();
    return [j.city, j.country ? COUNTRY(j.country) : null].filter(Boolean).join(", ");
  } catch { return ""; }
}

/** Save device name + city on the current sign-in. Runs once per app load. */
let done = "";
export async function reportDevice(sessionKey: string) {
  if (done === sessionKey) return; done = sessionKey;
  const [name, loc] = await Promise.all([deviceName(), approxLocation()]);
  if (name || loc) rpc("set_device", { _name: name, _location: loc }).catch(() => { done = ""; });
}
