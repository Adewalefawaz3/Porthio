import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSharedDevice, setSharedDevice, supabase } from "./supabase";

export type Profile = { id: string; display_name: string; school: string | null; promo_code?: string | null; avatar_path?: string | null; username?: string | null; bio?: string | null; links?: Record<string, string> | null; created_at?: string; dm_policy?: "everyone" | "shared" | "nobody"; department?: string | null; level?: string | null; faculty?: string | null };
type Ctx = {
  session: Session | null;
  profile: Profile | null;
  isAdmin: boolean;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};
const AuthCtx = createContext<Ctx>({} as Ctx);
export const useAuth = () => useContext(AuthCtx);

function jwtSession(t: string): string {
  try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))?.session_id || ""; } catch { return ""; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); setIsAdmin(false); return; }
    const [{ data: p }, { data: a }] = await Promise.all([
      supabase.from("profiles").select("id, display_name, school, promo_code, avatar_path, username, bio, links, created_at, dm_policy, department, level, faculty").eq("id", s.user.id).maybeSingle(),
      supabase.from("platform_admins").select("user_id").eq("user_id", s.user.id).maybeSingle(),
    ]);
    setProfile(p as Profile | null);
    setIsAdmin(!!a);
    try { if (p) localStorage.setItem("porthio.profile." + s.user.id, JSON.stringify(p)); } catch { /* storage off */ }
  }, []);

  useEffect(() => {
    // Show the app as soon as we know who's signed in; the profile comes from a local copy, then refreshes.
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      let cached = false;
      if (data.session) {
        try { const c = localStorage.getItem("porthio.profile." + data.session.user.id); if (c) { setProfile(JSON.parse(c)); cached = true; } } catch { /* ignore */ }
      }
      const fresh = loadProfile(data.session);
      if (cached) setLoading(false); else fresh.finally(() => setLoading(false));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") setTimeout(() => loadProfile(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // remember which phone/computer and city this sign-in is from (for Signed-in devices)
  const sessKey = session ? jwtSession(session.access_token) || session.user.id : "";
  // new account that arrived through someone's invite link (?ref=CODE): credit them, once
  useEffect(() => {
    if (!profile?.created_at || Date.now() - new Date(profile.created_at).getTime() > 3 * 864e5) return;
    const flag = "porthio.refclaimed." + profile.id;
    try { if (localStorage.getItem(flag)) return; } catch { /* ignore */ }
    import("./ref").then(({ getRef }) => {
      const code = getRef();
      if (!code || code === profile.promo_code) return;
      supabase.rpc("claim_referral", { _code: code }).then(() => { try { localStorage.setItem(flag, "1"); } catch { /* ignore */ } });
    });
  }, [profile?.id, profile?.created_at, profile?.promo_code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sessKey) setTimeout(() => import("./device").then((m) => m.reportDevice(sessKey)), 1500); }, [sessKey]);

  const signOut = useCallback(async () => {
    await supabase.removeAllChannels().catch(() => {}); // stop live chat/call listeners for the old account
    await supabase.auth.signOut({ scope: "local" });
    setSharedDevice(false);
    setSession(null); setProfile(null); setIsAdmin(false);
  }, []);

  return (
    <AuthCtx.Provider value={{ session, profile, isAdmin, loading, refreshProfile: () => loadProfile(session), signOut }}>
      {children}
      {session && isSharedDevice() && <SharedDeviceGuard onExpire={signOut} />}
    </AuthCtx.Provider>
  );
}

// Shared computer: sign out after 20 idle minutes (warning at 18) or 4 hours total.
function SharedDeviceGuard({ onExpire }: { onExpire: () => void }) {
  const last = useRef(Date.now());
  const [warn, setWarn] = useState(false);
  useEffect(() => {
    const bump = () => { last.current = Date.now(); setWarn(false); };
    const evs = ["pointerdown", "keydown", "touchstart", "scroll"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const idle = Date.now() - last.current;
      const since = Number(sessionStorage.getItem("gst_shared_since") || Date.now());
      if (idle > 20 * 60e3 || Date.now() - since > 4 * 3600e3) onExpire();
      else setWarn(idle > 18 * 60e3);
    }, 15000);
    return () => { clearInterval(t); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, [onExpire]);
  if (!warn) return null;
  return (
    <div className="toast warn" role="alert">
      Shared device: you will be signed out in 2 minutes. Tap anywhere to stay.
    </div>
  );
}
