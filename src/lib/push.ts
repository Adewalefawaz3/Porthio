// Web Push: lets the server alert this phone/computer even when Porthio is closed.
import { rpc, supabase } from "./supabase";

const FLAG = "porthio.push";
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushActive = () => { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } };

function keyBytes(b64: string) {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Subscribe this browser and save it on the account. Safe to call again (refreshes the subscription). */
export async function subscribePush(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { data } = await supabase.functions.invoke("push", { body: { action: "key" } });
      if (!data?.key) return false;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.key) });
    }
    const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
    await rpc("save_push_subscription", { _endpoint: j.endpoint, _p256dh: j.keys.p256dh, _auth: j.keys.auth, _ua: navigator.userAgent.slice(0, 200) });
    try { localStorage.setItem(FLAG, "1"); } catch { /* ignore */ }
    return true;
  } catch { return false; }
}

export async function unsubscribePush() {
  try { localStorage.removeItem(FLAG); } catch { /* ignore */ }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await rpc("delete_push_subscription", { _endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch { /* ignore */ }
}

/** Ask the server to alert the rest of a group about a message I just sent (fire and forget). */
export function pushMessage(messageId: number) {
  supabase.functions.invoke("push", { body: { action: "message", message_id: messageId } }).catch(() => {});
}
export function pushCall(groupId: string, callId: string | null) {
  supabase.functions.invoke("push", { body: { action: "call", group_id: groupId, call_id: callId } }).catch(() => {});
}
