import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, toast } from "../components/ui";
import { PhotoPick, uploadSpacePhoto } from "../components/PhotoPick";
import { errText, rpc } from "../lib/supabase";

export default function NewGroup() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [mode, setMode] = useState<"approval" | "auto">("auto");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return toast("Give your group a name", "err");
    setBusy(true);
    try {
      const id = await rpc<string>("create_group", { _name: name.trim(), _description: desc.trim(), _join_mode: mode });
      if (photo) await uploadSpacePhoto("group", id, photo);
      toast("Group created. Invite people with your link.", "ok");
      nav(`/g/${id}?info=members`, { replace: true });
    } catch (err) { toast(errText(err), "err"); setBusy(false); }
  }

  return (
    <Shell hideNav>
      <PageHead title="New group" back="/chats" />
      <form className="page narrow stack new-group" onSubmit={create}>
        <div className="ng-hero">
          <PhotoPick name={name} blob={photo} onPick={setPhoto} />
          <input className="ng-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Group name" autoFocus aria-label="Group name" />
          {name.length > 60 && <small className="muted">{80 - name.length} characters left</small>}
        </div>

        <label className="field"><span>About <em className="opt-pill">Optional</em></span>
          <textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder="What's this group for?" />
        </label>

        <div className="field"><span>Who can join</span>
          <div className="seg-cards" role="radiogroup" aria-label="Who can join">
            <button type="button" role="radio" aria-checked={mode === "auto"} className={"mode-card" + (mode === "auto" ? " on" : "")} onClick={() => setMode("auto")}>
              <span className="tile t-green"><Icon name="link" size={20} /></span>
              <span className="grow"><strong>Anyone with the link</strong><small>They join straight away</small></span>
              <span className="radio-dot" />
            </button>
            <button type="button" role="radio" aria-checked={mode === "approval"} className={"mode-card" + (mode === "approval" ? " on" : "")} onClick={() => setMode("approval")}>
              <span className="tile t-orange"><Icon name="shield" size={20} /></span>
              <span className="grow"><strong>Only people you approve</strong><small>They send a request, an admin accepts it</small></span>
              <span className="radio-dot" />
            </button>
          </div>
        </div>

        <p className="ng-note"><Icon name="info" size={15} /> You can change this, add admins or turn off the link later in group settings.</p>
        <div className="wizard-bar">
          <button className="btn primary lg grow-btn" disabled={busy || name.trim().length < 2}>{busy ? "Creating…" : "Create group"}</button>
        </div>
      </form>
    </Shell>
  );
}
