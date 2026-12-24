import { useEffect } from "react";

const DEFAULT_TITLE = "Porthio · Your campus in one tab: chats, past questions and events";
const DEFAULT_DESC = "Porthio is your campus in one tab: class and hostel group chats, past questions and notes from your department, campus ideas and event tickets. Works in any browser, no phone number needed.";

/** Sets the browser/search title (and description) for a screen. */
export function usePageMeta(title?: string | null, description?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · Porthio` : DEFAULT_TITLE;
    const m = document.querySelector('meta[name="description"]');
    if (m) m.setAttribute("content", description ? description.slice(0, 200) : DEFAULT_DESC);
  }, [title, description]);
}
