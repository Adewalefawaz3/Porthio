import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { supabase } from "../lib/supabase";
import { ago } from "../lib/util";

/** Opened on your phone after scanning the QR on a computer's sign-in page. */
export default function LinkDevice() {
  const { id = "" } = useParams();
  const [info, setInfo] = useState<{ device: string | null; place: string | null; created_at: string; choices: number[] } | null>(null);
  const [state, setState] = useState<"loading" | "ask" | "done" | "declined" | "error">("loading");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(action: string, extra: Record<string, unknown> = {}) {
    const { data, error } = await supabase.functions.invoke("qr-login", { body: { action, id, ...extra } });
    if (error) { let m = ""; try { m = (await (error as any).context?.json())?.error; } catch { /* default */ } throw new Error(m || "Something went wrong. Try again."); }
    return data;
  }
  useEffect(() => {
    call("info").then((d) => { setInfo(d); setState("ask"); }).catch((e) => { setMsg(e.message); setState("error"); });
  }, [id]);

  async function approve(n: number) {
    setBusy(true);
    try { await call("approve", { match: n }); setState("done"); }
    catch (e) { setMsg((e as Error).message); setState("error"); }
    setBusy(false);
  }
  async function decline() {
    setBusy(true);
    try { await call("decline"); } catch { /* it expires anyway */ }
    setBusy(false); setState("declined"); toast("Sign-in cancelled");
  }

  return (
    <Shell hideNav>
      <PageHead title="Sign in on another device" back="/me" />
      <div className="page narrow stack link-page">
        {state === "loading" && <Spinner />}
        {state === "ask" && info && <>
          <div className="link-device card">
            <span className="tile t-blue"><Icon name="laptop" size={22} /></span>
            <span className="grow"><strong>{info.device || "A computer"}</strong><small className="muted">{[info.place, "asked " + ago(info.created_at) + " ago"].filter(Boolean).join(" · ")}</small></span>
          </div>
          <p>This signs <b>your Porthio account</b> in on that screen. Only continue if you're in front of it right now.</p>
          <p className="muted small">Never do this because someone sent you a code or asked you to. Porthio will never ask.</p>
          <h3 className="sec">Tap the number shown on the other screen</h3>
          <div className="link-choices">
            {info.choices.map((n) => <button key={n} className="link-num" disabled={busy} onClick={() => approve(n)}>{n}</button>)}
          </div>
          <button className="btn ghost block danger-text" disabled={busy} onClick={decline}>It's not me, cancel</button>
        </>}
        {state === "done" && <div className="center stack">
          <span className="done-tick"><Icon name="check" size={32} /></span>
          <h2>Signed in</h2>
          <p className="muted">The other screen is now signed in as you. It signs out when the tab closes or after 20 idle minutes. You can also sign it out any time from <Link to="/me/devices">Devices</Link>.</p>
          <Link className="btn primary" to="/chats">Back to chats</Link>
        </div>}
        {state === "declined" && <div className="center stack"><h2>Cancelled</h2><p className="muted">Nobody was signed in.</p><Link className="btn" to="/chats">Back to chats</Link></div>}
        {state === "error" && <div className="center stack"><h2>Can't sign in that device</h2><p className="muted">{msg}</p><Link className="btn" to="/chats">Back to chats</Link></div>}
      </div>
    </Shell>
  );
}
