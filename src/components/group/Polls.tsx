import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Empty, Icon, Sheet, Spinner, toast } from "../ui";
import { errText, rpc, supabase } from "../../lib/supabase";
import { ago } from "../../lib/util";
import type { Ctx } from "./types";

type Row = { poll_id: string; question: string; created_by: string; author: string; created_at: string; closed_at: string | null; option_id: string; label: string; pos: number; votes: number; mine: boolean };

export default function Polls({ ctx }: { ctx: Ctx }) {
  const { group, me, isAdmin } = ctx;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const chan = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const load = useCallback(() => rpc<Row[]>("poll_results", { _group: group.id }).then(setRows).catch((e) => toast(errText(e), "err")), [group.id]);
  useEffect(() => {
    load();
    const ch = supabase.channel(`poll:${group.id}`)
      .on("broadcast", { event: "changed" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "polls", filter: `group_id=eq.${group.id}` }, () => load())
      .subscribe();
    chan.current = ch;
    return () => { supabase.removeChannel(ch); };
  }, [group.id, load]);
  const ping = () => chan.current?.send({ type: "broadcast", event: "changed", payload: {} });

  const polls = useMemo(() => {
    const m = new Map<string, { id: string; question: string; author: string; created_by: string; created_at: string; closed_at: string | null; options: Row[] }>();
    (rows || []).forEach((r) => {
      if (!m.has(r.poll_id)) m.set(r.poll_id, { id: r.poll_id, question: r.question, author: r.author, created_by: r.created_by, created_at: r.created_at, closed_at: r.closed_at, options: [] });
      m.get(r.poll_id)!.options.push(r);
    });
    return [...m.values()];
  }, [rows]);

  async function vote(pollId: string, optionId: string) {
    try { await rpc("vote_poll", { _poll: pollId, _option: optionId }); await load(); ping(); } catch (e) { toast(errText(e), "err"); }
  }
  async function close(pollId: string) {
    if (!confirm("Close this poll? Nobody can vote after this.")) return;
    try { await rpc("close_poll", { _poll: pollId }); await load(); ping(); } catch (e) { toast(errText(e), "err"); }
  }
  const canPost = group.posting === "everyone" || isAdmin;

  return (
    <div className="tab-page">
      {canPost && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> New poll</button>}
      {!rows && <Spinner />}
      {rows && polls.length === 0 && <Empty title="No polls yet" text="Ask the group a quick question, like the best day for an extra class." />}
      {polls.map((p) => {
        const total = p.options.reduce((n, o) => n + o.votes, 0);
        const closed = !!p.closed_at;
        return (
          <div className="card poll" key={p.id}>
            <div className="row between"><strong>{p.question}</strong><span className={"pill " + (closed ? "" : "accent")}>{closed ? "Closed" : "Open"}</span></div>
            <small className="muted">{p.author} · {ago(p.created_at)} · {total} {total === 1 ? "vote" : "votes"}</small>
            {p.options.map((o) => {
              const pct = total ? Math.round((o.votes / total) * 100) : 0;
              return (
                <button key={o.option_id} className={"opt" + (o.mine ? " mine" : "")} disabled={closed} onClick={() => vote(p.id, o.option_id)}>
                  <i style={{ width: pct + "%" }} />
                  <span className="opt-label">{o.mine && <Icon name="check" size={16} />}{o.label}</span>
                  <span className="opt-num">{o.votes} · {pct}%</span>
                </button>
              );
            })}
            {!closed && (p.created_by === me || isAdmin) && <button className="link" onClick={() => close(p.id)}>Close poll</button>}
          </div>
        );
      })}
      <NewPoll open={open} onClose={() => setOpen(false)} groupId={group.id} onDone={() => { setOpen(false); load(); ping(); }} />
    </div>
  );
}

function NewPoll({ open, onClose, groupId, onDone }: { open: boolean; onClose: () => void; groupId: string; onDone: () => void }) {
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
    <Sheet open={open} title="New poll" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field"><span>Question</span><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} placeholder="e.g. Which day for the extra class?" required /></label>
        <span className="label">Options</span>
        {opts.map((o, i) => (
          <div className="row gap-xs" key={i}>
            <input value={o} maxLength={80} placeholder={`Option ${i + 1}`} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
            {opts.length > 2 && <button type="button" className="icon-btn" aria-label="Remove option" onClick={() => setOpts(opts.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>}
          </div>
        ))}
        {opts.length < 8 && <button type="button" className="link" onClick={() => setOpts([...opts, ""])}>+ Add option</button>}
        <button className="btn primary block" disabled={busy}>{busy ? "Posting..." : "Post poll"}</button>
      </form>
    </Sheet>
  );
}
