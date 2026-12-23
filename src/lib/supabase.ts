import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
export const GOOGLE_ENABLED = import.meta.env.VITE_GOOGLE_ENABLED === "true";
// Asks Supabase whether Google sign-in is switched on, so the button appears without a rebuild.
let googleCheck: Promise<boolean> | null = null;
export function googleEnabled(): Promise<boolean> {
  if (!googleCheck) googleCheck = fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: KEY } })
    .then((r) => (r.ok ? r.json() : null)).then((j) => !!(j && j.external && j.external.google) || GOOGLE_ENABLED)
    .catch(() => GOOGLE_ENABLED);
  return googleCheck;
}
export const PAYMENTS_ENABLED = import.meta.env.VITE_PAYMENTS_ENABLED === "true";
export const CONFIGURED = !!SUPABASE_URL && !!KEY;

const SHARED_FLAG = "gst_shared";

// On a shared or public computer the login lives in sessionStorage, so it
// disappears when the tab is closed. Everywhere else it stays in localStorage.
export function isSharedDevice() {
  try { return sessionStorage.getItem(SHARED_FLAG) === "1"; } catch { return false; }
}
export function setSharedDevice(on: boolean) {
  try {
    if (on) {
      sessionStorage.setItem(SHARED_FLAG, "1");
      sessionStorage.setItem("gst_shared_since", String(Date.now()));
      Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k));
    } else {
      sessionStorage.removeItem(SHARED_FLAG);
      sessionStorage.removeItem("gst_shared_since");
    }
  } catch { /* storage blocked */ }
}
const store = () => (isSharedDevice() ? sessionStorage : localStorage);
const authStorage = {
  getItem: (k: string) => { try { return store().getItem(k); } catch { return null; } },
  setItem: (k: string, v: string) => { try { store().setItem(k, v); } catch { /* ignore */ } },
  removeItem: (k: string) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

export const supabase = createClient(SUPABASE_URL || "http://localhost", KEY || "missing", {
  auth: { storage: authStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

export function avatarUrl(path?: string | null, _px = 160) {
  if (!path) return null;
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

export function posterUrl(path?: string | null) {
  if (!path) return null;
  return supabase.storage.from("event-posters").getPublicUrl(path).data.publicUrl;
}

const signedCache = new Map<string, { url: string; exp: number }>();
export async function signedUrl(path: string) {
  const hit = signedCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from("group-files").createSignedUrl(path, 3600);
  if (error || !data) throw error || new Error("File unavailable");
  signedCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

// Every call gives up after `ms`, so a bad connection never hangs forever.
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}, ms = 15000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    let { data, error } = await supabase.rpc(fn, args).abortSignal(ctl.signal);
    // sign-in token expired while the tab slept: refresh once and try again instead of failing
    if (error && (error.code === "42501" || error.code === "PGRST301" || /JWT|permission denied for function/i.test(error.message))) {
      const { data: s } = await supabase.auth.refreshSession();
      if (s.session) ({ data, error } = await supabase.rpc(fn, args).abortSignal(ctl.signal));
    }
    if (error) throw new Error(cleanError(error.message));
    return data as T;
  } catch (e: any) {
    if (e?.name === "AbortError" || /abort/i.test(String(e?.message))) throw new Error("No connection. Check your data and try again.");
    if (/Failed to fetch|NetworkError|Load failed/i.test(String(e?.message))) throw new Error("No connection. Check your data and try again.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export function cleanError(msg: string) {
  if (!msg) return "Something went wrong. Try again.";
  if (/JWT|not authenticated|Please sign in/i.test(msg)) return "Please sign in again.";
  if (/permission denied|row-level security/i.test(msg)) return "You are not allowed to do that.";
  if (/duplicate key/i.test(msg)) return "That already exists.";
  return msg.replace(/^ERROR:\s*/, "");
}
export const errText = (e: unknown) => cleanError((e as any)?.message || String(e));
