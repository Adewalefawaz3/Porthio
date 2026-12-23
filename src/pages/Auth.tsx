import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { GOOGLE_ENABLED, googleEnabled, errText, isSharedDevice, setSharedDevice, supabase } from "../lib/supabase";
import { rpc as rpcCall } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { approxLocation, deviceName } from "../lib/device";
import { Brand, Icon, Logo, Spinner, toast } from "../components/ui";
import { ChatMock } from "./Landing";
import { usePageMeta } from "../lib/seo";

type Mode = "signin" | "signup" | "forgot" | "code" | "verify" | "newpw" | "qr";
type VerifyKind = "signup" | "email" | "recovery";

const TITLES: Record<Mode, [string, string]> = {
  signin: ["Welcome back", "Sign in to your chats, groups and tickets."],
  signup: ["Join Porthio", "Connect with people, discover communities and find what's happening around you."],
  forgot: ["Reset your password", "We'll email you a 6-digit code."],
  code: ["Sign in with a code", "No password needed. We'll email you a 6-digit code."],
  verify: ["Check your email", ""],
  newpw: ["Set a new password", "Choose a password you don't use anywhere else."],
  qr: ["Sign in with your phone", "Best for shared computers and cyber cafés. No password typed here."],
};

export default function Auth() {
  usePageMeta("Sign in or create an account");
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { session } = useAuth();
  const next = safeNext(params.get("next"));
  const [mode, setMode] = useState<Mode>(params.get("mode") === "signup" ? "signup" : params.get("mode") === "qr" ? "qr" : "signin");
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
  const [agree, setAgree] = useState(false);
  const [shared, setShared] = useState(isSharedDevice());
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [hasGoogle, setHasGoogle] = useState(GOOGLE_ENABLED);
  useEffect(() => { googleEnabled().then(setHasGoogle); }, []);
  const [notice, setNotice] = useState("");
  const [verify, setVerify] = useState<{ email: string; kind: VerifyKind } | null>(null);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown(cooldown - 1), 1000); return () => clearTimeout(t); }, [cooldown]);

  useEffect(() => setNotice(""), [mode]);
  if (session && mode !== "newpw") return <Navigate to={next} replace />;

  const go = (m: Mode) => { setMode(m); setCode(""); };
  async function google() {
    setSharedDevice(false);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + next } });
    if (error) toast(errText(error), "err");
  }
  function finish(sharedNow: boolean) {
    rpcCall("tag_session", { _shared: sharedNow }).catch(() => {}); // label this device in "Signed-in devices"
    nav(next, { replace: true });
  }
  async function sendCode(kind: VerifyKind, em: string) {
    if (kind === "signup") { const { error } = await supabase.auth.resend({ type: "signup", email: em, options: { emailRedirectTo: window.location.origin + next } }); if (error) throw error; }
    if (kind === "email") { const { error } = await supabase.auth.signInWithOtp({ email: em, options: { shouldCreateUser: false } }); if (error) throw new Error(/signups not allowed|not found/i.test(error.message) ? "There's no Porthio account with that email. Create one instead." : error.message); }
    if (kind === "recovery") { const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin + "/reset" }); if (error) throw error; }
    setVerify({ email: em, kind }); setCooldown(60); go("verify");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(em)) return toast("Enter a valid email address", "err");
    setBusy(true);
    try {
      if (mode === "forgot") return await sendCode("recovery", em);
      if (mode === "code") { setSharedDevice(shared); return await sendCode("email", em); }
      if (password.length < 8) throw new Error("Use a password of at least 8 characters");
      if (mode === "signup") {
        const un = uname.trim().toLowerCase().replace(/^@/, "");
        if (!/^[a-z0-9_.]{3,20}$/.test(un)) throw new Error("Pick a username: 3–20 letters, numbers, dots or underscores");
        if (unameOk === false) throw new Error(`@${un} is taken. Try another one.`);
        if (!agree) throw new Error("Please agree to the Terms and Privacy policy to continue");
        setSharedDevice(false);
        const { data, error } = await supabase.auth.signUp({
          email: em, password,
          options: { data: { username: un, display_name: name.trim() || un, school: school.trim() || undefined }, emailRedirectTo: window.location.origin + next },
        });
        if (error) throw error;
        if (!data.session) { setVerify({ email: em, kind: "signup" }); setCooldown(60); go("verify"); return; }
        return finish(false);
      }
      setSharedDevice(shared);
      const { error } = await supabase.auth.signInWithPassword({ email: em, password });
      if (error) {
        if (/not confirmed/i.test(error.message)) { await sendCode("signup", em); setNotice("Your email isn't confirmed yet. We sent you a new code."); return; }
        throw new Error(/invalid/i.test(error.message) ? "Wrong email or password" : error.message);
      }
      finish(shared);
    } catch (err) {
      toast(errText(err), "err");
    } finally {
      setBusy(false);
    }
  }

  async function checkCode(e: React.FormEvent) {
    e.preventDefault();
    if (!verify) return;
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return toast("Enter the code from the email", "err");
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: verify.email, token, type: verify.kind });
    setBusy(false);
    if (error) return toast(/expired|invalid/i.test(error.message) ? "That code is wrong or has expired. Check the latest email, or send a new code." : errText(error), "err");
    if (verify.kind === "recovery") { go("newpw"); return; }
    toast(verify.kind === "signup" ? "Email confirmed. Welcome to Porthio!" : "Signed in", "ok");
    finish(verify.kind === "email" && shared);
  }
  async function resend() {
    if (!verify || cooldown > 0) return;
    setBusy(true);
    try { await sendCode(verify.kind, verify.email); toast("New code sent", "ok"); } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  async function savePw(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return toast("Use at least 8 characters", "err");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return toast(errText(error), "err");
    toast("Password changed. You're signed in.", "ok"); finish(false);
  }

  const [title, sub] = TITLES[mode];
  const pwInput = (autoComplete: string, placeholder: string) => (
    <span className="ifield">
      <Icon name="lock" size={17} />
      <input type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required placeholder={placeholder} autoComplete={shared ? "off" : autoComplete} />
      <button type="button" className="pw-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? "Hide password" : "Show password"}><Icon name={showPw ? "eyeoff" : "eye"} size={18} /></button>
    </span>
  );

  return (
    <div className="auth-page">
      <aside className="auth-side" aria-hidden>
        <Brand size={40} tagline />
        <h2>Connect. Discover. Grow.</h2>
        <p>Group chats, communities and events in one place. No phone number, no SIM, works in any browser.</p>
        <ChatMock />
      </aside>
      <div className="auth-card">
        <div className="auth-brand"><Link to="/"><Logo size={56} /></Link><h1>{title}</h1>
          <p className="muted center">{mode === "verify" && verify ? <>We sent a 6-digit code to <strong>{verify.email}</strong>. It expires in 1 hour.</> : sub}</p></div>
        {(mode === "signin" || mode === "signup") && (
          <div className="seg auth-seg" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "on" : ""} onClick={() => go("signin")}>Sign in</button>
            <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : ""} onClick={() => go("signup")}>Create account</button>
          </div>
        )}
        {notice && <div className="notice">{notice}</div>}

        {hasGoogle && (mode === "signin" || mode === "signup") && !shared && (
          <>
            <button className="btn block google" onClick={google} type="button">
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              {mode === "signup" ? "Sign up with Google" : "Continue with Google"}
            </button>
            <div className="or"><span>or</span></div>
          </>
        )}

        {(mode === "signin" || mode === "signup" || mode === "forgot" || mode === "code") && (
          <form onSubmit={submit} className="stack">
            {mode === "signup" && (
              <>
                <label className="field"><span>Username</span>
                  <span className="ifield">
                    <span className="if-at">@</span>
                    <input value={uname} onChange={(e) => setUname(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="e.g. adewale_01" required />
                    {unameOk === true && <span className="if-ok"><Icon name="check" size={16} /></span>}
                  </span>
                  {unameOk !== null && <small className={unameOk ? "ok-text" : "danger-text"}>{unameOk ? `@${uname} is available` : `@${uname} is taken. Try another one.`}</small>}
                </label>
                <label className="field"><span>Display name <em className="opt-pill">Optional</em></span>
                  <span className="ifield"><Icon name="user" size={17} /><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} placeholder="e.g. Adewale Fawaz" /></span>
                </label>
              </>
            )}
            <label className="field"><span>Email address</span>
              <span className="ifield"><Icon name="mail" size={17} /><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="you@example.com" required /></span>
            </label>
            {mode === "signin" && <label className="field"><span>Password</span>{pwInput("current-password", "Your password")}</label>}
            {mode === "signup" && <label className="field"><span>Password</span>{pwInput("new-password", "At least 8 characters")}</label>}
            {mode === "signup" && (
              <label className="field"><span>School, work or community <em className="opt-pill">Optional</em></span>
                <span className="ifield"><Icon name="book" size={17} /><input value={school} onChange={(e) => setSchool(e.target.value)} placeholder="e.g. University of Ilorin" maxLength={80} /></span>
              </label>
            )}
            {mode === "signup" && (
              <label className="check small">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
                <span>I agree to Porthio's <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy policy</Link>, and I'll keep Porthio friendly and safe.</span>
              </label>
            )}
            {(mode === "signin" || mode === "code") && (
              <label className="check">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                <span><strong>This is a shared phone or public computer</strong><br /><small className="muted">You'll be signed out when you close the tab or after 20 idle minutes.</small></span>
              </label>
            )}
            {mode === "signin" && shared && (
              <div className="notice tip"><b>Safer on shared devices:</b> sign in with your phone or an email code, so you never type your password here.</div>
            )}
            <button className="btn primary block lg" disabled={busy}>
              {busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "forgot" || mode === "code" ? "Send code" : "Sign in"}
            </button>
          </form>
        )}

        {mode === "verify" && verify && (
          <form onSubmit={checkCode} className="stack">
            <label className="field"><span>6-digit code</span>
              <input className="otp-input" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="one-time-code" placeholder="••••••" autoFocus required />
            </label>
            <button className="btn primary block lg" disabled={busy}>{busy ? "Checking…" : verify.kind === "signup" ? "Confirm email" : "Continue"}</button>
            <div className="row between small">
              <button type="button" className="link" disabled={cooldown > 0 || busy} onClick={resend}>{cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}</button>
              <button type="button" className="link" onClick={() => go(verify.kind === "signup" ? "signup" : verify.kind === "recovery" ? "forgot" : "code")}>Change email</button>
            </div>
            <small className="muted center">Can't find it? Check Spam or Promotions. The email comes from team@porthio.com.</small>
          </form>
        )}

        {mode === "newpw" && (
          <form onSubmit={savePw} className="stack">
            <label className="field"><span>New password</span>{pwInput("new-password", "At least 8 characters")}</label>
            <button className="btn primary block lg" disabled={busy}>{busy ? "Saving…" : "Save password"}</button>
          </form>
        )}

        {mode === "qr" && <QrSignIn onDone={() => finish(true)} />}

        <div className="auth-links">
          {mode === "signin" && (
            <div className="alt-signin">
              <button type="button" className="btn block" onClick={() => go("qr")}><Icon name="qr" size={18} /> Sign in with your phone</button>
              <button type="button" className="btn block" onClick={() => go("code")}><Icon name="mail" size={18} /> Email me a code instead</button>
            </div>
          )}
          {mode === "signin" && <button className="link" onClick={() => go("forgot")}>Forgot password?</button>}
          {(mode === "forgot" || mode === "code" || mode === "qr" || mode === "verify") && <button className="link" onClick={() => go("signin")}>Back to sign in</button>}
        </div>
      </div>
    </div>
  );
}

