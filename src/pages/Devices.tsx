import { useCallback, useEffect, useState } from "react";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Icon, Spinner, toast } from "../components/ui";
import { errText, rpc, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { ago, dateTime } from "../lib/util";

type S = { id: string; created_at: string; last_active: string; user_agent: string | null; ip: string | null; is_current: boolean; shared: boolean };

/** Turns a browser "user agent" into something readable, e.g. "Chrome on Android". */
export function describeDevice(ua?: string | null) {
  const u = ua || "";
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X|Macintosh/.test(u) ? "Mac" : /CrOS/.test(u) ? "Chromebook" : /Linux/.test(u) ? "Linux" : "Unknown device";
  const br = /EdgA?\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /UCBrowser/.test(u) ? "UC Browser" : /Firefox|FxiOS/.test(u) ? "Firefox" : /CriOS|Chrome/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : u ? "Browser" : "";
  const phone = /iPhone|Android.*Mobile/.test(u);
  return { name: br ? `${br} on ${os}` : os, icon: phone || /iPad|Android/.test(u) ? "phone" : "laptop" };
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
    if (!confirm(`Sign out ${describeDevice(s.user_agent).name}? It will be signed out within the hour, sooner when it next connects.`)) return;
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

  return (
    <Shell hideNav>
      <PageHead title="Signed-in devices" back="/me" />
      <div className="page narrow stack">
        <p className="muted">These are the browsers and devices signed in to your Porthio account. If you see one you don't recognise, sign it out and change your password.</p>
        {error && <ErrorBox error={error} onRetry={load} />}
        {!rows && !error && <Spinner />}
        {rows && rows.length === 0 && <Empty title="No active devices found" text="Pull to refresh, or sign in again." />}
        {rows && rows.length > 0 && (
          <div className="menu">
            {rows.map((s) => {
              const d = describeDevice(s.user_agent);
              return (
                <div key={s.id} className="menu-row device-row">
                  <span className={"tile " + (s.is_current ? "t-green" : s.shared ? "t-orange" : "t-gray")}><Icon name={d.icon} size={18} /></span>
                  <span className="grow">
                    <strong>{d.name}</strong>
                    <small className="muted">
                      {s.is_current ? "This device · active now" : `Active ${ago(s.last_active)} ago`}{s.ip ? ` · ${s.ip}` : ""}
                    </small>
                    <small className="muted">Signed in {dateTime(s.created_at)}</small>
                    <span className="row gap-xs" style={{ marginTop: 4 }}>
                      {s.is_current && <span className="pill accent">This device</span>}
                      {s.shared && <span className="pill warn">Shared computer</span>}
                    </span>
                  </span>
                  <button className={"btn sm " + (s.is_current ? "" : "danger")} disabled={busy === s.id} onClick={() => revoke(s)}>{s.is_current ? "Sign out" : busy === s.id ? "…" : "Sign out"}</button>
                </div>
              );
            })}
          </div>
        )}
        {otherCount > 0 && <button className="btn danger block" disabled={busy === "all"} onClick={others}>Sign out all other devices ({otherCount})</button>}
        <p className="muted small">IP addresses are partly hidden for privacy. Locations are approximate and may show your network provider's city.</p>
      </div>
    </Shell>
  );
}
