import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLiveEpoch } from "../../lib/live";
import { pushMessage } from "../../lib/push";
import { Avatar, Icon, ReportSheet, Sheet, toast } from "../ui";
import { NewPoll, PollCard, usePolls } from "./PollKit";
import { EmojiPanel } from "./EmojiPanel";
import { QUICK_REACTIONS } from "../../lib/emoji";
import { dataSaver } from "../../lib/datasaver";
import { shrinkImage } from "../../lib/image";
import { errText, rpc, signedUrl, supabase } from "../../lib/supabase";
import { avatarColor, fileSize, mmss, safeName, timeOnly, dayLabel, uid } from "../../lib/util";
import type { Ctx, Msg } from "./types";

type Pending = { client_id: string; kind: Msg["kind"]; body?: string; blob?: Blob; name?: string; mime?: string; duration?: number; failed?: string; reply_to?: number };
type Reacts = Record<number, Record<string, string>>; // message id -> user id -> emoji
const PAGE = 50;
const MAX_FILE = 10 * 1024 * 1024;

export default function Chat({ ctx }: { ctx: Ctx }) {
  const { group, me, isAdmin, members, reloadMembers } = ctx;
  const gid = group.id;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(true);
  const [live, setLive] = useState(false);
  const [text, setText] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [sel, setSel] = useState<Msg | null>(null);
  const [reacts, setReacts] = useState<Reacts>({});
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [extra, setExtra] = useState<Record<number, Msg>>({});
  const [flash, setFlash] = useState<number | null>(null);
  const [fullPicker, setFullPicker] = useState(false);
  const [report, setReport] = useState<{ type: "message"; id: string } | null>(null);
  const [reads, setReads] = useState<Record<number, number>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const photoRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const [attach, setAttach] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const pollKit = usePolls(gid);
  const seenAnn = useRef(new Set<number>());
  // @usernames of members, for mention suggestions
  const [handles, setHandles] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const ids = [...members.keys()];
    if (!ids.length) return;
    supabase.from("profiles").select("id, username").in("id", ids.slice(0, 500)).then(({ data }) => setHandles(new Map((data || []).filter((p: any) => p.username).map((p: any) => [p.id, p.username]))));
  }, [members]);
  const people = useMemo(() => [...members.values()].filter((m) => m.user_id !== me && handles.get(m.user_id)).map((m) => ({ id: m.user_id, name: m.display_name, username: handles.get(m.user_id)!, avatar: m.avatar_path || null })), [members, handles, me]);
  // "Seen by" in small groups and private chats
  const [seen, setSeen] = useState<Map<string, number>>(new Map());
  const small = members.size > 1 && members.size <= 30;
  useEffect(() => {
    if (!small) return;
    const get = () => { if (!document.hidden) rpc<{ user_id: string; last_read_id: number }[]>("group_reads", { _group: gid }).then((r) => setSeen(new Map(r.map((x) => [x.user_id, Number(x.last_read_id)])))).catch(() => {}); };
    get(); const t = setInterval(get, 20000);
    return () => clearInterval(t);
  }, [gid, small]);

  const canPost = group.posting === "everyone" || isAdmin;
  const add = useCallback((items: Msg[]) => {
    setMsgs((cur) => {
      const map = new Map(cur.map((m) => [m.id, m]));
      items.forEach((m) => map.set(m.id, m));
      return [...map.values()].sort((a, b) => a.id - b.id);
    });
    const ids = new Set(items.map((m) => m.client_id));
    setPending((p) => p.filter((x) => !ids.has(x.client_id)));
    if (items.some((m) => !members.has(m.user_id))) reloadMembers();
  }, [members, reloadMembers]);

  const loadReacts = useCallback(async (ids: number[]) => {
    if (!ids.length) return;
    const { data } = await supabase.from("message_reactions").select("message_id,user_id,emoji").in("message_id", ids);
    setReacts((cur) => {
      const next = { ...cur };
      ids.forEach((i) => { if (!next[i]) next[i] = {}; });
      (data || []).forEach((r: any) => { next[r.message_id] = { ...next[r.message_id], [r.user_id]: r.emoji }; });
      return next;
    });
  }, []);

  const loadLatest = useCallback(async () => {
    const { data, error } = await supabase.from("messages").select("*").eq("group_id", gid).order("id", { ascending: false }).limit(PAGE);
    if (error) return toast(errText(error), "err");
    add((data as Msg[]).reverse());
    loadReacts((data as Msg[]).map((m) => m.id));
    setMore((data || []).length === PAGE);
    setLoaded(true);
  }, [gid, add, loadReacts]);

  const liveEpoch = useLiveEpoch();
  const shownGid = useRef("");
  useEffect(() => {
    if (shownGid.current !== gid) { shownGid.current = gid; setMsgs([]); setLoaded(false); setReacts({}); setReplyTo(null); setExtra({}); }
    loadLatest(); // also catches up after the live connection comes back
    let first = true;
    const ch = supabase.channel(`g:${gid}:msgs`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `group_id=eq.${gid}` }, (p) => {
        if (p.new && (p.new as Msg).id) add([p.new as Msg]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions", filter: `group_id=eq.${gid}` }, (p) => {
        const r = p.new as { message_id?: number; user_id?: string; emoji?: string | null };
        if (r?.message_id && r.user_id) setReacts((cur) => ({ ...cur, [r.message_id!]: { ...cur[r.message_id!], [r.user_id!]: r.emoji || "" } }));
      })
      .subscribe((s) => {
        setLive(s === "SUBSCRIBED");
        if (s === "SUBSCRIBED") { if (!first) loadLatest(); first = false; }
      });
    return () => { supabase.removeChannel(ch); };
  }, [gid, liveEpoch]); // eslint-disable-line react-hooks/exhaustive-deps

  // mark as read + announcement receipts
  const newest = msgs.length ? msgs[msgs.length - 1].id : 0;
  useEffect(() => {
    if (!newest || document.hidden) return;
    const t = setTimeout(() => { rpc("mark_read", { _group: gid, _last_id: newest }).catch(() => {}); }, 600);
    if (small) setTimeout(() => rpc<{ user_id: string; last_read_id: number }[]>("group_reads", { _group: gid }).then((r) => setSeen(new Map(r.map((x) => [x.user_id, Number(x.last_read_id)])))).catch(() => {}), 1200);
    const ann = msgs.filter((m) => m.kind === "announcement" && m.user_id !== me && !m.deleted_at && !seenAnn.current.has(m.id)).map((m) => m.id);
    if (ann.length) { ann.forEach((i) => seenAnn.current.add(i)); rpc("mark_announcements_read", { _ids: ann }).catch(() => ann.forEach((i) => seenAnn.current.delete(i))); }
    return () => clearTimeout(t);
  }, [newest, gid, me, msgs]);
  useEffect(() => {
    if (!isAdmin) return;
    rpc<{ message_id: number; reads: number }[]>("announcement_read_counts", { _group: gid })
      .then((r) => setReads(Object.fromEntries(r.map((x) => [x.message_id, x.reads])))).catch(() => {});
  }, [isAdmin, gid, newest]);

  // replies to older messages: fetch the original so the quote can show it
  useEffect(() => {
    const have = new Set(msgs.map((m) => m.id));
    const missing = [...new Set(msgs.map((m) => m.reply_to).filter((x): x is number => !!x && !have.has(x) && !extra[x]))];
    if (!missing.length) return;
    supabase.from("messages").select("*").in("id", missing.slice(0, 50)).then(({ data }) => {
      if (data?.length) setExtra((cur) => ({ ...cur, ...Object.fromEntries((data as Msg[]).map((m) => [m.id, m])) }));
    });
  }, [msgs]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep scrolled to bottom when new messages arrive
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs.length, pending.length, loaded]);
  function onScroll() {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  async function loadEarlier() {
    if (!msgs.length) return;
    const el = listRef.current; const h = el?.scrollHeight || 0;
    const { data } = await supabase.from("messages").select("*").eq("group_id", gid).lt("id", msgs[0].id).order("id", { ascending: false }).limit(PAGE);
    stick.current = false;
    add(((data || []) as Msg[]).reverse());
    loadReacts(((data || []) as Msg[]).map((m) => m.id));
    setMore((data || []).length === PAGE);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h; });
  }

  async function deliver(p: Pending) {
    setPending((x) => x.map((i) => (i.client_id === p.client_id ? { ...i, failed: undefined } : i)));
    let path: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (p.blob && !path) {
          const target = `${gid}/${p.client_id}/${safeName(p.name || "file")}`;
          const { error } = await supabase.storage.from("group-files").upload(target, p.blob, { contentType: p.mime, upsert: false });
          if (error && !/exists/i.test(error.message)) throw new Error(/mime|type/i.test(error.message) ? "That file type is not allowed" : error.message);
          path = target;
        }
        const m = await rpc<Msg>("send_message", {
          _group: gid, _client_id: p.client_id, _kind: p.kind, _body: p.body ?? null, _file_path: path,
          _file_name: p.name ?? null, _file_mime: p.mime ?? null, _file_size: p.blob?.size ?? null, _duration_ms: p.duration ?? null, _reply_to: p.reply_to ?? null,
        }, p.blob ? 30000 : 15000);
        stick.current = true;
        add([m]);
        if (m?.id) pushMessage(m.id); // alert members whose Porthio is closed
        return;
      } catch (e) {
        const msg = errText(e);
        const retryable = /connection|fetch|network/i.test(msg);
        if (!retryable || attempt === 2) { setPending((x) => x.map((i) => (i.client_id === p.client_id ? { ...i, failed: msg } : i))); return; }
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
  }
  function queue(p: Pending) { stick.current = true; setPending((x) => [...x, p]); deliver(p); }

  function sendText(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText("");
    queue({ client_id: uid(), kind: announce ? "announcement" : "text", body, reply_to: replyTo?.id });
    setAnnounce(false); setReplyTo(null);
  }
  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files || [])].slice(0, 10);
    e.target.value = "";
    for (const f0 of files) {
      let f: Blob = f0; let name = f0.name; let mime = f0.type || "application/octet-stream";
      // photos are shrunk before sending: faster on slow networks, same look on a phone screen
      if (/^image\/(jpeg|png|webp)$/.test(mime) && f0.size > 300 * 1024) {
        try { f = await shrinkImage(f0, 1600, 0.8); mime = "image/jpeg"; name = name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg"; } catch { /* send original */ }
      }
      if (f.size > MAX_FILE) { toast(`${name} is over 10 MB`, "err"); continue; }
      queue({ client_id: uid(), kind: "file", blob: f, name, mime });
    }
  }

  async function react(m: Msg, emoji: string) {
    setSel(null); setFullPicker(false);
    const mineNow = reacts[m.id]?.[me];
    const next = mineNow === emoji ? null : emoji; // same emoji again removes it
    setReacts((cur) => ({ ...cur, [m.id]: { ...cur[m.id], [me]: next || "" } }));
    try { await rpc("react_message", { _id: m.id, _emoji: next }); }
    catch (e) { setReacts((cur) => ({ ...cur, [m.id]: { ...cur[m.id], [me]: mineNow || "" } })); toast(errText(e), "err"); }
  }
  useEffect(() => { // Esc closes the message menu
    if (!sel) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setSel(null); setFullPicker(false); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sel]);
  function startReply(m: Msg) {
    if (!canPost || m.deleted_at) return;
    setSel(null); setReplyTo(m);
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus());
  }
  function jumpTo(id: number) {
    const el = document.getElementById("m" + id);
    if (!el) return toast("That message is further up. Load earlier messages to see it.");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id); setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
  }

  async function act(kind: "copy" | "pin" | "delete" | "report" | "reply") {
    const m = sel; setSel(null);
    if (!m) return;
    if (kind === "reply") return startReply(m);
    try {
      if (kind === "copy") { await navigator.clipboard?.writeText(m.body || ""); toast("Copied"); }
      if (kind === "pin") { await rpc("pin_message", { _id: m.id, _pinned: !m.pinned_at }); add([{ ...m, pinned_at: m.pinned_at ? null : new Date().toISOString() }]); }
      if (kind === "delete") { if (!confirm("Delete this message for everyone?")) return; await rpc("delete_message", { _id: m.id }); add([{ ...m, deleted_at: new Date().toISOString(), body: null, file_path: null }]); }
      if (kind === "report") setReport({ type: "message", id: String(m.id) });
    } catch (e) { toast(errText(e), "err"); }
  }

  const myLast = useMemo(() => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].user_id === me && !msgs[i].deleted_at) return msgs[i].id; return 0; }, [msgs, me]);
  const seenLine = useMemo(() => {
    if (!myLast || !seen.size) return "";
    const who = [...seen.entries()].filter(([u, r]) => u !== me && r >= myLast).map(([u]) => u);
    if (!who.length) return "";
    if (group.is_direct) return "Seen";
    if (who.length >= members.size - 1) return "Seen by everyone";
    const names = who.map((u) => (members.get(u)?.display_name || "Someone").split(" ")[0]);
    return "Seen by " + (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));
  }, [seen, myLast, me, members, group.is_direct]);
  const pinned = useMemo(() => msgs.filter((m) => m.pinned_at && !m.deleted_at).sort((a, b) => (b.pinned_at! > a.pinned_at! ? 1 : -1))[0], [msgs]);
  const name = (u: string) => members.get(u)?.display_name || "Member";
  const byId = useMemo(() => { const map = new Map<number, Msg>(Object.entries(extra).map(([k, v]) => [Number(k), v])); msgs.forEach((m) => map.set(m.id, m)); return map; }, [msgs, extra]);
  const fine = typeof window !== "undefined" && window.matchMedia("(pointer:fine)").matches;

  let lastDay = "";
  return (
    <div className="chat">
      {pinned && (
        <button className="pinned" onClick={() => document.getElementById("m" + pinned.id)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
          <Icon name="pin" size={16} /><span className="ellipsis"><strong>{pinned.kind === "announcement" ? "Announcement" : "Pinned"}:</strong> {pinned.body || pinned.file_name}</span>
        </button>
      )}
      {!live && loaded && <div className="banner">You're offline. New messages will appear when you're back online.</div>}
      {group.posting === "admins" && <div className="banner">Only admins can post in this group right now.</div>}
      {group.slow_mode_s > 0 && !isAdmin && <div className="banner">Slow mode: one message every {group.slow_mode_s}s.</div>}

      <div className="msgs" ref={listRef} onScroll={onScroll}>
        {more && loaded && msgs.length >= PAGE && <button className="btn sm ghost center-btn" onClick={loadEarlier}>Load earlier messages</button>}
        {loaded && msgs.length === 0 && pending.length === 0 && <div className="empty small"><strong>No messages yet</strong><p>Say hello, or share the invite link from Group info.</p></div>}
        {msgs.map((m, i) => {
          const day = dayLabel(m.created_at);
          const sep = day !== lastDay ? <div className="day-sep" key={"d" + m.id}><span>{day}</span></div> : null;
          lastDay = day;
          const mine = m.user_id === me;
          const prev = i > 0 ? msgs[i - 1] : null;
          const cont = !sep && !!prev && prev.user_id === m.user_id && prev.kind !== "announcement" && m.kind !== "announcement"
            && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60e3;
          const who = members.get(m.user_id);
          return (
            <div key={m.id} id={"m" + m.id} className={"msg-wrap" + (flash === m.id ? " flash" : "")}>
              {sep}
              <SwipeRow className={`msg-row ${mine ? "me" : "them"}${cont ? " cont" : ""}${m.kind === "announcement" ? " wide" : ""}`}
                canReply={canPost && !m.deleted_at} onReply={() => startReply(m)} onHold={() => !m.deleted_at && setSel(m)}>
                {!mine && m.kind !== "announcement" && <span className="msg-av">{!cont && <Avatar name={who?.display_name || "?"} seed={m.user_id} path={who?.avatar_path} size={30} />}</span>}
                <div className={`bubble ${mine ? "mine" : ""} ${m.kind === "announcement" ? "ann" : ""} ${m.kind === "poll" ? "pollb" : ""} ${sel?.id === m.id ? "sel" : ""}`}
                  onClick={() => fine && !m.deleted_at && m.kind !== "poll" && setSel(m)}
                  onContextMenu={(e) => { e.preventDefault(); if (!m.deleted_at) setSel(m); }}>
                  {m.kind === "announcement" && <div className="ann-label"><Icon name="megaphone" size={14} /> Announcement{!mine && " · " + name(m.user_id)}</div>}
                  {!mine && !cont && m.kind !== "announcement" && <div className="who" style={{ color: avatarColor(m.user_id) }}>{name(m.user_id)}{who && who.role !== "member" && <span className="role-tag">{who.role === "owner" ? "Owner" : "Admin"}</span>}</div>}
                  {m.reply_to && !m.deleted_at && <Quote q={byId.get(m.reply_to)} name={name} me={me} onClick={() => m.reply_to && jumpTo(m.reply_to)} />}
                  {m.deleted_at ? <em className="muted">This message was deleted</em>
                    : m.kind === "poll" ? <PollCard poll={m.poll_id ? pollKit.polls.get(m.poll_id) : undefined} canClose={m.user_id === me || isAdmin}
                        onVote={(o) => m.poll_id && pollKit.vote(m.poll_id, o)} onClose={() => m.poll_id && pollKit.close(m.poll_id)} />
                    : <Body m={m} />}
                  <div className="meta">
                    {m.pinned_at && m.kind !== "announcement" && <Icon name="pin" size={12} />}
                    {isAdmin && m.kind === "announcement" && !m.deleted_at && <span>Seen by {reads[m.id] ?? 0} of {Math.max(members.size - 1, 0)} · </span>}
                    {timeOnly(m.created_at)}
                    {mine && <Icon name="check" size={13} />}
                    {mine && small && m.id === myLast && seenLine && <span className="seen-by"> · {seenLine}</span>}
                  </div>
                  {!m.deleted_at && <ReactionChips r={reacts[m.id]} me={me} name={name} onTap={(e) => react(m, e)} />}
                </div>
              </SwipeRow>
            </div>
          );
        })}
        {pending.map((p) => (
          <div key={p.client_id} className="msg-row me"><div className={`bubble mine pending ${p.failed ? "failed" : ""}`}>
            {p.kind === "voice" ? <span>Voice note ({mmss(p.duration)})</span> : p.kind === "file" ? <span><Icon name="file" size={16} /> {p.name}</span> : <div className="text">{p.body}</div>}
            <div className="meta">{p.failed ? <>
              <span className="err-text">Not sent: {p.failed}</span>
              <button className="link" onClick={(e) => { e.stopPropagation(); deliver(p); }}>Try again</button>
              <button className="link" onClick={(e) => { e.stopPropagation(); setPending((x) => x.filter((i) => i.client_id !== p.client_id)); }}>Delete</button>
            </> : <><Icon name="clock" size={12} /> Sending</>}</div>
          </div></div>
        ))}
      </div>

      {sel && (
        <div className="msg-menu" onClick={() => { setSel(null); setFullPicker(false); }}>
          <div className={"mm-inner " + (sel.user_id === me ? "mine" : "")} onClick={(e) => e.stopPropagation()}>
            {fullPicker ? <EmojiPanel className="mm-picker" onPick={(e) => react(sel, e)} /> : (
              <div className="react-bar">
                {QUICK_REACTIONS.map((e, i) => (
                  <button key={e} style={{ animationDelay: i * 25 + "ms" }} className={reacts[sel.id]?.[me] === e ? "on" : ""} onClick={() => react(sel, e)} aria-label={"React " + e}>{e}</button>
                ))}
                <button className="more" onClick={() => setFullPicker(true)} aria-label="More reactions"><Icon name="plus" size={18} /></button>
              </div>
            )}
            <div className={"mm-preview bubble " + (sel.user_id === me ? "mine" : "")}>
              {sel.user_id !== me && <div className="who" style={{ color: avatarColor(sel.user_id) }}>{name(sel.user_id)}</div>}
              <div className="text">{sel.kind === "voice" ? "🎤 Voice note" : sel.kind === "file" ? "📎 " + (sel.file_name || "File") : sel.kind === "poll" ? "📊 Poll" : (sel.body || "").slice(0, 400)}</div>
              <div className="meta">{timeOnly(sel.created_at)}</div>
            </div>
            <div className="mm-list">
              {canPost && <button onClick={() => act("reply")}><Icon name="reply" size={19} />Reply</button>}
              {sel.body && <button onClick={() => act("copy")}><Icon name="copy" size={19} />Copy</button>}
              {isAdmin && <button onClick={() => act("pin")}><Icon name="pin" size={19} />{sel.pinned_at ? "Unpin" : "Pin"}</button>}
              {sel.user_id !== me && <button onClick={() => act("report")}><Icon name="flag" size={19} />Report</button>}
              {(sel.user_id === me || isAdmin) && <button className="danger" onClick={() => act("delete")}><Icon name="trash" size={19} />Delete</button>}
            </div>
          </div>
        </div>
      )}

      {canPost ? (
        <Composer people={group.is_direct ? [] : people} text={text} setText={setText} onSend={sendText} announce={announce} setAnnounce={setAnnounce}
          reply={replyTo ? { who: replyTo.user_id === me ? "You" : name(replyTo.user_id), color: avatarColor(replyTo.user_id), text: preview(replyTo) } : null}
          onCancelReply={() => setReplyTo(null)}
          onAttach={() => setAttach(true)}
          onVoice={(blob, mime, ms) => { setReplyTo(null); queue({ client_id: uid(), kind: "voice", blob, mime, duration: ms, reply_to: replyTo?.id, name: "voice." + (mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm") }); }} />
      ) : (
        <div className="composer locked">Only admins can post in this group right now.</div>
      )}
      <input ref={photoRef} type="file" hidden multiple accept="image/*" onChange={pickFile} />
      <input ref={camRef} type="file" hidden accept="image/*" capture="environment" onChange={pickFile} />
      <input ref={docRef} type="file" hidden multiple accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,image/*" onChange={pickFile} />
      <Sheet open={attach} title="Share" onClose={() => setAttach(false)}>
        <div className="attach-grid">
          <button onClick={() => { setAttach(false); photoRef.current?.click(); }}><span className="tile t-blue"><Icon name="image" size={22} /></span>Photos</button>
          <button onClick={() => { setAttach(false); camRef.current?.click(); }}><span className="tile t-pink"><Icon name="camera" size={22} /></span>Camera</button>
          <button onClick={() => { setAttach(false); docRef.current?.click(); }}><span className="tile t-purple"><Icon name="file" size={22} /></span>Document</button>
          <button onClick={() => { setAttach(false); setPollOpen(true); }}><span className="tile t-orange"><Icon name="chart" size={22} /></span>Poll</button>
          {isAdmin && <button onClick={() => { setAttach(false); setAnnounce(true); }}><span className="tile t-green"><Icon name="megaphone" size={22} /></span>Announcement</button>}
        </div>
      </Sheet>
      <NewPoll open={pollOpen} onClose={() => setPollOpen(false)} groupId={gid} onDone={() => { setPollOpen(false); stick.current = true; pollKit.reload(); }} />
      <ReportSheet target={report} onClose={() => setReport(null)} />
    </div>
  );
}

function preview(m: Msg) {
  if (m.deleted_at) return "Deleted message";
  if (m.kind === "voice") return "🎤 Voice note";
  if (m.kind === "poll") return "📊 Poll";
  if (m.kind === "file") return ((m.file_mime || "").startsWith("image/") ? "📷 Photo" : "📎 " + (m.file_name || "File"));
  return m.body || "";
}

function Quote({ q, name, me, onClick }: { q?: Msg; name: (u: string) => string; me: string; onClick: () => void }) {
  return (
    <button type="button" className="quote" onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ borderLeftColor: q ? avatarColor(q.user_id) : undefined }}>
      <strong style={{ color: q ? avatarColor(q.user_id) : undefined }}>{q ? (q.user_id === me ? "You" : name(q.user_id)) : "Message"}</strong>
      <span className="ellipsis2">{q ? preview(q) : "Original message"}</span>
    </button>
  );
}

function ReactionChips({ r, me, name, onTap }: { r?: Record<string, string>; me: string; name: (u: string) => string; onTap: (e: string) => void }) {
  if (!r) return null;
  const groups = new Map<string, string[]>();
  Object.entries(r).forEach(([u, e]) => { if (e) groups.set(e, [...(groups.get(e) || []), u]); });
  if (!groups.size) return null;
  return (
    <div className="reacts" onClick={(e) => e.stopPropagation()}>
      {[...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([e, us]) => (
        <button key={e} type="button" className={"react-chip" + (us.includes(me) ? " on" : "")} title={us.map((u) => (u === me ? "You" : name(u))).join(", ")} onClick={() => onTap(e)}>
          <span>{e}</span>{us.length > 1 && <small>{us.length}</small>}
        </button>
      ))}
    </div>
  );
}

/** Swipe right to reply, press and hold for reactions (touch screens). */
function SwipeRow({ className, children, canReply, onReply, onHold }: {
  className: string; children: React.ReactNode; canReply: boolean; onReply: () => void; onHold: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const st = useRef<{ x: number; y: number; dx: number; lock: "x" | "y" | null; hold: number | null; held: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  function start(e: React.TouchEvent) {
    const t = e.touches[0];
    const hold = window.setTimeout(() => {
      if (st.current && !st.current.lock) { st.current.held = true; navigator.vibrate?.(12); onHold(); }
    }, 430);
    st.current = { x: t.clientX, y: t.clientY, dx: 0, lock: null, hold, held: false };
  }
  function move(e: React.TouchEvent) {
    const s = st.current; if (!s) return;
    const t = e.touches[0];
    const mx = t.clientX - s.x, my = t.clientY - s.y;
    if (!s.lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
      s.lock = Math.abs(mx) > Math.abs(my) * 1.2 && mx > 0 && canReply ? "x" : "y";
      if (s.hold) { clearTimeout(s.hold); s.hold = null; }
    }
    if (s.lock === "x") {
      const d = Math.max(0, Math.min(mx, 90));
      const eased = d < 60 ? d : 60 + (d - 60) * 0.35;
      if (s.dx < 56 && eased >= 56) navigator.vibrate?.(8);
      s.dx = eased; setDx(eased);
    }
  }
  function end(e: React.TouchEvent) {
    const s = st.current; if (!s) return;
    if (s.hold) clearTimeout(s.hold);
    if (s.held && e.cancelable) e.preventDefault(); // stop the tap that follows a long press from closing the menu
    if (s.lock === "x" && s.dx >= 56) onReply();
    st.current = null; setDx(0);
  }
  return (
    <div ref={ref} className={className + (dx ? " swiping" : "")} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}
      style={dx ? { transform: `translateX(${dx}px)`, transition: "none" } : undefined}>
      <span className="swipe-reply" style={{ opacity: Math.min(dx / 56, 1), transform: `translateX(${-34 + Math.min(dx, 56) * 0.2}px) scale(${0.6 + Math.min(dx / 56, 1) * 0.4})` }} aria-hidden="true"><Icon name="reply" size={18} /></span>
      {children}
    </div>
  );
}

function Body({ m }: { m: Msg }) {
  if (m.kind === "voice" && m.file_path) return <Voice path={m.file_path} ms={m.duration_ms || 0} />;
  if (m.kind === "file" && m.file_path) return <FileChip m={m} />;
  return <div className="text">{linkify(m.body || "")}</div>;
}

function linkify(t: string) {
  return t.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>{part}</a>
      : part.split(/(@[a-z0-9._]{3,30})/gi).map((bit, j) => /^@[a-z0-9._]{3,30}$/i.test(bit)
        ? <a key={i + "-" + j} className="mention" href={`/u/${bit.slice(1).toLowerCase()}`} onClick={(e) => e.stopPropagation()}>{bit}</a> : bit));
}

export function FileChip({ m }: { m: Pick<Msg, "file_path" | "file_name" | "file_mime" | "file_size"> }) {
  const [img, setImg] = useState<string | null>(null);
  const isImg = (m.file_mime || "").startsWith("image/");
  const [want, setWant] = useState(() => !dataSaver());
  useEffect(() => { if (want && isImg && m.file_path) signedUrl(m.file_path).then(setImg).catch(() => {}); }, [want, isImg, m.file_path]);
  async function open(e: React.MouseEvent) {
    e.stopPropagation();
    try { window.open(await signedUrl(m.file_path!), "_blank", "noopener"); } catch (err) { toast(errText(err), "err"); }
  }
  if (isImg && !want) return <button className="msg-img ph tap-load" onClick={(e) => { e.stopPropagation(); setWant(true); }}><Icon name="image" size={22} /><small>Photo · {fileSize(m.file_size)}</small><small className="muted">Tap to load</small></button>;
  if (isImg) return img ? <img className="msg-img" src={img} alt={m.file_name || "Image"} onClick={open} loading="lazy" /> : <div className="msg-img ph" />;
  return (
    <button className="file-chip" onClick={open}>
      <span className="ext">{(m.file_name?.split(".").pop() || "FILE").slice(0, 4).toUpperCase()}</span>
      <span className="grow ellipsis">{m.file_name}<small>{fileSize(m.file_size)}</small></span>
    </button>
  );
}

const SPEEDS = [1, 1.5, 2, 0.5];
let speedPref = 1;
try { speedPref = Number(localStorage.getItem("porthio.vnSpeed")) || 1; } catch { /* private mode */ }
let playing: HTMLAudioElement | null = null; // only one voice note plays at a time

function Voice({ path, ms }: { path: string; ms: number }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState(0); // seconds
  const [speed, setSpeed] = useState(speedPref);
  const [drag, setDrag] = useState(false);
  const total = Math.max(ms / 1000, 0.1);

  const ready = useRef<Promise<void> | null>(null);
  const fixing = useRef(false);
  async function ensure() {
    if (audio.current) { await ready.current; return audio.current; }
    const a = new Audio(await signedUrl(path));
    a.preload = "auto";
    a.playbackRate = speedPref;
    // Voice notes recorded in Chrome (webm) don't store their length, so the browser can't seek them.
    // Asking for a far-away time makes it scan the file once; after that seeking works normally.
    ready.current = new Promise<void>((res) => {
      const done = () => { fixing.current = false; res(); };
      a.addEventListener("loadedmetadata", () => {
        if (isFinite(a.duration)) return done();
        fixing.current = true;
        const back = () => { a.removeEventListener("durationchange", back); a.currentTime = 0; setTimeout(done, 0); };
        a.addEventListener("durationchange", back);
        try { a.currentTime = 1e101; } catch { done(); }
        setTimeout(() => { if (fixing.current) { a.removeEventListener("durationchange", back); try { a.currentTime = 0; } catch { /* */ } done(); } }, 2500);
      }, { once: true });
      a.addEventListener("error", () => done(), { once: true });
    });
    a.ontimeupdate = () => { if (!fixing.current) setPos(a.currentTime); };
    a.onended = () => { if (!fixing.current) { setOn(false); setPos(0); } };
    a.onpause = () => setOn(false);
    a.onplay = () => { if (playing && playing !== a) playing.pause(); playing = a; setOn(true); a.playbackRate = speedPref; };
    audio.current = a;
    await ready.current;
    return a;
  }
  async function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    let a: HTMLAudioElement;
    try { a = await ensure(); } catch (err) { return toast(errText(err), "err"); }
    if (a.paused) a.play().catch(() => toast("Couldn't play this voice note", "err")); else a.pause();
  }
  function frac(clientX: number) {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  }
  async function seekTo(f: number) {
    const t = f * total;
    setPos(t);
    try {
      const a = await ensure();
      const apply = () => { try { a.currentTime = Math.min(t, (isFinite(a.duration) ? a.duration : total) - 0.05); } catch { /* not ready */ } };
      if (a.readyState >= 1) apply(); else a.addEventListener("loadedmetadata", apply, { once: true });
    } catch (err) { toast(errText(err), "err"); }
  }
  function down(e: React.PointerEvent) {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag(true); setPos(frac(e.clientX) * total);
  }
  function move(e: React.PointerEvent) { if (drag) setPos(frac(e.clientX) * total); }
  function up(e: React.PointerEvent) { if (!drag) return; setDrag(false); seekTo(frac(e.clientX)); }
  function cycle(e: React.MouseEvent) {
    e.stopPropagation();
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    speedPref = next; setSpeed(next);
    try { localStorage.setItem("porthio.vnSpeed", String(next)); } catch { /* ignore */ }
    if (audio.current) audio.current.playbackRate = next;
  }
  useEffect(() => () => audio.current?.pause(), []);
  const pct = Math.min(100, (pos / total) * 100);
  return (
    <div className="voice" onClick={(e) => e.stopPropagation()}>
      <button className="play" onClick={toggle} aria-label={on ? "Pause" : "Play"}><Icon name={on ? "pause" : "play"} size={18} /></button>
      <div className="vseek" ref={bar} onTouchStart={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(false)}
        role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(pos)}
        tabIndex={0} onKeyDown={(e) => { if (e.key === "ArrowRight") seekTo(Math.min(1, (pos + 5) / total)); if (e.key === "ArrowLeft") seekTo(Math.max(0, (pos - 5) / total)); }}>
        <div className="vbar"><i style={{ width: pct + "%" }} /></div>
        <span className={"vknob" + (drag ? " drag" : "")} style={{ left: pct + "%" }} />
      </div>
      <small className="vtime">{on || pos > 0 ? mmss(pos * 1000) : mmss(ms)}</small>
      {(on || pos > 0 || speed !== 1) && <button className="vspeed" onClick={cycle} aria-label="Playback speed">{speed}×</button>}
    </div>
  );
}

type Person = { id: string; name: string; username: string; avatar: string | null };
function Composer({ people, text, setText, onSend, announce, setAnnounce, onAttach, onVoice, reply, onCancelReply }: {
  people: Person[]; text: string; setText: (s: string) => void; onSend: (e?: React.FormEvent) => void; announce: boolean;
  setAnnounce?: (b: boolean) => void; onAttach: () => void; onVoice: (b: Blob, mime: string, ms: number) => void;
  reply: { who: string; color: string; text: string } | null; onCancelReply: () => void;
}) {
  const [emoji, setEmoji] = useState(false);
  // "@" suggestions: the word being typed right before the cursor
  const [caret, setCaret] = useState(0);
  const tag = useMemo(() => { const m = text.slice(0, caret).match(/(?:^|\s)@([a-z0-9._]{0,30})$/i); return m ? m[1].toLowerCase() : null; }, [text, caret]);
  const sugg = useMemo(() => tag === null ? [] : people.filter((p) => p.username.startsWith(tag) || p.name.toLowerCase().includes(tag)).slice(0, 6), [tag, people]);
  function mention(p: Person) {
    const before = text.slice(0, caret).replace(/@([a-z0-9._]{0,30})$/i, "@" + p.username + " ");
    const next = before + text.slice(caret);
    setText(next); setCaret(before.length);
    requestAnimationFrame(() => { const ta = taRef.current; if (ta) { ta.focus(); ta.selectionStart = ta.selectionEnd = before.length; } });
  }
  useEffect(() => { // grow the box with the message, up to ~5 lines
    const ta = taRef.current; if (!ta) return;
    ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }, [text]);
  function insert(e: string) {
    const ta = taRef.current;
    if (!ta) return setText(text + e);
    const a = ta.selectionStart ?? text.length, b = ta.selectionEnd ?? text.length;
    const next = text.slice(0, a) + e + text.slice(b);
    if (next.length > 4000) return;
    setText(next);
    requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = a + e.length; });
  }
  const [rec, setRec] = useState<{ mr: MediaRecorder; start: number; cancel: boolean } | null>(null);
  const [secs, setSecs] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const ta = taRef.current;
    if (ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; }
  }, [text]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => {
      const s = (Date.now() - rec.start) / 1000;
      setSecs(s);
      if (s >= 180) stop(true);
    }, 250);
    return () => clearInterval(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  async function startRec() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return toast("This browser can't record voice notes", "err");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      const state = { mr, start: Date.now(), cancel: false };
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (state.cancel || !chunks.length) return;
        const type = (mr.mimeType || mime || "audio/webm").split(";")[0];
        onVoice(new Blob(chunks, { type }), type, Math.min(Date.now() - state.start, 180000));
      };
      mr.start();
      setRec(state); setSecs(0);
    } catch { toast("Allow the microphone to record a voice note", "err"); }
  }
  function stop(send: boolean) {
    if (!rec) return;
    rec.cancel = !send;
    rec.mr.stop();
    setRec(null);
  }

  if (rec) return (
    <div className="composer rec">
      <span className="dot" /><span>{mmss(secs * 1000)}</span><span className="grow muted">Recording · up to 3 min</span>
      <button className="btn sm" onClick={() => stop(false)}>Cancel</button>
      <button className="btn sm primary" onClick={() => stop(true)}>Send</button>
    </div>
  );
  return (
    <div className="composer-wrap">
      {reply && (
        <div className="reply-bar">
          <div className="rb-quote" style={{ borderLeftColor: reply.color }}>
            <strong style={{ color: reply.color }}>{reply.who}</strong>
            <span className="ellipsis">{reply.text}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onCancelReply} aria-label="Cancel reply"><Icon name="x" size={18} /></button>
        </div>
      )}
      {sugg.length > 0 && (
        <div className="mention-list" role="listbox" aria-label="Mention someone">
          {sugg.map((p) => (
            <button type="button" key={p.id} role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => mention(p)}>
              <Avatar name={p.name} seed={p.id} path={p.avatar} size={28} /><span className="grow ellipsis"><strong>{p.name}</strong> <small className="muted">@{p.username}</small></span>
            </button>
          ))}
        </div>
      )}
      <form className={"composer" + (announce ? " announcing" : "")} onSubmit={(e) => { setEmoji(false); onSend(e); }}>
        {announce && setAnnounce && <button type="button" className="ann-chip" onClick={() => setAnnounce(false)}><Icon name="megaphone" size={14} /> Announcement <Icon name="x" size={14} /></button>}
        <button type="button" className="icon-btn plus-btn" onClick={onAttach} aria-label="Share a photo, file or poll"><Icon name="plus" /></button>
        <div className="ta-wrap">
          <textarea ref={taRef} rows={1} value={text} maxLength={4000} placeholder={announce ? "Write an announcement" : "Message"}
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }} onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)} onFocus={() => setEmoji(false)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer:fine)").matches) { e.preventDefault(); setEmoji(false); onSend(); } }} />
          <button type="button" className={"emoji-btn" + (emoji ? " on" : "")} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!emoji) taRef.current?.blur(); setEmoji(!emoji); }} aria-label={emoji ? "Show keyboard" : "Emoji"}>
            {emoji ? <Icon name="edit" size={20} /> : <Icon name="smile" size={21} />}
          </button>
        </div>
        {text.trim()
          ? <button className="icon-btn send" aria-label="Send"><Icon name="send" /></button>
          : <button type="button" className="icon-btn send" onClick={startRec} aria-label="Record a voice note"><Icon name="mic" /></button>}
      </form>
      {emoji && <EmojiPanel className="composer-emoji" onPick={insert} />}
    </div>
  );
}
