import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { Icon, Spinner, toast } from "../components/ui";
import { PAYMENTS_ENABLED, errText, posterUrl, supabase } from "../lib/supabase";
import { fromLocalInput, naira, toLocalInput } from "../lib/util";
import { BoardingPass, DateRail } from "./EventPage";
import EventCover from "../components/EventCover";
import { EVENT_CATS } from "../lib/categories";
import { shrinkImage } from "../lib/image";
import { MapPicker } from "../components/EventMap";
import { useAuth } from "../lib/auth";

type TT = { id?: string; name: string; price: string; quantity: string };

export default function EventForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const editing = !!id;
  const [loading, setLoading] = useState(editing);
  const [f, setF] = useState({ title: "", description: "", venue: "", school: "", starts: "", ends: "", visibility: "public", poster_path: "" as string | null, category: "", lat: null as number | null, lng: null as number | null });
  const { session } = useAuth();
  const [hasPayout, setHasPayout] = useState<boolean | null>(null);
  useEffect(() => { if (session) supabase.from("organizer_payouts").select("user_id").eq("user_id", session.user.id).maybeSingle().then(({ data }) => setHasPayout(!!data)); }, [session]);
  const [types, setTypes] = useState<TT[]>([{ name: "Free entry", price: "0", quantity: "100" }]);
  const [poster, setPoster] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [videoPath, setVideoPath] = useState<string | null>(null);
  async function pickVideo(file: File | null) {
    if (!file) return setVideo(null);
    if (file.size > 25 * 1024 * 1024) return toast("The video must be under 25 MB. Trim it or lower the quality.", "err");
    const secs = await new Promise<number>((res) => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(0); v.src = URL.createObjectURL(file); });
    if (secs > 31) return toast(`That video is ${Math.round(secs)} seconds. Keep previews to 30 seconds or less.`, "err");
    setVideo(file);
  }
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
      if (!e) { toast("Event not found", "err"); return nav("/events"); }
      setF({ title: e.title, description: e.description || "", venue: e.venue || "", school: e.school || "", starts: toLocalInput(e.starts_at), ends: toLocalInput(e.ends_at), visibility: e.visibility, poster_path: e.poster_path, category: e.category || "", lat: e.lat ?? null, lng: e.lng ?? null });
      setVideoPath(e.video_path || null);
      setLoading(false);
    })();
  }, [id, nav]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent, submit = false) {
    e.preventDefault();
    if (!f.starts || !f.ends || f.ends <= f.starts) return toast("Check the start and end times", "err");
    if (poster && poster.size > 3 * 1024 * 1024) return toast("Poster must be under 3 MB", "err");
    setBusy(true);
    try {
      const row = { title: f.title.trim(), description: f.description.trim() || null, venue: f.venue.trim() || null, school: f.school.trim() || null,
        starts_at: fromLocalInput(f.starts), ends_at: fromLocalInput(f.ends), visibility: f.visibility, category: f.category || null, lat: f.lat, lng: f.lng };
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
      if (video && eventId) {
        const ext = video.type === "video/webm" ? "webm" : video.type === "video/quicktime" ? "mov" : "mp4";
        const path = `${eventId}/preview-${Date.now()}.${ext}`;
        const { error: up } = await supabase.storage.from("event-videos").upload(path, video, { contentType: video.type || "video/mp4", upsert: false, cacheControl: "31536000" });
        if (up) toast("Event saved, but the video failed: " + up.message, "err");
        else await supabase.from("events").update({ video_path: path }).eq("id", eventId);
      } else if (editing && videoPath === null && eventId) {
        await supabase.from("events").update({ video_path: null }).eq("id", eventId);
      }
      if (submit && !editing) {
        const paid = types.some((t) => Number(t.price || 0) > 0);
        if (paid && !hasPayout) {
          toast("Draft saved. Add your payout account, then send it for review.", "ok");
          return nav(`/me/payouts?next=${encodeURIComponent(`/e/${eventId}/manage`)}`, { replace: true });
        }
        const { error: e3 } = await supabase.from("events").update({ status: "published" }).eq("id", eventId!);
        if (e3) { toast("Draft saved, but it couldn't be sent for review: " + errText(e3), "err"); return nav(`/e/${eventId}/manage`, { replace: true }); }
        toast("Sent for review. We'll let you know once it's live.", "ok");
        return nav(`/e/${eventId}/manage`, { replace: true });
      }
      toast(editing ? "Saved" : "Saved as a draft. Send it for review from Manage when you're ready.", "ok");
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
      <form className="page narrow stack wizard" onSubmit={(e) => { e.preventDefault(); if (step < last) next(); else save(e, !editing); }}>
        <div className="steps" aria-hidden>{steps.map((n, i) => <span key={n} className={i <= step ? "on" : ""} />)}</div>
        <div className="step-head">
          <h2>{{ "Basics": "The basics", "Time & place": "Time and location", "Tickets": "Tickets and pricing", "Review": "Review and create" }[stepName]}</h2>
          <p className="muted">{{ "Basics": "Name, poster and description. You can always edit later.", "Time & place": "A clear time and place helps people plan.", "Tickets": "Add at least one ticket: free or paid. You can add more later.", "Review": editing ? "Check everything, then save." : "Send it for a quick review and it goes live once approved, usually within a few hours. Or save it as a draft and finish later." }[stepName]}</p>
        </div>

        {stepName === "Basics" && <>
          <label className="poster-pick">
            {img ? <img src={img} alt="Poster preview" /> : <span className="pp-empty"><span className="tile t-orange"><Icon name="plus" /></span><strong>Add a poster</strong><small className="muted">JPG or PNG, under 3 MB. Portrait looks best.</small></span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setPoster(e.target.files?.[0] || null)} />
          </label>
          <div className="field"><span>Short video preview <em className="opt-pill">Optional</em></span>
            <label className="btn block video-pick">
              <Icon name="play" size={16} /> {video ? `${video.name} · ${(video.size / 1048576).toFixed(1)} MB` : videoPath ? "Replace the preview video" : "Add a video (up to 30 seconds)"}
              <input type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={(e) => pickVideo(e.target.files?.[0] || null)} />
            </label>
            {(video || videoPath) && <button type="button" className="link small" onClick={() => { setVideo(null); setVideoPath(null); }}>Remove video</button>}
            <small className="muted">It plays in the swipe feed and on your event page. Up to 25 MB; a vertical phone video looks best.</small>
          </div>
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
          <label className="field"><span>Venue</span><input value={f.venue} onChange={set("venue")} maxLength={160} placeholder="e.g. Main Auditorium, Unilorin" autoComplete="off" /></label>
          <div className="field"><span>Pin it on the map <em className="opt-pill">Optional</em></span>
            <MapPicker query={f.venue} value={f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : null}
              onChange={(p, place) => setF((cur) => ({ ...cur, lat: p ? p.lat : null, lng: p ? p.lng : null,
                venue: place?.name && (!cur.venue || cur.venue.length < 3) ? place.name : cur.venue,
                school: place?.area && !cur.school ? place.area.slice(0, 80) : cur.school }))} />
            <small className="muted">Pick a suggestion or tap the map. Guests get a map and directions on the event page.</small>
          </div>
          <label className="field"><span>School or city <em className="opt-pill">Optional</em></span><input value={f.school} onChange={set("school")} maxLength={80} placeholder="e.g. Ilorin, Kwara" /></label>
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

        {stepName === "Review" && !editing && types.some((t) => Number(t.price || 0) > 0) && hasPayout === false && (
          <div className="notice review-gate"><b>One more step for paid tickets:</b> add the bank account your ticket money goes to. "Send for review" saves your draft and takes you there.</div>
        )}
        <div className="wizard-bar">
          {step > 0 && step < last && <button type="button" className="btn lg" onClick={back}>Back</button>}
          {step === last && !editing && <button type="button" className="btn lg ghost-btn" disabled={busy} onClick={(e) => save(e as unknown as React.FormEvent, false)}>Save draft</button>}
          {step === last && editing && <button type="button" className="btn lg" onClick={back}>Back</button>}
          <button className="btn primary lg grow-btn" disabled={busy}>{busy ? "Saving…" : step < last ? "Continue" : editing ? "Save changes" : "Send for review"}</button>
        </div>
      </form>
    </Shell>
  );
}
