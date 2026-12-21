export function applyTheme(t?: string) {
  let v = t;
  if (!v) { try { v = localStorage.getItem("gst_theme") || "light"; } catch { v = "light"; } }
  document.documentElement.dataset.theme = v;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", v === "dark" ? "#111315" : "#F26A2C");
}
