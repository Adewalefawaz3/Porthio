import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { PAYMENTS_ENABLED, errText, posterUrl, supabase } from "../lib/supabase";
import { fromLocalInput, naira, toLocalInput } from "../lib/util";
import { BoardingPass, DateRail, mapsUrl } from "./EventPage";
import EventCover from "../components/EventCover";
import { EVENT_CATS } from "../lib/categories";
import { shrinkImage } from "../lib/image";

type TT = { id?: string; name: string; price: string; quantity: string };

export default function EventForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const editing = !!id;
  const [loading, setLoading] = useState(editing);
  const [f, setF] = useState({ title: "", description: "", venue: "", school: "", starts: "", ends: "", visibility: "public", poster_path: "" as string | null, category: "" });
  const [types, setTypes] = useState<TT[]>([{ name: "Free entry", price: "0", quantity: "100" }]);
  const [poster, setPoster] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
      if (!e) { toast("Event not found", "err"); return nav("/events"); }
      setF({ title: e.title, description: e.description || "", venue: e.venue || "", school: e.school || "", starts: toLocalInput(e.starts_at), ends: toLocalInput(e.ends_at), visibility: e.visibility, poster_path: e.poster_path, category: e.category || "" });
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
        starts_at: fromLocalInput(f.starts), ends_at: fromLocalInput(f.ends), visibility: f.visibility, category: f.category || null };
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
        let blob: Blob = poster; let type = poster.type;
        try { blob = await shrinkImage(poster, 1600, 0.85); type = "image/jpeg"; } catch { /* upload original */ }
        const path = `${eventId}/poster-${Date.now()}.${type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg"}`;
        const { error: up } = await supabase.storage.from("event-posters").upload(path, blob, { contentType: type, upsert: false, cacheControl: "31536000" });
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
  const steps = editing ? ["Basics", "Time & place", "Review"] : ["Basics", "Time & place", "Tickets", "Review"];
  const last = steps.length - 1;
  const stepName = steps[step];
  function next() {
    if (stepName === "Basics" && f.title.trim().length < 3) return toast("Give your event a title (3+ characters)", "err");
    if (stepName === "Time & place" && (!f.starts || !f.ends || f.ends <= f.starts)) return toast("Check the start and end times", "err");
    if (stepName === "Tickets" && !types.some((t) => t.name.trim())) return toast("Add at least one ticket", "err");
    setStep(step + 1); window.scrollTo(0, 0);
  }
  const back = () => (step === 0 ? nav(editing ? `/e/${id}/manage` : "/events") : setStep(step - 1));

  return (
    <Shell hideNav>
      <PageHead title={editing ? "Edit event" : "Create event"} back={back} action={<span className="muted small">{step + 1}/{steps.length}</span>} />
      <form className="page narrow stack wizard" onSubmit={(e) => { e.preventDefault(); if (step < last) next(); else save(e); }}>
        <div className="steps" aria-hidden>{steps.map((n, i) => <span key={n} className={i <= step ? "on" : ""} />)}</div>
        <div className="step-head">
          <h2>{{ "Basics": "The basics", "Time & place": "Time and location", "Tickets": "Tickets and pricing", "Review": "Review and create" }[stepName]}</h2>
          <p className="muted">{{ "Basics": "Name, poster and description. You can always edit later.", "Time & place": "A clear time and place helps people plan.", "Tickets": "Add at least one ticket: free or paid. You can add more later.", "Review": editing ? "Check everything, then save." : "Your event is saved as a draft. From the next screen, send it for a quick review and it goes live once approved." }[stepName]}</p>
        </div>

        {stepName === "Basics" && <>
          <label className="poster-pick">
            {img ? <img src={img} alt="Poster preview" /> : <span className="pp-empty"><span className="tile t-orange"><Icon name="plus" /></span><strong>Add a poster</strong><small className="muted">JPG or PNG, under 3 MB. Portrait looks best.</small></span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setPoster(e.target.files?.[0] || null)} />
          </label>
          <label className="field"><span>Event name</span><input value={f.title} onChange={set("title")} maxLength={120} placeholder="e.g. Freshers' Night 2027" required autoFocus /></label>
          <label className="field"><span>Description</span><textarea rows={5} value={f.description} onChange={set("description")} maxLength={4000} placeholder="What should people expect? Dress code, lineup, what to bring..." /></label>
          <div className="field"><span>Category</span>
            <div className="chips wrap-chips">
              {EVENT_CATS.map((c) => <button type="button" key={c.id} className={"chip" + (f.category === c.id ? " on" : "")} onClick={() => setF({ ...f, category: c.id })}>{c.icon} {c.label}</button>)}
            </div>
          </div>
          <div className="field"><span>Who can find it</span>
            <div className="choice-grid">
              <button type="button" className={"choice-card" + (f.visibility === "public" ? " on" : "")} onClick={() => setF({ ...f, visibility: "public" })}><Icon name="search" /><strong>Public</strong><small>Listed in Discover</small></button>
              <button type="button" className={"choice-card" + (f.visibility === "unlisted" ? " on" : "")} onClick={() => setF({ ...f, visibility: "unlisted" })}><Icon name="link" /><strong>Unlisted</strong><small>Only people with the link</small></button>
            </div>
          </div>
        </>}

        {stepName === "Time & place" && <>
          <label className="field"><span>Starts</span><input type="datetime-local" value={f.starts} onChange={set("starts")} required /></label>
          <label className="field"><span>Ends</span><input type="datetime-local" value={f.ends} onChange={set("ends")} required /></label>
          <small className="muted">Times are Nigeria time (WAT).</small>
          <label className="field"><span>Venue</span><input value={f.venue} onChange={set("venue")} maxLength={160} placeholder="e.g. Main Auditorium, Ilorin" /></label>
          <label className="field"><span>School or city <em className="opt-pill">Optional</em></span><input value={f.school} onChange={set("school")} maxLength={80} placeholder="Helps people nearby find it" /></label>
          {f.venue && <a className="link small" href={mapsUrl([f.venue, f.school].filter(Boolean).join(", "))} target="_blank" rel="noreferrer">Check this place on Google Maps ↗</a>}
        </>}

        {stepName === "Tickets" && <>
          {types.map((t, i) => (
            <div className="card stack" key={i}>
              <div className="row between"><strong>Ticket {i + 1}</strong>{types.length > 1 && <button type="button" className="icon-btn" aria-label="Remove ticket" onClick={() => setTypes(types.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>}</div>
              <label className="field"><span>Name</span><input value={t.name} placeholder="e.g. Regular, VIP, Early bird" maxLength={60} onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></label>
              <div className="row gap">
                <label className="field grow"><span>Price (₦)</span><input type="number" inputMode="numeric" min={0} step={50} value={t.price} disabled={!PAYMENTS_ENABLED}
                  onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} /></label>
                <label className="field grow"><span>How many</span><input type="number" inputMode="numeric" min={1} value={t.quantity} onChange={(e) => setTypes(types.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))} /></label>
              </div>
            </div>
          ))}
          <button type="button" className="btn" onClick={() => setTypes([...types, { name: "", price: "0", quantity: "50" }])}><Icon name="plus" size={18} /> Add another ticket</button>
          <div className="notice">{PAYMENTS_ENABLED ? "Paid tickets: Porthio keeps 4% per ticket and Paystack pays the rest straight to your bank. Free tickets have no fee." : "Free tickets only for now. Paid tickets switch on once payments are set up."}</div>
        </>}

        {stepName === "Review" && (
          <div className="review">
            <div className="ev-hero">
              {f.starts && <DateRail iso={fromLocalInput(f.starts)} />}
              <div className="ev-poster">{img ? <img src={img} alt="" /> : <EventCover title={f.title || "Your event"} category={f.category} big />}</div>
            </div>
            <h1 className="ev-title">{f.title}</h1>
            {f.starts && f.ends && <BoardingPass start={fromLocalInput(f.starts)} end={fromLocalInput(f.ends)} venue={f.venue || null} school={f.school || null} />}
            {!editing && <div className="stack">{types.filter((t) => t.name.trim()).map((t, i) => (
              <div className="tix" key={i}><div className="tix-main"><strong>{t.name}</strong><small className="muted">{t.quantity} available</small></div><div className="tix-cut" /><div className="tix-side"><b>{naira(Math.round(Number(t.price || 0) * 100))}</b></div></div>
            ))}</div>}
            <small className="muted">{f.visibility === "public" ? "Public: listed in Discover once published." : "Unlisted: only people with the link can see it."}</small>
          </div>
        )}

        <div className="wizard-bar">
          {step > 0 && <button type="button" className="btn lg" onClick={back}>Back</button>}
          <button className="btn primary lg grow-btn" disabled={busy}>{busy ? "Saving..." : step < last ? "Continue" : editing ? "Save changes" : "Create draft"}</button>
        </div>
      </form>
    </Shell>
  );
}
