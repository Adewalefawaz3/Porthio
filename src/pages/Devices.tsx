import { useCallback, useEffect, useState } from "react";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Icon, Sheet, Spinner, toast } from "../components/ui";
import { modelChoices, nameThisDevice, savedDeviceName } from "../lib/device";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { ago, dateTime } from "../lib/util";

type S = { id: string; created_at: string; last_active: string; user_agent: string | null; ip: string | null; is_current: boolean; shared: boolean; device_name: string | null; location: string | null };

/** Turns a browser "user agent" into something readable, e.g. "Chrome on Android". */
export function describeDevice(ua?: string | null) {
  const u = ua || "";
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X|Macintosh/.test(u) ? "Mac" : /CrOS/.test(u) ? "Chromebook" : /Linux/.test(u) ? "Linux" : "Unknown device";
  const br = /EdgA?\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /UCBrowser/.test(u) ? "UC Browser" : /Firefox|FxiOS/.test(u) ? "Firefox" : /CriOS|Chrome/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : u ? "Browser" : "";
  const phone = /iPhone|Android.*Mobile/.test(u);
  return { name: br ? `${br} on ${os}` : os, browser: br, os, icon: phone || /iPad|Android/.test(u) ? "phone" : "laptop" };
}

export default function Devices() {
  const { signOut } = useAuth();
  const [rows, setRows] = useState<S[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => rpc<S[]>("my_sessions").then(setRows).catch((e) => setError(errText(e))), []);
  useEffect(() => { load(); }, [load]);

  async function revoke(s: S) {
    if (s.is_current) { if (confirm("Sign out of this device?")) signOut(); return; }
    if (!confirm(`Sign out ${s.device_name || describeDevice(s.user_agent).name}? It will be signed out within the hour, sooner when it next connects.`)) return;
    setBusy(s.id);
    try { await rpc("revoke_session", { _id: s.id }); toast("Device signed out", "ok"); load(); } catch (e) { toast(errText(e), "err"); }
    setBusy(null);
  }
  async function others() {
    if (!confirm("Sign out every device except this one?")) return;
    setBusy("all");
    const { error } = await supabase.auth.signOut({ scope: "others" });
    toast(error ? errText(error) : "All other devices signed out", error ? "err" : "ok");
    setBusy(null); load();
  }
  const otherCount = (rows || []).filter((r) => !r.is_current).length;
  const [choices, setChoices] = useState<string[]>(modelChoices());
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  async function pick(name: string) {
    try { await nameThisDevice(name); setChoices([]); setRenaming(false); toast("Device name saved", "ok"); load(); }
    catch (e) { toast(errText(e), "err"); }
  }
  function openRename(cur: string) { setDraft(savedDeviceName() || cur.replace(" (or similar)", "")); setRenaming(true); }

  return (
    <Shell hideNav>
      <PageHead title="Signed-in devices" back="/me" />
      <div className="page narrow stack">
        <p className="muted">These are the browsers and devices signed in to your Porthio account. If you see one you don't recognise, sign it out and change your password.</p>
        {error && <ErrorBox error={error} onRetry={load} />}
        {!rows && !error && <Spinner />}
        {rows && rows.length === 0 && <Empty title="No active devices found" text="Pull to refresh, or sign in again." />}
        {rows && rows.length > 0 && <>
          {choices.length > 0 && (
            <div className="card model-pick">
              <strong>Which iPhone is this?</strong>
              <small className="muted">Websites can't read the exact model, and these phones have the same screen. Tap yours so it shows correctly.</small>
              <div className="chips wrap-chips">{choices.map((c) => <button key={c} className="chip" onClick={() => pick(c)}>{c}</button>)}</div>
            </div>
          )}
          <h3 className="dev-h">This device</h3>
          <div className="menu">
            {rows.filter((r) => r.is_current).map((s) => <Row key={s.id} s={s} busy={busy} onRevoke={revoke} onRename={openRename} />)}
            {otherCount > 0 && (
              <button className="menu-row dev-end" disabled={busy === "all"} onClick={others}>
                <span className="tile t-red"><Icon name="x" size={18} /></span>
                <span className="grow"><strong className="danger-text">Sign out all other devices</strong></span>
              </button>
            )}
          </div>
          {otherCount > 0 && <p className="muted small">Signs out every device except this one.</p>}
          {otherCount > 0 && <>
            <h3 className="dev-h">Other devices ({otherCount})</h3>
            <div className="menu">{rows.filter((r) => !r.is_current).map((s) => <Row key={s.id} s={s} busy={busy} onRevoke={revoke} />)}</div>
          </>}
        </>}
        <p className="muted small">Locations are approximate: they come from the internet connection, so they may show your network provider's city. IP addresses are partly hidden. An older sign-in shows only "Windows", "Android" and so on until that device opens Porthio again; you can rename a device from the device itself.</p>
        <Sheet open={renaming} title="Name this device" onClose={() => setRenaming(false)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); pick(draft); }}>
            <label className="field"><span>Device name</span><input value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. iPhone 12 Pro Max, HP EliteBook" autoFocus /></label>
            {modelChoices().length === 0 && /iPhone/.test(navigator.userAgent) && <small className="muted">Tip: type your exact model, e.g. iPhone 12 Pro Max.</small>}
            <button className="btn primary block">Save</button>
            {savedDeviceName() && <button type="button" className="btn ghost block" onClick={() => pick("")}>Use automatic name</button>}
          </form>
        </Sheet>
      </div>
    </Shell>
  );
}

function Row({ s, busy, onRevoke, onRename }: { s: S; busy: string | null; onRevoke: (s: S) => void; onRename?: (cur: string) => void }) {
  const d = describeDevice(s.user_agent);
  const title = s.device_name || (d.os === "Unknown device" ? d.name : d.os === "Windows" ? "Windows PC" : d.os === "Android" ? "Android phone" : d.os);
  const app = d.browser ? `Porthio Web · ${d.browser}` : "Porthio Web";
  const tile = /iPhone|iPad/.test(title) ? "t-blue" : /Android|Samsung|TECNO|Infinix|itel|Redmi|Xiaomi|OPPO|vivo|realme|Pixel/i.test(title) ? "t-green" : "t-gray";
  return (
    <div className="menu-row device-row">
      <span className={"tile dev-tile " + tile}><Icon name={d.icon} size={20} /></span>
      <span className="grow">
        <strong>{title}</strong>
        <small>{app}</small>
        <small className="muted">
          {[s.location, s.is_current ? "online now" : "active " + ago(s.last_active) + " ago"].filter(Boolean).join(" · ")}
        </small>
        <small className="muted">Signed in {dateTime(s.created_at)}{s.ip ? ` · IP ${s.ip}` : ""}</small>
        {s.shared && <span className="pill warn" style={{ marginTop: 4, alignSelf: "flex-start" }}>Shared computer</span>}
      </span>
      <span className="dev-actions">
        {s.is_current && onRename && <button className="btn sm ghost" onClick={() => onRename(title)}><Icon name="edit" size={14} /> Rename</button>}
        {!s.is_current && <button className="btn sm danger-outline" disabled={busy === s.id} onClick={() => onRevoke(s)}>{busy === s.id ? "…" : "Sign out"}</button>}
      </span>
    </div>
  );
}
