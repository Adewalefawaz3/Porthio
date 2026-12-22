import { useEffect, useRef, useState } from "react";
import { squareAvatar } from "../lib/image";
import { Link, useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Icon, Sheet, Wordmark, toast } from "../components/ui";
import { dataSaver, setDataSaver } from "../lib/datasaver";
import { disableNotify, enableNotify, notifyState, type NotifyState } from "../lib/notify";
import { useAuth } from "../lib/auth";
import { errText, isSharedDevice, rpc, supabase } from "../lib/supabase";
import { applyTheme, getTheme } from "../lib/theme";

let deferredPrompt: any = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; });

export default function Me() {
  const nav = useNavigate();
  const { session, profile, refreshProfile, signOut } = useAuth();
  const [name, setName] = useState(profile?.display_name || "");
  const [school, setSchool] = useState(profile?.school || "");
  const [uname, setUname] = useState(profile?.username || "");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | "profile" | "password">(null);
  const photoRef = useRef<HTMLInputElement>(null);
  async function setPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f || !session) return;
    setBusy(true);
    try {
      const blob = await squareAvatar(f, 512);
      const path = `${session.user.id}/avatar-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (error) throw error;
      const { error: e2 } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", session.user.id);
      if (e2) throw e2;
      await refreshProfile(); toast("Profile photo updated", "ok");
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  const [theme, setTheme] = useState(getTheme);
  const [pw, setPw] = useState({ old: "", next: "" });
  const [canInstall, setCanInstall] = useState(!!deferredPrompt);
  useEffect(() => { setName(profile?.display_name || ""); setSchool(profile?.school || ""); setUname(profile?.username || ""); }, [profile]);
  useEffect(() => { const h = () => setCanInstall(true); window.addEventListener("beforeinstallprompt", h); return () => window.removeEventListener("beforeinstallprompt", h); }, []);
  const email = session?.user.email || "";
  const hasPassword = (session?.user.identities || []).some((i) => i.provider === "email");

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    if (uname.trim() && uname.trim() !== profile?.username) {
      try { await rpc("set_username", { _u: uname.trim() }); } catch (err) { setBusy(false); return toast(errText(err), "err"); }
    }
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
    setPw({ old: "", next: "" }); setSheet(null); toast("Password changed", "ok");
  }

  const [nst, setNst] = useState<NotifyState>(notifyState());
  const [saver, setSaver] = useState(dataSaver());
  async function toggleNotify() {
    if (nst === "on") { disableNotify(); setNst(notifyState()); return; }
    if (nst === "off") setNst(await enableNotify());
    else toast(nst === "blocked" ? "Notifications are blocked for this site in your browser settings" : nst === "install" ? "Add Porthio to your Home Screen first (Share → Add to Home Screen)" : "This browser doesn't support notifications");
  }

  const Row = ({ to, onClick, icon, tone, title, sub, right }: { to?: string; onClick?: () => void; icon: string; tone: string; title: string; sub?: string; right?: React.ReactNode }) => {
    const inner = <><span className={"tile " + tone}><Icon name={icon} size={18} /></span><span className="grow"><strong>{title}</strong>{sub && <small className="muted">{sub}</small>}</span>{right ?? <Icon name="chevron" size={16} />}</>;
    return to ? <Link to={to} className="menu-row">{inner}</Link> : <button type="button" className="menu-row" onClick={onClick}>{inner}</button>;
  };

  return (
    <Shell>
      <PageHead title="Profile" />
      <div className="page narrow stack">
        <div className="profile-card">
          <button className="pc-photo" onClick={() => photoRef.current?.click()} aria-label="Change profile photo" disabled={busy}>
            <Avatar name={profile?.display_name} seed={session?.user.id} path={profile?.avatar_path} size={72} />
            <span className="ip-cam">{busy ? "…" : <Icon name="camera" size={14} />}</span>
          </button>
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={setPhoto} />
          <div className="grow">
            <strong className="pc-name">{profile?.display_name}</strong>
            {profile?.username && <small className="pc-handle block">@{profile.username}</small>}
            <small className="muted block">{email}</small>
            {profile?.school && <small className="muted block">{profile.school}</small>}
          </div>
          <button className="btn sm" onClick={() => setSheet("profile")}>Edit</button>
        </div>
        {isSharedDevice() && <div className="notice">Shared device mode: you'll be signed out after 20 idle minutes or when you close the tab.</div>}

        <div className="menu">
          <small className="menu-label">Tickets and events</small>
          <Row to="/tickets" icon="ticket" tone="t-orange" title="My tickets" sub="Show the QR code at the gate" />
          <Row to="/events?tab=saved" icon="heart" tone="t-pink" title="Saved events" />
          <Row to="/events?tab=mine" icon="calendar" tone="t-blue" title="Events I'm hosting" sub="Sales, guests and check-in" />
          <Row to="/me/payouts" icon="ticket" tone="t-green" title="Payout account" sub="Where your ticket money goes" />
          <Row to="/promote" icon="sparkle" tone="t-purple" title="Promote and earn" sub={profile?.promo_code ? "Your code: " + profile.promo_code : "Share events with your code"} />
        </div>

        <div className="menu">
          <small className="menu-label">Settings</small>
          <Row onClick={toggleNotify} icon="bell" tone="t-red" title="Notifications"
            sub={nst === "on" ? "Messages and calls" : nst === "blocked" ? "Blocked by your browser. Allow it in site settings." : nst === "install" ? "Add Porthio to your Home Screen first" : nst === "unsupported" ? "Not supported in this browser" : "Off"}
            right={<span className={"switch" + (nst === "on" ? " on" : "")} aria-hidden="true"><i /></span>} />
          <Row onClick={() => pickTheme(theme === "dark" ? "light" : "dark")} icon="moon" tone="t-purple" title="Dark mode"
            right={<span className={"switch" + (theme === "dark" ? " on" : "")} aria-hidden><i /></span>} />
          <Row onClick={() => { setDataSaver(!saver); setSaver(!saver); }} icon="download" tone="t-green" title="Data saver" sub={saver ? "Photos load when you tap them" : "Photos load automatically"}
            right={<span className={"switch" + (saver ? " on" : "")} aria-hidden><i /></span>} />
          {canInstall && <Row onClick={async () => { deferredPrompt?.prompt(); await deferredPrompt?.userChoice; deferredPrompt = null; setCanInstall(false); }} icon="download" tone="t-teal" title="Install the app" sub="Add Porthio to your home screen" />}
        </div>

        <div className="menu">
          <small className="menu-label">Privacy and security</small>
          <Row to="/me/devices" icon="phone" tone="t-blue" title="Devices" sub="Where you're signed in" />
          {hasPassword && !isSharedDevice() && <Row onClick={() => setSheet("password")} icon="lock" tone="t-gray" title="Password" sub="Change your password" />}
        </div>

        <div className="menu">
          <small className="menu-label">Help</small>
          <Row to="/help" icon="info" tone="t-teal" title="Help and FAQ" />
          <Row to="/privacy" icon="shield" tone="t-gray" title="Privacy and terms" />
        </div>

        <button className="btn ghost block danger-text signout-btn" onClick={async () => { if (confirm("Sign out of Porthio on this device?")) { await signOut(); nav("/auth", { replace: true }); } }}>
          <Icon name="logout" size={18} /> Sign out
        </button>
        <p className="muted small center"><Wordmark size={15} /> · Connect · Discover · Grow</p>
      </div>

      <Sheet open={sheet === "profile"} title="Edit profile" onClose={() => setSheet(null)}>
        <form className="stack" onSubmit={async (e) => { await save(e); setSheet(null); }}>
          <label className="field"><span>Username</span><span className="un-wrap"><span className="un-at">@</span><input value={uname} onChange={(e) => setUname(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoCapitalize="none" spellCheck={false} required minLength={3} /></span></label>
          <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
          {profile?.avatar_path && <button type="button" className="link" onClick={async () => { await supabase.from("profiles").update({ avatar_path: null }).eq("id", session!.user.id); await refreshProfile(); toast("Photo removed"); }}>Remove profile photo</button>}
          <label className="field"><span>School, work or community <em className="muted">(optional)</em></span><input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={80} placeholder="e.g. University of Ilorin" /></label>
          <button className="btn primary block" disabled={busy}>Save changes</button>
        </form>
      </Sheet>
      <Sheet open={sheet === "password"} title="Change password" onClose={() => setSheet(null)}>
        <form className="stack" onSubmit={async (e) => { await changePw(e); }}>
          <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} required /></label>
          <label className="field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
          <button className="btn primary block" disabled={busy}>Change password</button>
        </form>
      </Sheet>
    </Shell>
  );
}
