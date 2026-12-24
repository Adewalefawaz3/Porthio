import { supabase } from "../lib/supabase";
// Blue tick for organisers the Porthio team has checked.
export function Verified({ size = 16 }: { size?: number }) {
  return (
    <span className="verified" title="Verified by Porthio" aria-label="Verified by Porthio" role="img">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><path fill="#1D9BF0" d="M12 1.5l2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3 1 3-2.6 1.9-1 3-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3L2.6 15.8l1-3-1-3L5.2 7.9l1-3 3.2.1z" /><path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}
export const videoUrl = (path?: string | null) => path ? supabase.storage.from("event-videos").getPublicUrl(path).data.publicUrl : null;
