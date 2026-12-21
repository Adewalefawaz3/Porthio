import { GROUP_CATS, GROUP_CAT_SECTIONS } from "../lib/categories";

/** A compact drop-down list of categories, grouped into sections, instead of showing every option at once. */
export function CategorySelect({ value, onChange, allLabel, placeholder = "Choose a category", id }: {
  value: string; onChange: (v: string) => void; allLabel?: string; placeholder?: string; id?: string;
}) {
  return (
    <div className="cat-select">
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Category">
        {allLabel ? <option value="">{allLabel}</option> : <option value="" disabled>{placeholder}</option>}
        {GROUP_CAT_SECTIONS.map((s) => (
          <optgroup key={s} label={s}>
            {GROUP_CATS.filter((c) => c.section === s).map((c) => <option key={c.id} value={c.id}>{c.icon}  {c.label}</option>)}
          </optgroup>
        ))}
      </select>
      <svg className="cat-caret" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </div>
  );
}
