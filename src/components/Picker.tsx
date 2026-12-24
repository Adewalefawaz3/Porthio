// Searchable dropdown for long lists (schools, faculties, departments). Opens a sheet with a search box
// and grouped options; if what you need isn't listed, you can use exactly what you typed.
import { useEffect, useMemo, useState } from "react";
import { Icon, Sheet } from "./ui";

export type PickGroup = { label: string; items: string[] };

export function Picker({ label, value, onChange, groups, placeholder, title, allowCustom = true, hint }: {
  label: string; value: string; onChange: (v: string) => void; groups: PickGroup[];
  placeholder?: string; title?: string; allowCustom?: boolean; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => groups.map((g) => ({ label: g.label, items: words.length ? g.items.filter((i) => { const l = i.toLowerCase(); return words.every((w) => l.includes(w)); }) : g.items }))
    .filter((g) => g.items.length), [groups, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = shown.reduce((n, g) => n + g.items.length, 0);
  const exact = groups.some((g) => g.items.some((i) => i.toLowerCase() === q.trim().toLowerCase()));
  const pick = (v: string) => { onChange(v); setOpen(false); };
  return (
    <div className="field">
      <span>{label}</span>
      <button type="button" className={"picker-btn" + (value ? "" : " picker-empty")} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="grow ellipsis">{value || placeholder || "Choose"}</span>
        <Icon name="chevron" size={16} />
      </button>
      {hint && <small className="muted">{hint}</small>}
      <Sheet open={open} title={title || label} onClose={() => setOpen(false)}>
        <div className="stack picker">
          <label className="search-pill"><Icon name="search" size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search" aria-label={"Search " + label} /></label>
          {allowCustom && q.trim().length >= 2 && !exact && (
            <button type="button" className="menu-row picker-custom" onClick={() => pick(q.trim())}>
              <span className="tile t-orange"><Icon name="plus" size={16} /></span>
              <span className="grow"><strong>Use “{q.trim()}”</strong><small className="muted">If yours isn't in the list</small></span>
            </button>
          )}
          {value && <button type="button" className="link small" onClick={() => pick("")}>Clear</button>}
          <div className="picker-list">
            {shown.map((g) => (
              <div key={g.label}>
                {groups.length > 1 && <small className="menu-label">{g.label} · {g.items.length}</small>}
                {g.items.map((i) => (
                  <button type="button" key={g.label + i} className={"picker-opt" + (i === value ? " on" : "")} onClick={() => pick(i)}>
                    <span className="grow">{i}</span>{i === value && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
            ))}
            {total === 0 && <p className="muted small">Nothing matches{allowCustom ? ". Use what you typed with the button above." : "."}</p>}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
