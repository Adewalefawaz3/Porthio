import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Empty, ErrorBox, Spinner, Tabs, toast } from "../components/ui";
import { useAuth } from "../lib/auth";
import { errText, rpc } from "../lib/supabase";
import { ago } from "../lib/util";

type R = { id: string; target_type: "message" | "group" | "event"; target_id: string; reason: string; note: string | null; snapshot: any; status: string; reporter: string; created_at: string };

export default function Admin() {
  const { isAdmin } = useAuth();
  const [status, setStatus] = useState<"open" | "resolved" | "dismissed">("open");
  const [rows, setRows] = useState<R[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => { setRows(null); rpc<R[]>("admin_reports", { _status: status }).then(setRows).catch((e) => setError(errText(e))); }, [status]);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);
  if (!isAdmin) return <Shell><div className="page narrow center"><h2>Admins only</h2></div></Shell>;

  async function act(r: R, st: string, action = "none") {
    const label = { none: st === "dismissed" ? "Dismiss this report?" : "Mark as resolved?", delete_message: "Delete this message for everyone?", remove_group: "Remove the whole group?", cancel_event: "Cancel this event?" }[action];
    if (!confirm(label)) return;
    try { await rpc("resolve_report", { _id: r.id, _status: st, _action: action }); toast("Done", "ok"); load(); }
    catch (e) { toast(errText(e), "err"); }
  }
  const s = (r: R) => r.snapshot || {};
  return (
    <Shell>
      <PageHead title="Reports" back="/me" />
      <div className="page">
        <Tabs value={status} onChange={setStatus} items={[{ id: "open", label: "Open" }, { id: "resolved", label: "Resolved" }, { id: "dismissed", label: "Dismissed" }]} />
        {error && <ErrorBox error={error} onRetry={load} />}
        {!rows && !error && <Spinner />}
        {rows?.length === 0 && <Empty title="Nothing here" text="No reports in this list." />}
        <div className="stack">
          {rows?.map((r) => (
            <div className="card stack" key={r.id}>
              <div className="row between"><span className="pill warn">{r.target_type} · {r.reason}</span><small className="muted">{ago(r.created_at)} by {r.reporter}</small></div>
              {r.note && <p>"{r.note}"</p>}
              <div className="snapshot">
                {r.target_type === "message" && <><small className="muted">{s(r).sender} in {s(r).group}</small><p>{s(r).body || s(r).file_name || "(no text)"}</p></>}
                {r.target_type === "group" && <><strong>{s(r).name}</strong><small className="muted block">{s(r).members} members</small></>}
                {r.target_type === "event" && <><strong>{s(r).title}</strong> <Link className="link" to={`/e/${r.target_id}`}>Open</Link></>}
              </div>
              {r.status === "open" && (
                <div className="row gap wrap">
                  {r.target_type === "message" && <button className="btn sm danger" onClick={() => act(r, "resolved", "delete_message")}>Delete message</button>}
                  {(r.target_type === "group" || r.target_type === "message") && <button className="btn sm danger" onClick={() => act(r, "resolved", "remove_group")}>Remove group</button>}
                  {r.target_type === "event" && <button className="btn sm danger" onClick={() => act(r, "resolved", "cancel_event")}>Cancel event</button>}
                  <button className="btn sm" onClick={() => act(r, "resolved")}>Resolved</button>
                  <button className="btn sm ghost" onClick={() => act(r, "dismissed")}>Dismiss</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}
