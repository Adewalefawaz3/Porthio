import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { GOOGLE_ENABLED, googleEnabled, errText, isSharedDevice, setSharedDevice, supabase } from "../lib/supabase";
import { rpc as rpcCall } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { Brand, Icon, Logo, toast } from "../components/ui";
import { ChatMock } from "./Landing";

export default function Auth() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { session } = useAuth();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(params.get("mode") === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [uname, setUname] = useState("");
  const [unameOk, setUnameOk] = useState<null | boolean>(null);
  useEffect(() => { // live "is this username free?" check
    const u = uname.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,20}$/.test(u)) { setUnameOk(null); return; }
    const t = setTimeout(() => rpcCall<boolean>("username_available", { _u: u }).then(setUnameOk).catch(() => setUnameOk(null)), 350);
    return () => clearTimeout(t);
  }, [uname]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [school, setSchool] = useState("");
  const [shared, setShared] = useState(isSharedDevice());
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [hasGoogle, setHasGoogle] = useState(GOOGLE_ENABLED);
  useEffect(() => { googleEnabled().then(setHasGoogle); }, []);
  const [notice, setNotice] = useState("");

  useEffect(() => setNotice(""), [mode]);
  if (session) return <Navigate to={next} replace />;

  async function google() {
    setSharedDevice(false);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + next } });
    if (error) toast(errText(error), "err");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const em = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(em)) return toast("Enter a valid email address", "err");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin + "/reset" });
        if (error) throw error;
        setNotice("If that email has an account, a reset link is on its way. Check your inbox and spam folder.");
        return;
      }
      if (password.length < 8) throw new Error("Use a password of at least 8 characters");
      setSharedDevice(mode === "signin" ? shared : false);
      if (mode === "signup") {
        const un = uname.trim().toLowerCase().replace(/^@/, "");
        if (!/^[a-z0-9_.]{3,20}$/.test(un)) throw new Error("Pick a username: 3–20 characters using letters, numbers, dots or underscores");
        if (unameOk === false) throw new Error("That username is taken. Try another one.");
        const { data, error } = await supabase.auth.signUp({
          email: em, password,
          options: { data: { username: un, display_name: name.trim() || un, school: school.trim() || undefined }, emailRedirectTo: window.location.origin + next },
        });
        if (error) throw error;
        if (!data.session) { setNotice("Almost done. We sent a confirmation link to " + em + ". Open it, then sign in."); setMode("signin"); return; }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password });
        if (error) throw new Error(/invalid/i.test(error.message) ? "Wrong email or password" : error.message);
      }
      // label this device in "Signed-in devices" (best effort)
      rpcCall("tag_session", { _shared: mode === "signin" && shared }).catch(() => {});
      nav(next, { replace: true });
    } catch (err) {
      toast(errText(err), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-side" aria-hidden>
        <Brand size={40} tagline />
        <h2>Connect. Discover. Grow.</h2>
        <p>Group chats, communities and events in one place. No phone number, no SIM, works in any browser.</p>
        <ChatMock />
      </aside>
      <div className="auth-card">
        <div className="auth-brand"><Link to="/"><Logo size={56} /></Link><h1>{mode === "signup" ? "Join Porthio" : mode === "forgot" ? "Reset password" : "Welcome back"}</h1>
          <p className="muted center">{mode === "signup" ? "Connect with people, discover communities and find what's happening around you." : mode === "forgot" ? "We'll email you a link to set a new password." : "Sign in to your chats, groups and tickets."}</p></div>
        {mode !== "forgot" && (
          <div className="seg auth-seg" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "on" : ""} onClick={() => setMode("signin")}>Sign in</button>
            <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>Create account</button>
          </div>
        )}
        {notice && <div className="notice">{notice}</div>}

        {hasGoogle && mode !== "forgot" && !shared && (
          <>
            <button className="btn block google" onClick={google} type="button">
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              {mode === "signup" ? "Sign up with Google" : "Continue with Google"}
            </button>
            <div className="or"><span>or</span></div>
          </>
        )}

        <form onSubmit={submit} className="stack">
          {mode === "signup" && (
            <>
              <label className="field"><span>Username</span>
                <span className="un-wrap">
                  <span className="un-at">@</span>
                  <input value={uname} onChange={(e) => setUname(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="yourname" required />
                  {unameOk === true && <span className="un-ok"><Icon name="check" size={16} /></span>}
                </span>
                <small className={unameOk === false ? "danger-text" : unameOk ? "ok-text" : "muted"}>{unameOk === false ? `@${uname} is taken. Try another one.` : unameOk ? `@${uname} is available` : "Friends use this to find and @mention you. 3–20 characters: letters, numbers, dots (.) or underscores (_)."}</small>
              </label>
              <label className="field"><span>Name <em className="muted">(optional)</em></span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} placeholder="Shown in chats, e.g. Adewale" />
              </label>
            </>
          )}
          <label className="field"><span>Email address</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" required />
          </label>
          {mode !== "forgot" && (
            <label className="field"><span>Password</span>
              <span className="pw-wrap">
                <input type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required
                  placeholder={mode === "signup" ? "At least 8 characters" : ""} autoComplete={shared ? "off" : mode === "signup" ? "new-password" : "current-password"} />
                <button type="button" className="pw-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? "Hide password" : "Show password"}><Icon name={showPw ? "eyeoff" : "eye"} size={18} /></button>
              </span>
            </label>
          )}
          {mode === "signup" && (
            <label className="field"><span>School, work or community <em className="muted">(optional)</em></span>
              <input value={school} onChange={(e) => setSchool(e.target.value)} placeholder="e.g. University of Ilorin" maxLength={80} />
            </label>
          )}
          {mode === "signin" && (
            <label className="check">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              <span><strong>I'm on a shared or public computer</strong><br /><small className="muted">We'll sign you out when you close the tab or after 20 idle minutes. Google sign-in and password changes are off on shared computers.</small></span>
            </label>
          )}
          <button className="btn primary block lg" disabled={busy}>
            {busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
          </button>
        </form>

        <div className="auth-links">
          {mode === "signin" && <button className="link" onClick={() => setMode("forgot")}>Forgot password?</button>}
          {mode === "forgot" && <button className="link" onClick={() => setMode("signin")}>Back to sign in</button>}
          <small className="muted center">By continuing you agree to Porthio's <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy policy</Link>, and to keep Porthio friendly and safe.</small>
        </div>
      </div>
    </div>
  );
}

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/chats";
}
