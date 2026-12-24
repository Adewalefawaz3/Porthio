import { useEffect, useRef, useState } from "react";
import { squareAvatar } from "../lib/image";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Icon, Sheet, Wordmark, toast } from "../components/ui";
import { dataSaver, setDataSaver } from "../lib/datasaver";
import { disableNotify, enableNotify, notifyState, type NotifyState } from "../lib/notify";
import { useAuth } from "../lib/auth";
import { errText, isSharedDevice, rpc, supabase } from "../lib/supabase";
import { FACULTIES, SCHOOL_GROUPS, facultyOf } from "../lib/schools";
import { Picker } from "../components/Picker";
import { applyTheme, getTheme, type ThemePref } from "../lib/theme";
import { LINK_KINDS, cleanLink, linkList, type LinkKind, type Links } from "../lib/links";
import { shareOrCopy } from "../lib/util";
import { usePageMeta } from "../lib/seo";

let deferredPrompt: any = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; });

const BIO_MAX = 160;

export default function Me() {
  usePageMeta("Profile");
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { session, profile, refreshProfile, signOut } = useAuth();
  const [name, setName] = useState("");
  const [school, setSchool] = useState("");
  const [dept, setDept] = useState("");
  const [fac, setFac] = useState("");
  const [uname, setUname] = useState("");
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<Links>({});
  const [unameOk, setUnameOk] = useState<null | boolean>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | "profile" | "password" | "delete">(params.get("edit") ? "profile" : null);
  const photoRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setName(profile?.display_name || ""); setSchool(profile?.school || ""); setDept(profile?.department || ""); setFac(profile?.faculty || ""); setUname(profile?.username || "");
    setBio(profile?.bio || ""); setLinks((profile?.links as Links) || {});
  }
  useEffect(resetForm, [profile]);
  useEffect(() => { // live "is this username free?" check while editing
    const u = uname.trim();
    if (!u || u === profile?.username || !/^[a-z0-9_.]{3,20}$/.test(u)) { setUnameOk(null); return; }
    const t = setTimeout(() => rpc<boolean>("username_available", { _u: u }).then(setUnameOk).catch(() => setUnameOk(null)), 350);
    return () => clearTimeout(t);
  }, [uname, profile?.username]);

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
  const [theme, setTheme] = useState<ThemePref>(getTheme);
  const [pw, setPw] = useState({ old: "", next: "" });
  const [delText, setDelText] = useState("");
  const [canInstall, setCanInstall] = useState(!!deferredPrompt);
  useEffect(() => { const h = () => setCanInstall(true); window.addEventListener("beforeinstallprompt", h); return () => window.removeEventListener("beforeinstallprompt", h); }, []);
  const email = session?.user.email || "";
  const hasPassword = (session?.user.identities || []).some((i) => i.provider === "email");
  const viaGoogle = (session?.user.identities || []).some((i) => i.provider === "google");

  function closeSheet() { setSheet(null); if (params.get("edit")) setParams({}, { replace: true }); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const u = uname.trim();
    if (!/^[a-z0-9_.]{3,20}$/.test(u)) return toast("Usernames are 3 to 20 characters: letters, numbers, dots or underscores", "err");
    if (unameOk === false) return toast(`@${u} is taken. Try another one.`, "err");
    const clean: Links = {};
    for (const k of LINK_KINDS) {
      const raw = links[k.id] || "";
      if (!raw.trim()) continue;
      const v = cleanLink(k.id, raw);
      if (!v) return toast(`Check your ${k.label} link`, "err");
      clean[k.id] = v;
    }
    setBusy(true);
    try {
      if (u !== profile?.username) await rpc("set_username", { _u: u });
      const { error } = await supabase.from("profiles").update({ display_name: name.trim() || u, school: school.trim() || null, department: dept.trim() || null, faculty: (dept.trim() ? fac || facultyOf(dept) : "") || null, bio: bio.trim() || null, links: clean }).eq("id", session!.user.id);
      if (error) throw error;
      await refreshProfile(); toast("Profile saved", "ok"); closeSheet();
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  function pickTheme(t: ThemePref) { setTheme(t); try { localStorage.setItem("gst_theme", t); } catch { /* ignore */ } applyTheme(t); }
  async function changePw(e: React.FormEvent) {
    e.preventDefault();
    if (pw.next.length < 8) return toast("Use at least 8 characters for your new password", "err");
    setBusy(true);
    if (hasPassword) {
      const { error: e1 } = await supabase.auth.signInWithPassword({ email, password: pw.old });
      if (e1) { setBusy(false); return toast("Your current password isn't right", "err"); }
    }
    const { error } = await supabase.auth.updateUser({ password: pw.next });
    setBusy(false);
    if (error) return toast(errText(error), "err");
    setPw({ old: "", next: "" }); setSheet(null);
    toast(hasPassword ? "Password changed" : "Password set. You can now also sign in with your email.", "ok");
    if (!hasPassword) supabase.auth.refreshSession();
  }
  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (delText.trim().toUpperCase() !== "DELETE") return toast("Type DELETE to confirm", "err");
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("delete-account", { body: { confirm: "DELETE" } });
    setBusy(false);
    if (error || !data?.ok) {
      let msg = data?.error;
      try { msg = msg || (await (error as any)?.context?.json())?.error; } catch { /* keep default */ }
      return toast(msg || "Couldn't delete your account. Try again.", "err");
    }
    await signOut(); toast("Your account was deleted. Goodbye for now.", "ok"); nav("/", { replace: true });
  }

  const [nst, setNst] = useState<NotifyState>(notifyState());
  const [saver, setSaver] = useState(dataSaver());
  async function toggleNotify() {
    if (nst === "on") { disableNotify(); setNst(notifyState()); return; }
    if (nst === "off") setNst(await enableNotify());
    else toast(nst === "blocked" ? "Notifications are blocked for this site. Allow them in your browser's site settings." : nst === "install" ? "Add Porthio to your Home Screen first (Share → Add to Home Screen)" : "This browser doesn't support notifications");
  }
  const profileLink = profile?.username ? `${location.origin}/u/${profile.username}` : "";
  const shown = linkList(profile?.links as Links);

  const Row = ({ to, href, onClick, icon, tone, title, sub, right, danger }: { to?: string; href?: string; onClick?: () => void; icon: string; tone: string; title: string; sub?: string; right?: React.ReactNode; danger?: boolean }) => {
    const inner = <><span className={"tile " + tone}><Icon name={icon} size={18} /></span><span className="grow"><strong className={danger ? "danger-text" : undefined}>{title}</strong>{sub && <small className="muted">{sub}</small>}</span>{right ?? <Icon name="chevron" size={16} />}</>;
    if (href) return <a href={href} className="menu-row">{inner}</a>;
    return to ? <Link to={to} className="menu-row">{inner}</Link> : <button type="button" className="menu-row" onClick={onClick}>{inner}</button>;
  };

  return (
    <Shell>
      <PageHead title="Profile" />
      <div className="page narrow stack">
        <div className="profile-card pc-col">
          <div className="row gap">
            <button className="pc-photo" onClick={() => photoRef.current?.click()} aria-label="Change profile photo" disabled={busy}>
              <Avatar name={profile?.display_name} seed={session?.user.id} path={profile?.avatar_path} size={72} />
              <span className="ip-cam">{busy ? "…" : <Icon name="camera" size={14} />}</span>
            </button>
            <input ref={photoRef} type="file" accept="image/*" hidden onChange={setPhoto} />
            <div className="grow">
              <strong className="pc-name">{profile?.display_name}</strong>
              {profile?.username && <small className="pc-handle block">@{profile.username}</small>}
              <small className="muted block">{email}</small>
            </div>
          </div>
          {profile?.bio ? <p className="pc-bio">{profile.bio}</p> : <button className="pc-add" onClick={() => setSheet("profile")}><Icon name="plus" size={14} /> Add a short bio so people know who you are</button>}
          {(profile?.school || shown.length > 0) && (
            <div className="pp-links left">
              {profile?.school && <span className="chip"><Icon name="book" size={14} /> {profile.school}{profile.department ? " · " + profile.department : ""}</span>}
              {shown.map((l) => <a key={l.id} className="chip" href={l.href} target="_blank" rel="noopener noreferrer"><Icon name={l.id === "website" ? "globe" : "link"} size={14} /> {l.id === "website" ? l.value.replace(/\/.*$/, "") : l.label}</a>)}
            </div>
          )}
          <div className="pc-actions">
            <button className="btn sm" onClick={() => setSheet("profile")}><Icon name="edit" size={15} /> Edit profile</button>
            {profile?.username && <Link className="btn sm" to={`/u/${profile.username}`}><Icon name="eye" size={15} /> View</Link>}
            {profileLink && <button className="btn sm" onClick={async () => { if ((await shareOrCopy(`${profile?.display_name} on Porthio`, profileLink)) === "copied") toast("Profile link copied"); }}><Icon name="share" size={15} /> Share</button>}
          </div>
        </div>
        {isSharedDevice() && <div className="notice">Shared device mode: you'll be signed out after 20 idle minutes or when you close the tab.</div>}

        <div className="menu">
          <small className="menu-label">Tickets and events</small>
          <Row to="/tickets" icon="ticket" tone="t-orange" title="My tickets" sub="Your QR passes for the gate" />
          <Row to="/events?tab=saved" icon="heart" tone="t-pink" title="Saved events" sub="Events you tapped the heart on" />
          <Row to="/events?tab=mine" icon="calendar" tone="t-blue" title="Events I'm hosting" sub="Sales, guests, team and check-in" />
          <Row to="/me/payouts" icon="ticket" tone="t-green" title="Payout account" sub="The bank account your ticket money goes to" />
          <Row to="/promote" icon="sparkle" tone="t-purple" title="Promote and earn" sub={profile?.promo_code ? "Your code: " + profile.promo_code : "Share events with your own link"} />
        </div>

        <div className="menu">
          <small className="menu-label">Settings</small>
          <Row onClick={toggleNotify} icon="bell" tone="t-red" title="Notifications"
            sub={nst === "on" ? "On for messages and calls" : nst === "blocked" ? "Blocked by your browser. Allow them in site settings." : nst === "install" ? "Add Porthio to your Home Screen first" : nst === "unsupported" ? "Not supported in this browser" : "Off"}
            right={<span className={"switch" + (nst === "on" ? " on" : "")} aria-hidden="true"><i /></span>} />
          <div className="menu-row">
            <span className="tile t-purple"><Icon name="moon" size={18} /></span>
            <span className="grow"><strong>Appearance</strong></span>
            <span className="seg" role="radiogroup" aria-label="Appearance">
              {(["system", "dark", "light"] as ThemePref[]).map((t) => <button key={t} type="button" role="radio" aria-checked={theme === t} className={theme === t ? "on" : ""} onClick={() => pickTheme(t)}>{t === "system" ? "Auto" : t === "dark" ? "Dark" : "Light"}</button>)}
            </span>
          </div>
          <Row onClick={() => { setDataSaver(!saver); setSaver(!saver); }} icon="download" tone="t-green" title="Data saver" sub={saver ? "Photos load only when you tap them" : "Photos load automatically"}
            right={<span className={"switch" + (saver ? " on" : "")} aria-hidden><i /></span>} />
          {canInstall && <Row onClick={async () => { deferredPrompt?.prompt(); await deferredPrompt?.userChoice; deferredPrompt = null; setCanInstall(false); }} icon="download" tone="t-teal" title="Install the app" sub="Add Porthio to your home screen" />}
        </div>

        <div className="menu">
          <small className="menu-label">Privacy and security</small>
          <DmPolicyRow />
          <Row to="/me/devices" icon="phone" tone="t-blue" title="Devices" sub="Where you're signed in" />
          {!isSharedDevice() && <Row onClick={() => setSheet("password")} icon="lock" tone="t-gray" title={hasPassword ? "Password" : "Set a password"} sub={hasPassword ? "Change your password" : viaGoogle ? "You sign in with Google. Add a password to also sign in with email." : "Add a password to your account"} />}
          {!isSharedDevice() && <Row onClick={() => { setDelText(""); setSheet("delete"); }} icon="trash" tone="t-red" title="Delete account" sub="Remove your profile and leave everything" danger />}
        </div>

        <div className="menu">
          <small className="menu-label">Help</small>
          <Row to="/help" icon="info" tone="t-teal" title="Help and FAQ" />
          <Row href="mailto:support@porthio.com" icon="chat" tone="t-orange" title="Contact support" sub="support@porthio.com" />
          <Row to="/privacy" icon="shield" tone="t-gray" title="Privacy and terms" />
        </div>

        <button className="btn ghost block danger-text signout-btn" onClick={async () => { if (confirm("Sign out of Porthio on this device?")) { await signOut(); nav("/auth", { replace: true }); } }}>
          <Icon name="logout" size={18} /> Sign out
        </button>
        <p className="muted small center"><Wordmark size={15} /> · Connect · Discover · Grow</p>
      </div>

      <Sheet open={sheet === "profile"} title="Edit profile" onClose={() => { resetForm(); closeSheet(); }}>
        <form className="stack" onSubmit={save}>
          <div className="ep-photo">
            <Avatar name={name || profile?.display_name} seed={session?.user.id} path={profile?.avatar_path} size={64} />
            <div className="row gap">
              <button type="button" className="btn sm" onClick={() => photoRef.current?.click()} disabled={busy}><Icon name="camera" size={15} /> {profile?.avatar_path ? "Change photo" : "Add photo"}</button>
              {profile?.avatar_path && <button type="button" className="link" onClick={async () => { await supabase.from("profiles").update({ avatar_path: null }).eq("id", session!.user.id); await refreshProfile(); toast("Photo removed"); }}>Remove</button>}
            </div>
          </div>
          <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required placeholder="How you appear in chats" /></label>
          <label className="field"><span>Username</span>
            <span className="un-wrap"><span className="un-at">@</span><input value={uname} onChange={(e) => setUname(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoCapitalize="none" spellCheck={false} required minLength={3} /></span>
            <small className={unameOk === false ? "danger-text" : unameOk ? "ok-text" : "muted"}>
              {unameOk === false ? `@${uname} is taken. Try another one.` : unameOk ? `@${uname} is available` : `Your link: porthio.com/u/${uname || "username"}`}
            </small>
          </label>
          <label className="field"><span>Bio <em className="opt-pill">Optional</em></span>
            <textarea value={bio} onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX))} rows={3} placeholder="e.g. 300L Computer Science · Event host · Loves football" />
            <small className="muted right">{bio.length}/{BIO_MAX}</small>
          </label>
          <Picker label="School, work or community (optional)" title="Choose your school" value={school} onChange={setSchool} groups={SCHOOL_GROUPS} placeholder="e.g. University of Ilorin" hint="Not a student? Type your workplace or community and use it." />
          <Picker label="Department (optional)" title="Choose your department" value={dept} onChange={(d) => { setDept(d); const f = facultyOf(d); if (f) setFac(f); }} groups={FACULTIES.map((f) => ({ label: f.name, items: f.departments }))} placeholder="Choose your department" />
          <fieldset className="field ep-links">
            <legend>Links <em className="opt-pill">Optional</em></legend>
            {LINK_KINDS.map((k) => (
              <label key={k.id} className="ep-link"><span>{k.label}</span>
                <input value={links[k.id] || ""} onChange={(e) => setLinks({ ...links, [k.id as LinkKind]: e.target.value })} placeholder={k.placeholder} autoCapitalize="none" spellCheck={false} inputMode={k.id === "website" ? "url" : "text"} /></label>
            ))}
            <small className="muted">Paste a link or just the username. Links show on your public profile.</small>
          </fieldset>
          <button className="btn primary block" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      </Sheet>
      <Sheet open={sheet === "password"} title={hasPassword ? "Change password" : "Set a password"} onClose={() => setSheet(null)}>
        <form className="stack" onSubmit={changePw}>
          {!hasPassword && <p className="muted small">After this you can sign in with {email} and this password, as well as with Google.</p>}
          {hasPassword && <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} required /></label>}
          <label className="field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required placeholder="At least 8 characters" /></label>
          <button className="btn primary block" disabled={busy}>{hasPassword ? "Change password" : "Set password"}</button>
        </form>
      </Sheet>
      <Sheet open={sheet === "delete"} title="Delete your account?" onClose={() => setSheet(null)}>
        <form className="stack" onSubmit={deleteAccount}>
          <p>This can't be undone. When you delete your account:</p>
          <ul className="del-list">
            <li>Your name, photo, username, bio and links are removed.</li>
            <li>You leave every group and community. If you own one, the next admin takes over.</li>
            <li>Messages you sent stay in the chats, shown as "Deleted user".</li>
            <li>You lose access to your tickets, and upcoming events you host are cancelled.</li>
          </ul>
          <p className="muted small">If you're hosting an upcoming event that has sold tickets, cancel it first so guests are told.</p>
          <label className="field"><span>Type DELETE to confirm</span><input value={delText} onChange={(e) => setDelText(e.target.value)} autoCapitalize="characters" autoComplete="off" /></label>
          <button className="btn danger block" disabled={busy || delText.trim().toUpperCase() !== "DELETE"}>{busy ? "Deleting…" : "Delete my account"}</button>
        </form>
      </Sheet>
    </Shell>
  );
}

/** Who can start a private chat with me. */
function DmPolicyRow() {
  const { session, profile, refreshProfile } = useAuth();
  const v = profile?.dm_policy || "everyone";
  async function pick(next: "everyone" | "shared" | "nobody") {
    if (!session || next === v) return;
    const { error } = await supabase.from("profiles").update({ dm_policy: next }).eq("id", session.user.id);
    if (error) toast(errText(error), "err"); else { refreshProfile(); toast("Saved", "ok"); }
  }
  return (
    <div className="menu-row wrap-row">
      <span className="tile t-green"><Icon name="chat" size={18} /></span>
      <span className="grow"><strong>Private messages</strong><small className="muted">Who can start a private chat with you</small></span>
      <span className="seg" role="radiogroup" aria-label="Who can message you privately">
        {([["everyone", "Anyone"], ["shared", "My groups"], ["nobody", "No one"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={v === k} className={v === k ? "on" : ""} onClick={() => pick(k)}>{l}</button>
        ))}
      </span>
    </div>
  );
}
