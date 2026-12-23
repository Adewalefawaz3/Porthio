// Phone/computer notifications. With Web Push (lib/push) they arrive even when Porthio is closed.
import { subscribePush, unsubscribePush } from "./push";
export type NotifyState = "on" | "off" | "blocked" | "unsupported" | "install";

const KEY = "porthio.notify";
const isIOS = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

export function notifyState(): NotifyState {
  if (!("Notification" in window)) return isIOS() && !standalone() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  try { return localStorage.getItem(KEY) === "0" ? "off" : "on"; } catch { return "on"; }
}

export async function enableNotify(): Promise<NotifyState> {
  if (!("Notification" in window)) return notifyState();
  const p = await Notification.requestPermission();
  try { localStorage.setItem(KEY, p === "granted" ? "1" : "0"); } catch { /* ignore */ }
  if (p === "granted") {
    const push = await subscribePush();
    show("Notifications are on", push ? "You'll get alerts for messages, calls and ticket sales, even when Porthio is closed." : "You'll get alerts for new messages and calls while Porthio is open.", "/chats", "porthio-on");
  }
  return notifyState();
}
export function disableNotify() { try { localStorage.setItem(KEY, "0"); } catch { /* ignore */ } unsubscribePush(); }

export async function show(title: string, body: string, url: string, tag?: string, opts: { renotify?: boolean; requireInteraction?: boolean } = {}) {
  if (notifyState() !== "on") return false;
  const o: NotificationOptions & Record<string, unknown> = { body, tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url }, ...opts };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, o); return true; }
    const n = new Notification(title, o);
    n.onclick = () => { window.focus(); location.assign(url); n.close(); };
    return true;
  } catch { return false; }
}
