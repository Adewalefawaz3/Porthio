// Always-on listener (while signed in): rings for incoming group calls and shows
// notifications for new messages when you're not looking at that chat.
import { useEffect, useRef, useState } from "react";
import { livePaused, useLiveEpoch } from "../lib/live";
import { pushActive } from "../lib/push";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase, rpc } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { Avatar, Icon } from "./ui";
import { startRingtone, unlockAudio } from "../lib/ring";
import { show } from "../lib/notify";

type Call = { id: string; group_id: string; started_by: string; caller_name: string | null; group_name: string | null; created_at: string; ended_at: string | null };
type Banner = { gid: string; title: string; body: string };

let inCallGroup: string | null = null;
export const setInCallGroup = (g: string | null) => { inCallGroup = g; window.dispatchEvent(new CustomEvent("porthio:incall", { detail: g })); };

export default function CallCenter() {
  const { session } = useAuth();
  const me = session?.user.id;
  const nav = useNavigate();
  const loc = useLocation();
  const path = useRef(loc.pathname);
  path.current = loc.pathname;
  const [ring, setRing] = useState<Call | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const names = useRef(new Map<string, string>());
  const groups = useRef(new Map<string, string>());
  const stopRing = useRef<(() => void) | null>(null);

  useEffect(() => { unlockAudio(); }, []);

  // service worker asks us to open a chat (notification tapped while app is open)
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.data?.type === "open" && typeof e.data.url === "string") nav(e.data.url); };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [nav]);

  // stop ringing as soon as we join that call
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail && ring && (e as CustomEvent).detail === ring.group_id) dismiss(); };
    window.addEventListener("porthio:incall", h);
    return () => window.removeEventListener("porthio:incall", h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function dismiss() { stopRing.current?.(); stopRing.current = null; setRing(null); }
  const liveEpoch = useLiveEpoch();

  useEffect(() => {
    if (!me) return;
    rpc<{ id: string; name: string }[]>("my_groups").then((gs) => gs.forEach((g) => groups.current.set(g.id, g.name))).catch(() => {});
    let timer: number | undefined;

    async function senderName(u: string) {
      if (names.current.has(u)) return names.current.get(u)!;
      const { data } = await supabase.from("profiles").select("display_name").eq("id", u).maybeSingle();
      const n = (data as { display_name?: string } | null)?.display_name || "Someone";
      names.current.set(u, n); return n;
    }
    async function groupName(g: string) {
      if (!groups.current.has(g)) {
        const { data } = await supabase.from("groups").select("name").eq("id", g).maybeSingle();
        groups.current.set(g, (data as { name?: string } | null)?.name || "Porthio");
      }
      return groups.current.get(g)!;
    }

    const ch = supabase.channel("me:alerts")
      .on("postgres_changes", { event: "*", schema: "public", table: "group_calls" }, (p) => {
        const c = p.new as Call;
        if (!c?.id) return;
        if (c.ended_at) { setRing((r) => { if (r?.id === c.id) { stopRing.current?.(); stopRing.current = null; return null; } return r; }); return; }
        if (p.eventType !== "INSERT" || c.started_by === me || inCallGroup === c.group_id) return;
        if (Date.now() - new Date(c.created_at).getTime() > 45000) return;
        stopRing.current?.();
        setRing(c);
        // already on another call: show it quietly, no ringtone over the person you're talking to
        stopRing.current = inCallGroup ? null : startRingtone();
        if (!pushActive()) show(`📞 ${c.caller_name || "Someone"} is calling`, `Voice call in ${c.group_name || "your group"}. Tap to answer.`, `/g/${c.group_id}?call=1`, "call-" + c.id, { requireInteraction: true, renotify: true });
        clearTimeout(timer);
        timer = window.setTimeout(() => { stopRing.current?.(); stopRing.current = null; setRing((r) => (r?.id === c.id ? null : r)); }, 40000);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (p) => {
        const m = p.new as { id: number; group_id: string; user_id: string; kind: string; body: string | null; file_mime: string | null };
        if (!m?.id || m.user_id === me) return;
        const looking = !document.hidden && path.current === `/g/${m.group_id}`;
        if (looking) return;
        const [who, gname] = await Promise.all([senderName(m.user_id), groupName(m.group_id)]);
        const text = m.kind === "voice" ? "🎤 Voice note" : m.kind === "poll" ? "📊 Poll" : m.kind === "file" ? ((m.file_mime || "").startsWith("image/") ? "📷 Photo" : "📎 File") : m.kind === "announcement" ? "📣 " + (m.body || "") : m.body || "";
        if (document.hidden && !pushActive()) show(gname, `${who}: ${text}`.slice(0, 180), `/g/${m.group_id}`, "g-" + m.group_id, { renotify: true });
        else if (!path.current.startsWith("/g/")) { /* the chat list already shows it */ }
        else setBanner({ gid: m.group_id, title: gname, body: `${who}: ${text}` });
      })
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); if (!livePaused()) stopRing.current?.(); };
  }, [me, liveEpoch]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!banner) return; const t = setTimeout(() => setBanner(null), 4500); return () => clearTimeout(t); }, [banner]);

  if (!me || loc.pathname.startsWith("/ops-")) return null; // the admin console has its own interface
  return <>
    {banner && (
      <button className="msg-banner" onClick={() => { setBanner(null); nav(`/g/${banner.gid}`); }}>
        <Avatar name={banner.title} seed={banner.gid} size={36} />
        <span className="grow"><strong className="ellipsis">{banner.title}</strong><small className="ellipsis">{banner.body}</small></span>
      </button>
    )}
    {ring && (
      <div className="incoming" role="dialog" aria-label="Incoming call">
        <div className="in-card">
          <div className="in-ripple"><Avatar name={ring.group_name || "Call"} seed={ring.group_id} size={84} /></div>
          <strong className="in-title">{ring.group_name === "Private chat" ? ring.caller_name || "Private call" : ring.group_name || "Group call"}</strong>
          <small className="muted">{ring.caller_name || "Someone"} is calling · voice{inCallGroup ? " · you're on another call" : ""}</small>
          <div className="in-actions">
            <button className="in-btn decline" onClick={dismiss} aria-label="Decline"><Icon name="phone" size={26} /><small>Decline</small></button>
            <button className="in-btn accept" onClick={() => { const g = ring.group_id; dismiss(); nav(`/g/${g}?call=1`); }} aria-label="Answer"><Icon name="phone" size={26} /><small>Answer</small></button>
          </div>
        </div>
      </div>
    )}
  </>;
}
