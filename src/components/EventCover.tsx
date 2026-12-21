import { posterUrl } from "../lib/supabase";
import { eventCat } from "../lib/categories";

/** Event poster, or a designed cover from the event's category when there's no poster. */
export default function EventCover({ title, poster, category, className = "", big }: { title: string; poster?: string | null; category?: string | null; className?: string; big?: boolean }) {
  const img = posterUrl(poster);
  if (img) return <img className={"cover-img " + className} src={img} alt="" loading="lazy" decoding="async" />;
  const c = eventCat(category);
  return (
    <div className={"cover-fallback " + (big ? "big " : "") + className} style={{ background: c.grad }} aria-hidden>
      <span className="cf-icon">{c.icon}</span>
      <span className="cf-title">{title}</span>
      <span className="cf-cat">{c.label}</span>
    </div>
  );
}
