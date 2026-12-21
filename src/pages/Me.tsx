import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Icon, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, isSharedDevice, supabase } from "../lib/supabase";
import { applyTheme } from "../lib/theme";

let deferredPrompt: any = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; });

export default function Me() {
  const { session, profile, isAdmin, refreshProfile, signOut } = useAuth();
  const [name, setName] = useState(profile?.display_name || "");
  const [school, setSchool] = useState(profile?.school || "");
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("gst_theme") || "light"; } catch { return "light"; } });
  const [pw, setPw] = useState({ old: "", next: "" });
  const [canInstall, setCanInstall] = useState(!!deferredPrompt);
  useEffect(() => { setName(profile?.display_name || ""); setSchool(profile?.school || ""); }, [profile]);
  useEffect(() => { const h = () => setCanInstall(true); window.addEventListener("beforeinstallprompt", h); return () => window.removeEventListener("beforeinstallprompt", h); }, []);
  const email = session?.user.email || "";
  const hasPassword = (session?.user.identities || []).some((i) => i.provider === "email");

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.from("profiles").update({ display_name: name.trim(), school: school.trim() || null }).eq("id", session!.user.id);
    setBusy(false);
    if (error) return toast(errText(error), "err");
    await refreshProfile(); toast("Profile saved", "ok");
  }
  function pickTheme(t: string) { setTheme(t); try { localStorage.setItem("gst_theme", t); } catch { /* ignore */ } applyTheme(t); }
  async function changePw(e: React.FormEvent) {
    e.preventDefault();
    if (pw.next.length < 8) return toast("New password must be at least 8 characters", "err");
    setBusy(true);
    const { error: e1 } = await supabase.auth.signInWithPassword({ email, password: pw.old });
    if (e1) { setBusy(false); return toast("Current password is wrong", "err"); }
    const { error } = await supabase.auth.updateUser({ password: pw.next });
    setBusy(false);
    if (error) return toast(errText(error), "err");
    setPw({ old: "", next: "" }); toast("Password changed", "ok");
  }

  return (
    <Shell>
      <PageHead title="Me" />
      <div className="page narrow stack">
        <div className="card row gap">
          <Avatar name={profile?.display_name} seed={session?.user.id} size={56} />
          <div className="grow"><strong>{profile?.display_name}</strong><small className="muted block">{email}</small>
            {isSharedDevice() && <span className="pill warn">Shared device: you'll be signed out automatically</span>}</div>
        </div>

        <form className="card stack" onSubmit={save}>
          <h3>Profile</h3>
          <label className="field"><span>Name people see</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
          <label className="field"><span>School (optional)</span><input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={80} placeholder="e.g. UNILAG" /></label>
          <button className="btn primary" disabled={busy}>Save</button>
        </form>

        <div className="card stack">
          <h3>Appearance</h3>
          <div className="seg">{["light", "dark"].map((t) => <button key={t} type="button" className={theme === t ? "on" : ""} onClick={() => pickTheme(t)}>{t === "light" ? "Light" : "Dark"}</button>)}</div>
          {canInstall && <button className="btn" onClick={async () => { deferredPrompt?.prompt(); await deferredPrompt?.userChoice; deferredPrompt = null; setCanInstall(false); }}>Install Porthio app</button>}
        </div>

        <div className="card stack">
          <h3>Events</h3>
          <Link className="list-row" to="/events?tab=mine"><Icon name="calendar" /> <span className="grow">Events I run</span></Link>
          <Link className="list-row" to="/events/new"><Icon name="plus" /> <span className="grow">Create an event</span></Link>
          {isAdmin && <Link className="list-row" to="/admin"><Icon name="shield" /> <span className="grow">Admin: reports</span></Link>}
        </div>

        {hasPassword && (
          <form className="card stack" onSubmit={changePw}>
            <h3>Change password</h3>
            <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} required /></label>
            <label className="field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
            <button className="btn" disabled={busy}>Change password</button>
          </form>
        )}

        <div className="card stack">
          <h3>Security</h3>
          <button className="btn" onClick={async () => { const { error } = await supabase.auth.signOut({ scope: "others" }); toast(error ? errText(error) : "Signed out of all other devices", error ? "err" : "ok"); }}>Sign out of other devices</button>
          <button className="btn danger" onClick={signOut}>Sign out</button>
        </div>
        <p className="muted small center">Porthio</p>
      </div>
    </Shell>
  );
}
