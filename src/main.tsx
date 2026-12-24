import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { startLiveSaver } from "./lib/live";
import { CONFIGURED } from "./lib/supabase";
import { applyTheme } from "./lib/theme";
import { captureRef } from "./lib/ref";
import "./styles.css";

applyTheme();
// After a new version goes live, old lazy-loaded screens disappear: reload once to pick up the new files.
window.addEventListener("vite:preloadError", (e) => {
  try { if (sessionStorage.getItem("porthio.reloaded")) return; sessionStorage.setItem("porthio.reloaded", "1"); } catch { /* ignore */ }
  e.preventDefault(); location.reload();
});
captureRef();

function Setup() {
  return (
    <div className="page narrow stack" style={{ paddingTop: 48 }}>
      <h1>Porthio is almost ready</h1>
      <p>This site was built without its Supabase settings. Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your hosting's environment variables, then redeploy. See README.md, step 3.</p>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{CONFIGURED ? <App /> : <Setup />}</React.StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").then(() => {
    // notifications already allowed: make sure this device is subscribed for alerts when Porthio is closed
    if ("Notification" in window && Notification.permission === "granted" && localStorage.getItem("porthio.notify") !== "0")
      import("./lib/push").then((m) => setTimeout(() => m.subscribePush(), 4000));
  }).catch(() => {}));
}

// close the live connection while Porthio sits in the background (see lib/live.ts)
startLiveSaver();
