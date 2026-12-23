import { useCallback, useEffect, useState } from "react";
import { Empty, Icon, Sheet, Spinner, toast } from "../ui";
import { errText, supabase } from "../../lib/supabase";
import { DAYS, clock, dayLabel } from "../../lib/util";
import type { Ctx } from "./types";

type Item = { id: string; title: string; kind: string; day_of_week: number | null; on_date: string | null; start_time: string | null; end_time: string | null; venue: string | null };

export default function Schedule({ ctx }: { ctx: Ctx }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("schedule_items").select("*").eq("group_id", ctx.group.id).order("start_time", { nullsFirst: true });
    if (error) toast(errText(error), "err");
    setItems((data || []) as Item[]);
  }, [ctx.group.id]);
  useEffect(() => { load(); }, [load]);
  async function remove(id: string) {
    if (!confirm("Remove this from the schedule?")) return;
    const { error } = await supabase.from("schedule_items").delete().eq("id", id);
    if (error) return toast(errText(error), "err");
    load();
  }
  const today = new Date().toISOString().slice(0, 10);
  const classes = (items || []).filter((i) => i.kind === "class");
  const dated = (items || []).filter((i) => i.kind !== "class" && (i.on_date || "") >= today).sort((a, b) => (a.on_date! > b.on_date! ? 1 : -1));
  const Row = ({ i, left }: { i: Item; left: string }) => (
    <div className="trow">
      <span className="ttime">{left}</span><span className={"tbar" + (i.kind === "test" || i.kind === "deadline" ? " warn" : "")} />
      <span className="tinfo"><strong>{i.title}</strong><small>{[i.start_time && clock(i.start_time) + (i.end_time ? "–" + clock(i.end_time) : ""), i.venue, i.kind !== "class" && i.kind].filter(Boolean).join(" · ")}</small></span>
      {ctx.isAdmin && <button className="icon-btn" aria-label="Remove" onClick={() => remove(i.id)}><Icon name="trash" size={18} /></button>}
    </div>
  );
  return (
    <div className="tab-page">
      {ctx.isAdmin && <button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Add to schedule</button>}
      {!items && <Spinner />}
      {items && classes.length === 0 && dated.length === 0 && <Empty title="Nothing scheduled" text={ctx.isAdmin ? "Add weekly classes, tests and deadlines. They show on everyone's Today card." : "Admins can add classes, tests and deadlines here."} />}
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const list = classes.filter((c) => c.day_of_week === d);
        if (!list.length) return null;
        return <div className="card" key={d}><h3>{DAYS[d]}</h3>{list.map((i) => <Row key={i.id} i={i} left={i.start_time ? clock(i.start_time) : "All day"} />)}</div>;
      })}
      {dated.length > 0 && <div className="card"><h3>Dates to remember</h3>{dated.map((i) => <Row key={i.id} i={i} left={dayLabel(i.on_date + "T12:00:00+01:00")} />)}</div>}
      <AddItem open={open} onClose={() => setOpen(false)} groupId={ctx.group.id} onDone={() => { setOpen(false); load(); }} />
    </div>
  );
}

function AddItem({ open, onClose, groupId, onDone }: { open: boolean; onClose: () => void; groupId: string; onDone: () => void }) {
  const [kind, setKind] = useState("class");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState("1");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [venue, setVenue] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from("schedule_items").insert({
      group_id: groupId, title: title.trim(), kind, day_of_week: kind === "class" ? Number(day) : null, on_date: kind === "class" ? null : date || null,
      start_time: start || null, end_time: end || null, venue: venue.trim() || null,
    });
    setBusy(false);
    if (error) return toast(/check/i.test(error.message) ? "Fill in the day or date and a title" : errText(error), "err");
    setTitle(""); setVenue(""); onDone();
  }
  return (
    <Sheet open={open} title="Add to schedule" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field"><span>What is it?</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="class">Class (every week)</option><option value="test">Test or exam</option>
            <option value="deadline">Assignment deadline</option><option value="event">Other date</option>
          </select>
        </label>
        <label className="field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="e.g. CSC 201 Lecture" required /></label>
        {kind === "class"
          ? <label className="field"><span>Day</span><select value={day} onChange={(e) => setDay(e.target.value)}>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}</select></label>
          : <label className="field"><span>Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>}
        <div className="row gap">
          <label className="field grow"><span>Starts</span><input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="field grow"><span>Ends</span><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        <label className="field"><span>Venue <em className="opt-pill">Optional</em></span><input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={80} placeholder="e.g. LT 2" /></label>
        <button className="btn primary block" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
      </form>
    </Sheet>
  );
}
