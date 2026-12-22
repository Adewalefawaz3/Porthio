import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Shell, PageHead } from "../components/Shell";
import { errText, rpc } from "../lib/supabase";
import { timeOnly } from "../lib/util";

type Result = { result: "ok" | "already" | "invalid" | "cancelled"; name?: string; ticket?: string; checked_in_at?: string; code?: string; by?: string };

export default function Scan() {
  const { id = "" } = useParams();
  const video = useRef<HTMLVideoElement>(null);
  const [camOn, setCamOn] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [code, setCode] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const last = useRef<{ v: string; t: number }>({ v: "", t: 0 });
  const busy = useRef(false);

  async function check(v: string) {
    const now = Date.now();
    if (busy.current || (v === last.current.v && now - last.current.t < 4000)) return;
    busy.current = true; last.current = { v, t: now };
    try { setErr(""); const r = await rpc<Result>("check_in", { _event: id, _token: v }); setRes(r); navigator.vibrate?.(r.result === "ok" ? 80 : [60, 60, 60]); }
    catch (e) { setErr(errText(e)); }
    busy.current = false;
  }

  useEffect(() => {
    if (!camOn) return;
    let stream: MediaStream | null = null; let stop = false; let raf = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const v = video.current!; v.srcObject = stream; await v.play();
        const Detector = (window as any).BarcodeDetector;
        const det = Detector ? new Detector({ formats: ["qr_code"] }) : null;
        const jsQR = det ? null : (await import("jsqr")).default;
        const canvas = document.createElement("canvas"); const c2d = canvas.getContext("2d", { willReadFrequently: true })!;
        const tick = async () => {
          if (stop) return;
          if (v.readyState >= 2) {
            try {
              let val: string | null = null;
              if (det) { const codes = await det.detect(v); val = codes[0]?.rawValue || null; }
              else if (jsQR) {
                canvas.width = Math.min(v.videoWidth, 640); canvas.height = Math.round(canvas.width * v.videoHeight / v.videoWidth);
                c2d.drawImage(v, 0, 0, canvas.width, canvas.height);
                val = jsQR(c2d.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data || null;
              }
              if (val) await check(val);
            } catch { /* keep scanning */ }
          }
          raf = window.setTimeout(tick, 250) as unknown as number;
        };
        tick();
      } catch { setCamErr("Camera not available. Allow camera access or type the 6-character code."); setCamOn(false); }
    })();
    return () => { stop = true; clearTimeout(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const tone = res?.result === "ok" ? "ok" : res?.result === "already" ? "warn" : "err";
  const title = { ok: "Checked in", already: "Already used", invalid: "Not a valid ticket", cancelled: "Ticket cancelled" }[res?.result || "invalid"];
  return (
    <Shell hideNav>
      <PageHead title="Scan tickets" back={`/e/${id}`} />
      <div className="page narrow stack">
        {res && (
          <div className={"scan-result " + tone} role="status">
            <strong>{title}</strong>
            {res.name && <span>{res.name} · {res.ticket}</span>}
            {res.result === "already" && res.checked_in_at && <span>This ticket was already used at {timeOnly(res.checked_in_at)}{res.by ? ` (scanned by ${res.by})` : ""}. Don't let them in again.</span>}
          </div>
        )}
        {err && <div className="notice err">{err}</div>}
        <div className="scanner">
          {camOn ? <video ref={video} playsInline muted /> : <button className="btn primary lg" onClick={() => { setCamErr(""); setCamOn(true); }}>Start camera</button>}
        </div>
        {camOn && <button className="btn" onClick={() => setCamOn(false)}>Stop camera</button>}
        {camErr && <p className="muted">{camErr}</p>}
        <form className="row gap" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { last.current = { v: "", t: 0 }; check(code.trim()); setCode(""); } }}>
          <input className="grow code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Backup code, e.g. K7PQ2X" maxLength={12} autoCapitalize="characters" />
          <button className="btn primary">Check</button>
        </form>
      </div>
    </Shell>
  );
}
