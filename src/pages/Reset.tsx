import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { errText, supabase } from "../lib/supabase";
import { Logo, toast } from "../components/ui";

export default function Reset() {
  const nav = useNavigate();
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setReady(!!data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setReady(!!s));
    return () => data.subscription.unsubscribe();
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast("Use at least 8 characters", "err");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast(errText(error), "err");
    toast("Password changed", "ok");
    nav("/chats", { replace: true });
  }
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand"><Logo size={44} /><h1>New password</h1></div>
        {!ready ? <p className="muted center">Open this page from the reset link in your email. If the link expired, request a new one from Sign in.</p> : (
          <form onSubmit={save} className="stack">
            <label className="field"><span>New password</span>
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} autoComplete="new-password" required />
            </label>
            <button className="btn primary block" disabled={busy}>{busy ? "Saving..." : "Save password"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
