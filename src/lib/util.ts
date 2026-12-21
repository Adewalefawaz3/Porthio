export const uid = () => crypto.randomUUID();

export function initials(name?: string | null) {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((p) => p[0]).join("").toUpperCase() || "?";
}

const AV = ["#F26A2C", "#2F7D6D", "#5B5BD6", "#B5477A", "#2E78C7", "#A8641A", "#6B7280"];
export function avatarColor(seed?: string | null) {
  let h = 0;
  for (const c of seed || "x") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AV[h % AV.length];
}

export function naira(kobo?: number | null) {
  if (!kobo) return "Free";
  return "₦" + (kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

const TZ = "Africa/Lagos";
export function dateTime(iso?: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ }).format(new Date(iso));
}
export function dayLabel(iso?: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ }).format(new Date(iso));
}
export function timeOnly(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ }).format(new Date(iso));
}
export function ago(iso?: string | null) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  if (s < 604800) return Math.floor(s / 86400) + "d";
  return dayLabel(iso);
}
export function clock(t?: string | null) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h >= 12 ? "pm" : "am";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${ap}`;
}
export function mmss(ms?: number | null) {
  const s = Math.round((ms || 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export function fileSize(n?: number | null) {
  if (!n) return "";
  if (n > 1e6) return (n / 1e6).toFixed(1) + " MB";
  return Math.max(1, Math.round(n / 1e3)) + " KB";
}
export function safeName(name: string) {
  const clean = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(-80);
  return clean || "file";
}
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// datetime-local value (Lagos time) <-> ISO
export function toLocalInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}
export function fromLocalInput(v: string) {
  return v ? new Date(v + ":00+01:00").toISOString() : "";
}

export async function shareOrCopy(title: string, url: string) {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return "shared"; } catch { /* cancelled */ }
  }
  await navigator.clipboard?.writeText(url);
  return "copied";
}
