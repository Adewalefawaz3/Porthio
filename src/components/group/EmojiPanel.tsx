import { useState } from "react";
import { EMOJI_SETS, recentEmoji, rememberEmoji } from "../../lib/emoji";

/** Emoji keyboard: tabs along the top, a scrollable grid below. */
export function EmojiPanel({ onPick, className = "" }: { onPick: (e: string) => void; className?: string }) {
  const recents = recentEmoji();
  const [tab, setTab] = useState(recents.length ? "recent" : "smileys");
  const sets = [...(recents.length ? [{ id: "recent", label: "Recent", icon: "🕘", list: recents.join(" ") }] : []), ...EMOJI_SETS];
  const cur = sets.find((s) => s.id === tab) || sets[0];
  return (
    <div className={"emoji-panel " + className} onMouseDown={(e) => e.preventDefault()}>
      <div className="ep-tabs" role="tablist">
        {sets.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === cur.id} aria-label={s.label} title={s.label}
            className={s.id === cur.id ? "on" : ""} onClick={() => setTab(s.id)}>{s.icon}</button>
        ))}
      </div>
      <div className="ep-grid" key={cur.id}>
        {cur.list.split(" ").filter(Boolean).map((e, i) => (
          <button key={e + i} type="button" onClick={() => { rememberEmoji(e); onPick(e); }}>{e}</button>
        ))}
      </div>
    </div>
  );
}
