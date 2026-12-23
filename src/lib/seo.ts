import { useEffect } from "react";

const DEFAULT_TITLE = "Porthio · Group chats, communities and event tickets";
const DEFAULT_DESC = "Porthio is where Nigerian students and communities chat, plan and party: group chats, communities and event tickets with a QR pass. Works in any browser, no phone number needed.";

/** Sets the browser/search title (and description) for a screen. */
export function usePageMeta(title?: string | null, description?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · Porthio` : DEFAULT_TITLE;
    const m = document.querySelector('meta[name="description"]');
    if (m) m.setAttribute("content", description ? description.slice(0, 200) : DEFAULT_DESC);
  }, [title, description]);
}
