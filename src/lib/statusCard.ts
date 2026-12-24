// Makes a 1080×1920 picture of an event for WhatsApp Status / Instagram Stories, then opens the
// phone's share sheet (or downloads it on a computer). Everything is drawn in the browser.
import { posterUrl } from "./supabase";
import { dateTime } from "./util";

type Ev = { id: string; title: string; starts_at: string; venue?: string | null; school?: string | null; poster_path?: string | null };

function loadImg(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(/\s+/); const lines: string[] = []; let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}

export async function statusImage(e: Ev, price: string): Promise<Blob> {
  const W = 1080, H = 1920, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  await document.fonts?.ready;
  x.fillStyle = "#0B0C0E"; x.fillRect(0, 0, W, H);
  const src = posterUrl(e.poster_path);
  let img: HTMLImageElement | null = null;
  if (src) img = await loadImg(src).catch(() => null);
  if (img) {
    // blurred full-bleed backdrop, then the poster itself
    x.save(); x.filter = "blur(40px) brightness(.55)";
    const s = Math.max(W / img.width, H / img.height); x.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    x.restore();
    const pw = 860, ph = Math.min(1080, (img.height / img.width) * pw), px = (W - pw) / 2, py = 150;
    x.save(); x.beginPath(); x.roundRect(px, py, pw, ph, 40); x.clip(); x.drawImage(img, px, py, pw, ph); x.restore();
  } else {
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#FF4A0D"); g.addColorStop(.55, "#FF7A12"); g.addColorStop(1, "#FF9E1F");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  // text panel
  const top = img ? 1290 : 700;
  const shade = x.createLinearGradient(0, top - 200, 0, H); shade.addColorStop(0, "rgba(11,12,14,0)"); shade.addColorStop(.25, "rgba(11,12,14,.92)"); shade.addColorStop(1, "rgba(11,12,14,1)");
  x.fillStyle = shade; x.fillRect(0, top - 200, W, H - top + 200);
  x.fillStyle = "#fff"; x.font = "800 76px Poppins, sans-serif";
  const lines = wrap(x, e.title, 920).slice(0, 3);
  lines.forEach((l, i) => x.fillText(l, 80, top + 20 + i * 88));
  let y = top + 20 + lines.length * 88 + 20;
  x.font = "500 40px Inter, sans-serif"; x.fillStyle = "#D4D5DA";
  x.fillText("📅 " + dateTime(e.starts_at), 80, y); y += 60;
  const place = [e.venue, e.school].filter(Boolean).join(" · ");
  if (place) { wrap(x, "📍 " + place, 920).slice(0, 2).forEach((l) => { x.fillText(l, 80, y); y += 56; }); }
  if (price) { x.font = "700 44px Poppins, sans-serif"; x.fillStyle = "#FF9E1F"; x.fillText(price, 80, y + 10); y += 70; }
  // call to action
  x.fillStyle = "#FF5A1F"; x.beginPath(); x.roundRect(80, H - 250, W - 160, 120, 60); x.fill();
  x.fillStyle = "#fff"; x.font = "700 44px Poppins, sans-serif"; x.textAlign = "center";
  x.fillText("Get tickets on porthio.com", W / 2, H - 175);
  x.font = "500 30px Inter, sans-serif"; x.fillStyle = "#9A9CA4";
  x.fillText(`porthio.com/e/${e.id.slice(0, 8)}…  ·  link in the caption`, W / 2, H - 80);
  return new Promise((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.9));
}

/** Share sheet with the picture + link (WhatsApp → My status). Falls back to downloading the picture. */
export async function shareStatus(e: Ev, price: string, link: string) {
  const blob = await statusImage(e, price);
  const file = new File([blob], `porthio-${e.id.slice(0, 8)}.jpg`, { type: "image/jpeg" });
  const text = `${e.title} · ${dateTime(e.starts_at)}\nTickets: ${link}`;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: e.title }); return "shared"; } catch { return "cancelled"; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  try { await navigator.clipboard?.writeText(text); } catch { /* ignore */ }
  return "downloaded";
}
