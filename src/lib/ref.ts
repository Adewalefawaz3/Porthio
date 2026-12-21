// Promoter links: ?ref=CODE on any page is remembered for 30 days so the
// ticket can be credited to whoever shared the link.
const KEY = "porthio_ref";
export function captureRef() {
  try {
    const code = new URLSearchParams(location.search).get("ref");
    if (code && /^[A-Za-z0-9]{4,12}$/.test(code)) localStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), at: Date.now() }));
  } catch { /* ignore */ }
}
export function getRef(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v && Date.now() - v.at < 30 * 864e5) return v.code;
  } catch { /* ignore */ }
  return null;
}
export const withRef = (url: string, code?: string | null) => code ? `${url}${url.includes("?") ? "&" : "?"}ref=${code}` : url;
