import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, toast } from "../components/ui";
import { PhotoPick, uploadSpacePhoto } from "../components/PhotoPick";
import { errText, rpc } from "../lib/supabase";

const KINDS = [
  { label: "Friends", icon: "users", name: "The squad", desc: "Plans, gist and memories." },
  { label: "Family", icon: "heart", name: "Family", desc: "Keeping everyone in the loop." },
  { label: "Work / team", icon: "file", name: "Project team", desc: "Updates, files and deadlines for the team." },
  { label: "Business", icon: "sparkle", name: "My customers", desc: "New stock, prices and orders." },
  { label: "Class / study", icon: "book", name: "CSC 200L", desc: "Updates, notes and test dates for our class." },
  { label: "Club / interest", icon: "star", name: "Book club", desc: "Meetings, events and chat." },
];

export default function NewGroup() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [kind, setKind] = useState(0);
  const [mode, setMode] = useState<"approval" | "auto">("approval");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const k = KINDS[kind];

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return toast("Give the group a name", "err");
    setBusy(true);
    try {
      const id = await rpc<string>("create_group", { _name: name, _description: desc, _join_mode: mode });
      if (photo) await uploadSpacePhoto("group", id, photo);
      toast("Group created! Share the invite link.", "ok");
      nav(`/g/${id}?info=members`, { replace: true });
    } catch (err) { toast(errText(err), "err"); setBusy(false); }
  }

  return (
    <Shell hideNav>
      <PageHead title="New group" back="/chats" />
      <form className="page narrow stack new-group" onSubmit={create}>
        <div className="ng-hero">
          <PhotoPick name={name || k.name} blob={photo} onPick={setPhoto} />
          <input className="ng-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={`Group name, e.g. ${k.name}`} autoFocus aria-label="Group name" />
          <small className="muted">{name.length}/80</small>
        </div>

        <div className="field"><span>What's it for?</span>
          <div className="chips scroll-chips">
            {KINDS.map((x, i) => (
              <button type="button" key={x.label} className={"chip" + (i === kind ? " on" : "")} onClick={() => setKind(i)}>
                <Icon name={x.icon} size={16} /> {x.label}
              </button>
            ))}
          </div>
        </div>

        <label className="field"><span>Description (optional)</span>
          <textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder={k.desc} />
        </label>

        <div className="field"><span>New members</span>
          <div className="stack">
            <button type="button" className={"mode-card" + (mode === "approval" ? " on" : "")} onClick={() => setMode("approval")} aria-pressed={mode === "approval"}>
              <span className="tile t-orange"><Icon name="shield" size={20} /></span>
              <span className="grow"><strong>Approve new members</strong><small>People who open your link send a request, and an admin approves them. Best for bigger or private groups.</small></span>
              <span className="radio-dot" />
            </button>
            <button type="button" className={"mode-card" + (mode === "auto" ? " on" : "")} onClick={() => setMode("auto")} aria-pressed={mode === "auto"}>
              <span className="tile t-green"><Icon name="link" size={20} /></span>
              <span className="grow"><strong>Auto-accept members</strong><small>Anyone with your link joins instantly. Good for friends and open groups.</small></span>
              <span className="radio-dot" />
            </button>
          </div>
        </div>

        <div className="ng-note"><Icon name="info" size={16} /> You'll be the group admin. You can add more admins, reset the link or pause new joins any time.</div>
        <div className="wizard-bar">
          <button className="btn primary lg grow-btn" disabled={busy || name.trim().length < 2}>{busy ? "Creating..." : "Create group"}</button>
        </div>
      </form>
    </Shell>
  );
}
