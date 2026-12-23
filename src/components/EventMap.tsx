import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { Icon } from "./ui";

// Maps: OpenStreetMap tiles (free, with attribution; darkened with CSS in dark mode). Place search: OpenStreetMap Nominatim, Nigeria only.
// Leaflet is loaded only when a map is on screen.
type LatLng = { lat: number; lng: number };
export type Place = { name: string; area: string };

let leafletP: Promise<typeof Leaflet> | null = null;
function loadLeaflet() {
  if (!leafletP) leafletP = Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]).then(([m]) => (m as any).default || m);
  return leafletP;
}
const tiles = () => "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const NIGERIA: LatLng = { lat: 9.08, lng: 8.68 };

function pinIcon(L: typeof Leaflet) {
  return L.divIcon({ className: "", html: '<div class="map-pin"></div>', iconSize: [30, 30], iconAnchor: [15, 30] });
}

export const directionsUrl = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

async function nominatim(path: string) {
  const r = await fetch(`https://nominatim.openstreetmap.org/${path}${path.includes("?") ? "&" : "?"}format=jsonv2&accept-language=en`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error("search failed");
  return r.json();
}
const areaOf = (a: any) => [a?.suburb || a?.neighbourhood || a?.university || a?.college, a?.city || a?.town || a?.county || a?.state].filter(Boolean).join(", ");

/** Venue picker: suggestions for what's typed in the Venue box, tap the map to adjust, or use your location. */
export function MapPicker({ query, value, onChange }: { query: string; value: LatLng | null; onChange: (p: LatLng | null, place?: Place) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [none, setNone] = useState(false);
  const picked = useRef("");

  function place(p: LatLng, zoom?: number) {
    const Lf = L.current; if (!Lf || !map.current) return;
    if (!marker.current) {
      marker.current = Lf.marker([p.lat, p.lng], { icon: pinIcon(Lf), draggable: true }).addTo(map.current);
      marker.current.on("dragend", () => { const ll = marker.current!.getLatLng(); onChange({ lat: ll.lat, lng: ll.lng }); });
    } else marker.current.setLatLng([p.lat, p.lng]);
    map.current.setView([p.lat, p.lng], zoom || Math.max(map.current.getZoom(), 16));
  }

  useEffect(() => {
    let off = false;
    loadLeaflet().then((Lf) => {
      if (off || !box.current || map.current) return;
      L.current = Lf;
      const start = value || NIGERIA;
      map.current = Lf.map(box.current, { zoomControl: true, attributionControl: true }).setView([start.lat, start.lng], value ? 16 : 6);
      Lf.tileLayer(tiles(), { attribution: ATTR, maxZoom: 19 }).addTo(map.current);
      if (value) place(value, 16);
      map.current.on("click", (e: Leaflet.LeafletMouseEvent) => { place({ lat: e.latlng.lat, lng: e.latlng.lng }); onChange({ lat: e.latlng.lat, lng: e.latlng.lng }); });
    });
    return () => { off = true; map.current?.remove(); map.current = null; marker.current = null; };
  }, []);

  // suggestions for the venue being typed
  useEffect(() => {
    const q = query.trim();
    setNone(false);
    if (q.length < 3 || q === picked.current) { setResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      // very specific names ("Unilorin Main Auditorium") often aren't on the map: retry with fewer words
      let words = q.split(/\s+/), out: any[] = [];
      try {
        while (words.length && !out.length) {
          out = (await nominatim(`search?q=${encodeURIComponent(words.join(" "))}&countrycodes=ng&limit=5&addressdetails=1`)) || [];
          if (words.length <= 1) break;
          words = words.slice(0, -1);
        }
      } catch { out = []; }
      setResults(out); setNone(!out.length); setSearching(false);
    }, 700);
    return () => clearTimeout(t);
  }, [query]);

  function choose(r: any) {
    const p = { lat: Number(r.lat), lng: Number(r.lon) };
    picked.current = query.trim();
    setResults([]); place(p, 17);
    onChange(p, { name: r.name || String(r.display_name).split(",")[0], area: areaOf(r.address) });
  }
  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      place(p, 17);
      let area = "";
      try { area = areaOf((await nominatim(`reverse?lat=${p.lat}&lon=${p.lng}&zoom=16&addressdetails=1`)).address); } catch { /* fine */ }
      onChange(p, { name: "", area });
    }, () => {}, { enableHighAccuracy: true, timeout: 10000 });
  }

  return (
    <div className="stack tight">
      {searching && <small className="muted">Searching places…</small>}
      {none && !searching && !value && <small className="muted">No match on the map. Zoom in and tap the spot instead.</small>}
      {results.length > 0 && (
        <div className="place-results" role="listbox" aria-label="Places">
          {results.map((r) => <button type="button" key={r.place_id} onClick={() => choose(r)}><strong>{r.name || String(r.display_name).split(",")[0]}</strong><small>{String(r.display_name).split(",").slice(1, 4).join(",")}</small></button>)}
        </div>
      )}
      <div className="map-box"><div ref={box} style={{ height: "100%" }} />{!value && <span className="map-hint">Tap the map to drop a pin</span>}</div>
      <div className="map-tools">
        <button type="button" className="btn sm" onClick={locate}><Icon name="map" size={15} /> Use my location</button>
        {value && <button type="button" className="btn sm ghost" onClick={() => { marker.current?.remove(); marker.current = null; onChange(null); }}>Remove pin</button>}
      </div>
    </div>
  );
}

/** Small map on the event page with directions. */
export function MapView({ at, label }: { at: LatLng; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let m: Leaflet.Map | null = null; let off = false;
    loadLeaflet().then((Lf) => {
      if (off || !box.current) return;
      m = Lf.map(box.current, { zoomControl: false, scrollWheelZoom: false, dragging: !("ontouchstart" in window) }).setView([at.lat, at.lng], 16);
      Lf.tileLayer(tiles(), { attribution: ATTR, maxZoom: 19 }).addTo(m);
      Lf.marker([at.lat, at.lng], { icon: pinIcon(Lf), title: label }).addTo(m);
    });
    return () => { off = true; m?.remove(); };
  }, [at.lat, at.lng]);
  return (
    <div className="ev-map">
      <div className="map-box small"><div ref={box} style={{ height: "100%" }} /></div>
      <div className="map-tools">
        <a className="btn primary sm" href={directionsUrl(at)} target="_blank" rel="noreferrer"><Icon name="map" size={15} /> Get directions</a>
        <a className="btn sm" href={`https://www.google.com/maps/search/?api=1&query=${at.lat},${at.lng}`} target="_blank" rel="noreferrer">Open in Maps</a>
      </div>
    </div>
  );
}
