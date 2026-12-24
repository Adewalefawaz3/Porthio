import { useEffect, useState, type ReactNode } from "react";
import { avatarColor, initials } from "../lib/util";
import { avatarUrl, errText, rpc } from "../lib/supabase";

/** Round avatar: shows the uploaded photo when there is one, otherwise coloured initials. */
export function Avatar({ name, seed, size = 40, path }: { name?: string | null; seed?: string | null; size?: number; path?: string | null }) {
  const [broken, setBroken] = useState(false);
  const src = !broken ? avatarUrl(path, size > 64 ? 512 : 160) : null;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: src ? "var(--elev)" : avatarColor(seed || name) }} aria-hidden>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" width={size} height={size} onError={() => setBroken(true)} /> : initials(name)}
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
export function ReportSheet({ target, onClose }: { target: { type: "message" | "group" | "event" | "resource" | "idea"; id: string } | null; onClose: () => void }) {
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
      <label className="field"><span>Details <em className="opt-pill">Optional</em></span>
        <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="btn primary block" disabled={busy} onClick={send}>{busy ? "Sending..." : "Send report"}</button>
    </Sheet>
  );
}

const PATHS: Record<string, string> = {
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z",
  key: "M14.5 9.5a4 4 0 1 0-3.6 3.98L5 19.4V21h3v-2h2v-2h2l1.5-1.5M15 8.5h.01",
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
  map: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2",
  heart: "M12 20s-7.5-4.6-9.2-9.3C1.6 7.4 3.8 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.4 0 5.6 3.4 4.4 6.7C19.5 15.4 12 20 12 20z",
  sparkle: "M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  logout: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  feed: "M4 4h16v16H4zM4 12h16M9 8h.01",
  users: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.4M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
  chevron: "M9 6l6 6-6 6",
  laptop: "M5 6h14v10H5zM3 19h18",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z",
  menu: "M4 6h16M4 12h16M4 18h16",
  chart: "M5 20V10M12 20V4M19 20v-7",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  micoff: "M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.7M19 11a7 7 0 0 1-1.1 3.8M5 11a7 7 0 0 0 11.7 5.2M12 18v3",
  speaker: "M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12",
  edit: "M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16zM13.5 6.5l4 4",
  calendar2: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  refresh: "M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4",
  bell: "M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2.2 2.2 0 0 0 4 0",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z",
  reply: "M10 8L4 13l6 5M4 13h10a6 6 0 0 1 6 6",
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  eyeoff: "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
};
export function Icon({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] || ""} />
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return <img src="/logo-mark.png" width={size} height={size} alt="" aria-hidden className="logo-mark" />;
}

/** "Porthio" wordmark: dotless i with an orange dot, like the brand logo. */
export function Wordmark({ size = 22 }: { size?: number }) {
  return <span className="wordmark" style={{ fontSize: size }}>Porth<span className="wm-i">ı</span>o</span>;
}

export function Brand({ size = 30, tagline }: { size?: number; tagline?: boolean }) {
  return (
    <span className="brand-lockup">
      <Logo size={size} />
      <span className="brand-text"><Wordmark size={size * 0.72} />{tagline && <small className="tagline">Connect <i /> Discover <i /> Grow</small>}</span>
    </span>
  );
}