/** Shows a QR code; scanning it with a phone that's signed in to Porthio signs this browser in (shared-device mode). */
function QrSignIn({ onDone }: { onDone: () => void }) {
  const [req, setReq] = useState<{ id: string; secret: string; match: number; expires_at: string } | null>(null);
  const [img, setImg] = useState("");
  const [state, setState] = useState<"loading" | "waiting" | "declined" | "error">("loading");
  const alive = useRef(true);
  async function start() {
    setState("loading"); setImg("");
    try {
      const [device, place] = await Promise.all([deviceName(), approxLocation()]);
      const ua = navigator.userAgent;
      const browser = /Edg\//.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "a browser";
      const { data, error } = await supabase.functions.invoke("qr-login", { body: { action: "start", device: `${browser} on ${device || "a computer"}`, place } });
      if (error || !data?.id) throw error || new Error("no code");
      setReq(data);
      const QRCode = (await import("qrcode")).default; // loaded only when this screen opens
      setImg(await QRCode.toDataURL(`${location.origin}/link/${data.id}`, { margin: 1, width: 260, errorCorrectionLevel: "M" }));
      setState("waiting");
    } catch { setState("error"); }
  }
  useEffect(() => { alive.current = true; start(); return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!req || state !== "waiting") return;
    const t = setInterval(async () => {
      const { data } = await supabase.functions.invoke("qr-login", { body: { action: "poll", id: req.id, secret: req.secret } });
      if (!alive.current || !data) return;
      if (data.status === "approved" && data.token_hash) {
        clearInterval(t);
        setSharedDevice(true);
        let { error } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: "magiclink" });
        if (error) ({ error } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: "email" }));
        if (error) { toast("Couldn't finish signing in. Try a new code.", "err"); start(); return; }
        toast("Signed in from your phone", "ok"); onDone();
      } else if (data.status === "declined") { clearInterval(t); setState("declined"); }
      else if (data.status === "expired") { clearInterval(t); start(); }
    }, 2000);
    return () => clearInterval(t);
  }, [req, state]);

  if (state === "loading") return <div className="qr-box"><Spinner label="Making your code" /></div>;
  if (state === "error") return <div className="qr-box stack center"><p className="muted">Couldn't make a sign-in code. Check your connection.</p><button className="btn" onClick={start}>Try again</button></div>;
  if (state === "declined") return <div className="qr-box stack center"><p><strong>Sign-in was cancelled on your phone.</strong></p><button className="btn primary" onClick={start}>Show a new code</button></div>;
  return (
    <div className="qr-box stack">
      <div className="qr-wrap"><img src={img} alt="Scan this code with your phone camera" width={220} height={220} /></div>
      <div className="qr-match"><small>On your phone, tap</small><b>{req?.match}</b></div>
      <ol className="qr-steps">
        <li>On your phone, open the camera and scan this code.</li>
        <li>Make sure you're signed in to Porthio on your phone.</li>
        <li>Tap <b>{req?.match}</b> to approve. This computer signs in straight away.</li>
      </ol>
      <small className="muted center">The code refreshes every 3 minutes. You'll be signed out here when you close the tab.</small>
    </div>
  );
}

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/chats";
}
