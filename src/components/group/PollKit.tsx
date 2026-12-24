import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveEpoch } from "../../lib/live";
import { Icon, Sheet, toast } from "../ui";
import { errText, rpc, supabase } from "../../lib/supabase";

type Row = { poll_id: string; question: string; created_by: string; author: string; created_at: string; closed_at: string | null; option_id: string; label: string; pos: number; votes: number; mine: boolean };
export type Poll = { id: string; question: string; author: string; created_by: string; created_at: string; closed_at: string | null; options: Row[] };

/** All polls of a group, kept live. Votes from others arrive instantly. */
export function usePolls(groupId: string, live = true) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const chan = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const load = useCallback(() => rpc<Row[]>("poll_results", { _group: groupId }).then(setRows).catch(() => setRows([])), [groupId]);
  const liveEpoch = useLiveEpoch();
  useEffect(() => {
    load();
    if (!live) return;
    let t: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(t); t = setTimeout(load, 300); };
    const ch = supabase.channel(`poll:${groupId}`)
      .on("broadcast", { event: "changed" }, soon)
      .on("postgres_changes", { event: "*", schema: "public", table: "polls", filter: `group_id=eq.${groupId}` }, soon)
      .subscribe();
    chan.current = ch;
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [groupId, load, live, liveEpoch]);
  const polls = useMemo(() => {
    const m = new Map<string, Poll>();
    (rows || []).forEach((r) => {
      if (!m.has(r.poll_id)) m.set(r.poll_id, { id: r.poll_id, question: r.question, author: r.author, created_by: r.created_by, created_at: r.created_at, closed_at: r.closed_at, options: [] });
      m.get(r.poll_id)!.options.push(r);
    });
    return m;
  }, [rows]);
  const ping = () => chan.current?.send({ type: "broadcast", event: "changed", payload: {} });
  async function vote(pollId: string, optionId: string) {
    // instant feedback, then confirm with the server
    setRows((cur) => cur && cur.map((r) => r.poll_id !== pollId ? r : { ...r, mine: r.option_id === optionId, votes: r.votes + (r.option_id === optionId && !r.mine ? 1 : 0) - (r.mine && r.option_id !== optionId ? 1 : 0) }));
    try { await rpc("vote_poll", { _poll: pollId, _option: optionId }); load(); ping(); } catch (e) { toast(errText(e), "err"); load(); }
  }
  async function close(pollId: string) {
    if (!confirm("End this poll? Nobody can vote after this.")) return;
    try { await rpc("close_poll", { _poll: pollId }); await load(); ping(); } catch (e) { toast(errText(e), "err"); }
  }
  return { polls, loaded: rows !== null, vote, close, reload: () => { load(); ping(); } };
}

export function PollCard({ poll, canClose, onVote, onClose }: { poll?: Poll; canClose: boolean; onVote: (o: string) => void; onClose: () => void }) {
  if (!poll) return <div className="poll-card"><small className="muted">Loading poll…</small></div>;
  const total = poll.options.reduce((n, o) => n + o.votes, 0);
  const closed = !!poll.closed_at;
  const voted = poll.options.some((o) => o.mine);
  return (
    <div className="poll-card" onClick={(e) => e.stopPropagation()}>
      <div className="poll-q"><Icon name="chart" size={16} /> <strong>{poll.question}</strong></div>
      <small className="muted">{closed ? "Poll ended" : voted ? "Tap another option to change your vote" : "Tap to vote"}</small>
      {poll.options.map((o) => {
        const pct = total ? Math.round((o.votes / total) * 100) : 0;
        return (
          <button key={o.option_id} className={"opt" + (o.mine ? " mine" : "")} disabled={closed} onClick={() => onVote(o.option_id)}>
            <i style={{ width: (voted || closed ? pct : 0) + "%" }} />
            <span className="opt-label"><span className="opt-dot">{o.mine && <Icon name="check" size={12} />}</span>{o.label}</span>
            {(voted || closed) && <span className="opt-num">{pct}%</span>}
          </button>
        );
      })}
      <div className="poll-foot"><small className="muted">{total} {total === 1 ? "vote" : "votes"}</small>{!closed && canClose && <button className="link small" onClick={onClose}>End poll</button>}</div>
    </div>
  );
}

export function NewPoll({ open, onClose, groupId, onDone }: { open: boolean; onClose: () => void; groupId: string; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await rpc("create_poll", { _group: groupId, _question: q, _options: opts }); setQ(""); setOpts(["", ""]); onDone(); }
    catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }
  return (
    <Sheet open={open} title="Create poll" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field"><span>Question</span><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} placeholder="Ask a question" required autoFocus /></label>
        <span className="label">Options</span>
        {opts.map((o, i) => (
          <div className="row gap-xs" key={i}>
            <input value={o} maxLength={80} placeholder={`Option ${i + 1}`} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
            {opts.length > 2 && <button type="button" className="icon-btn" aria-label="Remove option" onClick={() => setOpts(opts.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>}
          </div>
        ))}
        {opts.length < 8 && <button type="button" className="link" onClick={() => setOpts([...opts, ""])}>+ Add option</button>}
        <button className="btn primary block" disabled={busy}>{busy ? "Sending..." : "Send poll"}</button>
      </form>
    </Sheet>
  );
}
