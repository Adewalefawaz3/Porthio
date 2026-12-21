import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { PAYMENTS_ENABLED, errText, posterUrl, supabase } from "../lib/supabase";
import { fromLocalInput, toLocalInput } from "../lib/util";

type TT = { id?: string; name: string; price: string; quantity: string };

export default function EventForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const editing = !!id;
  const [loading, setLoading] = useState(editing);
  const [f, setF] = useState({ title: "", description: "", venue: "", school: "", starts: "", ends: "", visibility: "public", poster_path: "" as string | null });
  const [types, setTypes] = useState<TT[]>([{ name: "Free entry", price: "0", quantity: "100" }]);
  const [poster, setPoster] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
      if (!e) { toast("Event not found", "err"); return nav("/events"); }
      setF({ title: e.title, description: e.description || "", venue: e.venue || "", school: e.school || "", starts: toLocalInput(e.starts_at), ends: toLocalInput(e.ends_at), visibility: e.visibility, poster_path: e.poster_path });
      setLoading(false);
    })();
  }, [id, nav]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.starts || !f.ends || f.ends <= f.starts) return toast("Check the start and end times", "err");
    if (poster && poster.size > 3 * 1024 * 1024) return toast("Poster must be under 3 MB", "err");
    setBusy(true);
    try {
      const row = { title: f.title.trim(), description: f.description.trim() || null, venue: f.venue.trim() || null, school: f.school.trim() || null,
        starts_at: fromLocalInput(f.starts), ends_at: fromLocalInput(f.ends), visibility: f.visibility };
      let eventId = id;
      if (editing) {
        const { error } = await supabase.from("events").update(row).eq("id", id!);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("events").insert({ ...row, status: "draft" }).select("id").single();
        if (error) throw error;
        eventId = data.id;
        const tt = types.filter((t) => t.name.trim()).map((t, i) => ({
          event_id: eventId, name: t.name.trim(), price_kobo: Math.round(Number(t.price || 0) * 100), quantity: Math.max(1, Number(t.quantity || 1)), position: i,
        }));
        if (tt.some((t) => t.price_kobo > 0 && t.price_kobo < 10000)) throw new Error("Paid tickets must be at least ₦100");
        if (tt.length) { const { error: e2 } = await supabase.from("ticket_types").insert(tt); if (e2) throw e2; }
      }
      if (poster && eventId) {
        const ext = poster.type === "image/png" ? "png" : poster.type === "image/webp" ? "webp" : "jpg";
        const path = `${eventId}/poster-${Date.now()}.${ext}`;
        const { error: up } = await supabase.storage.from("event-posters").upload(path, poster, { contentType: poster.type, upsert: true });
        if (up) toast("Event saved, but the poster failed: " + up.message, "err");
        else await supabase.from("events").update({ poster_path: path }).eq("id", eventId);
      }
      toast(editing ? "Saved" : "Event created as a draft. Publish it when ready.", "ok");
      nav(`/e/${eventId}/manage`, { replace: true });
    } catch (err) { toast(errText(err), "err"); }
    setBusy(false);
  }

  if (loading) return <Shell hideNav><Spinner /></Shell>;
  const img = poster ? URL.createObjectURL(poster) : posterUrl(f.poster_path);
  return (
    <Shell hideNav>
      <PageHead title={editing ? "Edit event" : "Create event"} back={editing ? `/e/${id}/manage` : "/events"} />
      <form className="page narrow stack" onSubmit={save}>
        <label className="poster-pick">
          {img ? <img src={img} alt="Poster preview" /> : <span><Icon name="plus" /> Add a poster (optional, under 3 MB)</span>}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setPoster(e.target.files?.[0] || null)} />
        </label>
        <label className="field"><span>Title</span><input value={f.title} onChange={set("title")} maxLength={120} required /></label>
        <div className="row gap">
          <label className="field grow"><span>Starts</span><input type="datetime-local" value={f.starts} onChange={set("starts")} required /></label>
          <label className="field grow"><span>Ends</span><input type="datetime-local" value={f.ends} onChange={set("ends")} required /></label>
        </div>
        <small className="muted">Times are Nigeria time (WAT).</small>
        <label className="field"><span>Venue</span><input value={f.venue} onChange={set("venue")} maxLength={160} placeholder="e.g. Main Auditorium" /></label>
        <label className="field"><span>School (optional)</span><input value={f.school} onChange={set("school")} maxLength={80} placeholder="Helps students find it" /></label>
        <label className="field"><span>Description</span><textarea rows={5} value={f.description} onChange={set("description")} maxLength={4000} /></label>
        <label className="field"><span>Who can find it</span>
          <select value={f.visibility} onChange={set("visibility")}>
            <option value="public">Public: listed in Discover</option><option value="unlisted">Unlisted: only people with the link</option>
          </select>
        </label>
        {!editing && (
          <fieldset className="card stack">
            <legend>Tickets</legend>
            {types.map((t, i) => (
              <div className="ticket-edit" key={i}>
                <input value={t.name} placeholder="Ticket name" maxLength={60} onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                <label className="mini"><span>Price ₦</span><input type="number" min={0} step={50} value={t.price} disabled={!PAYMENTS_ENABLED}
                  onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} /></label>
                <label className="mini"><span>How many</span><input type="number" min={1} value={t.quantity} onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} /></label>
                {types.length > 1 && <button type="button" className="icon-btn" aria-label="Remove ticket" onClick={() => setTypes(types.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>}
              </div>
            ))}
            <button type="button" className="link" onClick={() => setTypes([...types, { name: "", price: "0", quantity: "50" }])}>+ Add ticket type</button>
            {!PAYMENTS_ENABLED && <small className="muted">Paid tickets are switched off until payments are set up and tested.</small>}
          </fieldset>
        )}
        <button className="btn primary block lg" disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Create draft"}</button>
      </form>
    </Shell>
  );
}
