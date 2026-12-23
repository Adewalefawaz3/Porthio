// "dark" (default), "light" or "system" (follows the phone or computer setting).
export type ThemePref = "dark" | "light" | "system";
export function getTheme(): ThemePref {
  try { const v = localStorage.getItem("gst_theme"); return v === "light" || v === "system" ? v : "dark"; } catch { return "dark"; }
}
const sysDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
export function applyTheme(t?: string) {
  const pref = (t || getTheme()) as ThemePref;
  const v = pref === "system" ? (sysDark() ? "dark" : "light") : pref;
  document.documentElement.dataset.theme = v;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", v === "dark" ? "#0B0C0E" : "#FFFFFF");
}
if (typeof matchMedia === "function") {
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (getTheme() === "system") applyTheme(); }); } catch { /* old browsers */ }
}
