import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Avatar, Spinner, toast } from "../components/ui";
import { errText, rpc } from "../lib/supabase";
import { useAuth } from "../lib/auth";

export function JoinCode() {
  const nav = useNavigate();
  const [code, setCode] = useState("");
  function go(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim().replace(/^.*\/j\//, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (c.length < 6) return toast("Enter the code or paste the link", "err");
    nav(`/j/${c}`);
  }
  return (
    <Shell hideNav>
      <PageHead title="Join a group" back="/chats" />
      <form className="page narrow stack" onSubmit={go}>
        <label className="field"><span>Invite link or code</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. K7PQ2XMA or the full link" autoCapitalize="characters" required />
        </label>
        <button className="btn primary block lg">Continue</button>
      </form>
    </Shell>
  );
}

export function JoinPreview() {
  const { code = "" } = useParams();
  const { session } = useAuth();
  const nav = useNavigate();
  const [g, setG] = useState<any>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    rpc<any[]>("invite_preview", { _code: code }).then((r) => setG(r?.[0] || null)).catch(() => setG(null));
  }, [code, session]);

  async function join() {
    setBusy(true);
    try {
      const r = await rpc<{ status: string; group_id: string }>("join_group", { _code: code });
      if (r.status === "member") nav(`/g/${r.group_id}`, { replace: true });
      else { toast("Request sent. The group will appear in your chats once an admin approves you.", "ok"); setG({ ...g, has_request: true }); }
    } catch (e) { toast(errText(e), "err"); }
    setBusy(false);
  }

  return (
    <Shell hideNav={!session}>
      <PageHead title="Group invite" back={session ? "/chats" : undefined} />
      <div className="page narrow">
        {g === undefined && <Spinner />}
        {g === null && <div className="card center"><h2>This invite is not valid</h2><p className="muted">The link may have been reset. Ask for a new one.</p><Link to="/" className="btn">Go home</Link></div>}
        {g && (
          <div className="card center invite">
            <Avatar name={g.name} seed={g.group_id} path={g.avatar_path} size={88} />
            <h2>{g.name}</h2>
            {g.description && <p>{g.description}</p>}
            <p className="muted">{g.member_count} {g.member_count === 1 ? "member" : "members"} · {g.join_mode === "auto" ? "Anyone with the link can join" : "An admin approves new members"}</p>
            {!session ? (
              <>
                <Link to={`/auth?mode=signup&next=/j/${code}`} className="btn primary block lg">Create account to join</Link>
                <Link to={`/auth?next=/j/${code}`} className="btn block">I have an account</Link>
              </>
            ) : g.is_member ? (
              <Link to={`/g/${g.group_id}`} className="btn primary block lg">Open group</Link>
            ) : g.has_request ? (
              <>
                <p className="notice">Request sent. The group will appear in your chats once an admin approves you.</p>
                <button className="btn block" onClick={async () => { await rpc("cancel_join_request", { _group: g.group_id }); setG({ ...g, has_request: false }); }}>Cancel request</button>
              </>
            ) : g.joining_paused ? (
              <p className="notice">This group has paused new joins. Try again later.</p>
            ) : (
              <button className="btn primary block lg" disabled={busy} onClick={join}>{busy ? "Joining..." : g.join_mode === "auto" ? "Join group" : "Request to join"}</button>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}
