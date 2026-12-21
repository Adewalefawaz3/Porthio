import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { toast } from "../components/ui";
import { errText, rpc } from "../lib/supabase";

export default function NewGroup() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [mode, setMode] = useState<"approval" | "auto">("approval");
  const [busy, setBusy] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await rpc<string>("create_group", { _name: name, _description: desc, _join_mode: mode });
      toast("Group created. Share the link to invite people.", "ok");
      nav(`/g/${id}?info=overview`, { replace: true });
    } catch (err) { toast(errText(err), "err"); setBusy(false); }
  }
  return (
    <Shell hideNav>
      <PageHead title="New group" back="/chats" />
      <form className="page narrow stack" onSubmit={create}>
        <label className="field"><span>Group name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. CSC 200L, Hall 3 Block B, Drama Club" required />
        </label>
        <label className="field"><span>Description (optional)</span>
          <textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder="What is this group for?" />
        </label>
        <fieldset className="choice">
          <legend>When someone opens your invite link</legend>
          <label className={"choice-card" + (mode === "approval" ? " on" : "")}>
            <input type="radio" name="mode" checked={mode === "approval"} onChange={() => setMode("approval")} />
            <span><strong>Ask me first</strong><small>They send a request and an admin approves it. Safer for class groups.</small></span>
          </label>
          <label className={"choice-card" + (mode === "auto" ? " on" : "")}>
            <input type="radio" name="mode" checked={mode === "auto"} onChange={() => setMode("auto")} />
            <span><strong>Let them in straight away</strong><small>Anyone with the link joins at once. You can change this later.</small></span>
          </label>
        </fieldset>
        <p className="muted small">You will be the admin. You can add other admins, reset the link or pause joining at any time.</p>
        <button className="btn primary block lg" disabled={busy}>{busy ? "Creating..." : "Create group"}</button>
      </form>
    </Shell>
  );
}
