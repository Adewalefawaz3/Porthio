import { useEffect, useState, type ReactNode } from "react";
import { avatarColor, initials } from "../lib/util";
import { errText, rpc } from "../lib/supabase";

export function Avatar({ name, seed, size = 40 }: { name?: string | null; seed?: string | null; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: avatarColor(seed || name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <div className="spinner" role="status" aria-label={label}><span /></div>;
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="errorbox" role="alert">
      <p>{error}</p>
      {onRetry && <button className="btn sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Sheet({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-bg" onClick={onClose} />
      <div className={"sheet-card" + (wide ? " wide" : "")}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; badge?: number }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} className={value === i.id ? "on" : ""} onClick={() => onChange(i.id)}>
          {i.label}
          {!!i.badge && <span className="badge">{i.badge}</span>}
        </button>
      ))}
    </div>
  );
}

let pushToast: (t: { text: string; kind?: string }) => void = () => {};
export function toast(text: string, kind: "ok" | "err" | "info" = "info") { pushToast({ text, kind }); }
export function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string; kind?: string }[]>([]);
  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x.slice(-2), { id, ...t }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3800);
    };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => <div key={t.id} className={"toast " + (t.kind || "")}>{t.text}</div>)}
    </div>
  );
}

const REASONS = [
  ["spam", "Spam"], ["scam", "Scam or fraud"], ["harassment", "Harassment or bullying"], ["inappropriate", "Inappropriate content"], ["other", "Something else"],
] as const;
export function ReportSheet({ target, onClose }: { target: { type: "message" | "group" | "event"; id: string } | null; onClose: () => void }) {
  const [reason, setReason] = useState("spam");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!target) return;
    setBusy(true);
    try {
      await rpc("report_content", { _type: target.type, _target: target.id, _reason: reason, _note: note });
      toast("Thanks. The report was sent to the Porthio team.", "ok");
      onClose(); setNote("");
    } catch (e) { toast(errText(e), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={!!target} title="Report" onClose={onClose}>
      <p className="muted">Reports go to the Porthio team. The person is not told who reported them.</p>
      <div className="stack">
        {REASONS.map(([v, l]) => (
          <label key={v} className="radio"><input type="radio" name="reason" checked={reason === v} onChange={() => setReason(v)} /> {l}</label>
        ))}
      </div>
      <label className="field"><span>Details (optional)</span>
        <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="btn primary block" disabled={busy} onClick={send}>{busy ? "Sending..." : "Send report"}</button>
    </Sheet>
  );
}

const PATHS: Record<string, string> = {
  chat: "M4 5h16v11H8l-4 4z",
  calendar: "M4 6h16v14H4zM4 10h16M9 3v5M15 3v5",
  ticket: "M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3zM13 4v16",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6L6 18",
  back: "M15 5l-7 7 7 7",
  send: "M4 12l16-8-6 16-2-7z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  clip: "M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l7-7",
  info: "M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  play: "M8 5l11 7-11 7z",
  pause: "M8 5h3v14H8zM13 5h3v14h-3z",
  pin: "M9 4h6l-1 5 3 3H7l3-3zM12 15v6",
  flag: "M5 21V4h11l-2 4 2 4H5",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  copy: "M8 8h12v12H8zM4 16V4h12",
  share: "M12 4v12M7 9l5-5 5 5M5 14v6h14v-6",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10",
  bookmark: "M6 4h12v17l-6-4-6 4z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  check: "M5 12l5 5 9-10",
  megaphone: "M3 10v4h4l6 4V6L7 10zM16 9a4 4 0 0 1 0 6",
};
export function Icon({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] || ""} />
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden>
      <rect width="512" height="512" rx="116" fill="#F26A2C" />
      <path d="M172 92H340A84 84 0 0 1 424 176V268A84 84 0 0 1 340 352H228L140 424L150 344A84 84 0 0 1 88 268V176A84 84 0 0 1 172 92Z" fill="#fff" />
      <circle cx="256" cy="212" r="50" fill="none" stroke="#F26A2C" strokeWidth="28" />
      <path d="M206 162V318" fill="none" stroke="#F26A2C" strokeWidth="28" strokeLinecap="round" />
    </svg>
  );
}
