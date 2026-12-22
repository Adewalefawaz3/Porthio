// Data saver: photos in chats wait for a tap before downloading (data is expensive).
const KEY = "porthio.dataSaver";
export function dataSaver(): boolean { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } }
export function setDataSaver(on: boolean) { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ } }
