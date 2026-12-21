export function getTheme() {
  try { return localStorage.getItem("gst_theme") || "dark"; } catch { return "dark"; }
}
export function applyTheme(t?: string) {
  const v = t || getTheme();
  document.documentElement.dataset.theme = v;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", v === "dark" ? "#0B0C0E" : "#FFFFFF");
}
