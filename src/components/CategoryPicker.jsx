import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Icon } from "./icons.jsx";

const sevTone = {
  danger: "text-danger",
  warn: "text-warn",
  info: "text-brand",
};

// Common Feature is a different kind of check from everything else here: the
// rest look for problems in the code, this one reports whether a feature is
// present. It gets its own section so it is not lost among 20 security
// categories — it was previously last in the list and easy to miss.
const FEATURE_CAT = "common-feature";

/**
 * Pattern category selector.
 * value: array of selected category ids (empty array = "all").
 * onChange(nextArray)
 */
export default function CategoryPicker({ value = [], onChange }) {
  const [catalog, setCatalog] = useState(null);

  useEffect(() => {
    api.get("/patterns").then(setCatalog).catch(() => setCatalog({ categories: [], patterns: [] }));
  }, []);

  if (!catalog) return <p className="text-muted text-sm">Loading patterns…</p>;

  const allSelected = value.length === 0;
  const allIds = catalog.categories.map((c) => c.id);

  // An empty array is a SENTINEL meaning "every category" — that is the contract
  // the scanner expects (scanRunner treats an empty array as "scan everything").
  // So a click has to expand the sentinel into the real list before toggling:
  // building a Set straight from `[]` made the first click turn "all selected"
  // into "only the one you clicked".
  const toggle = (id) => {
    const set = new Set(allSelected ? allIds : value);
    if (set.has(id)) {
      // Hold the last one. "None" cannot be expressed — an empty array means
      // "all" downstream — so removing it would wrap straight back to
      // everything selected, which reads as the switch doing nothing.
      if (set.size === 1) return;
      set.delete(id);
    } else {
      set.add(id);
    }
    // Collapse back to the sentinel once everything is selected again, so the
    // header keeps reading "Scanning ALL pattern categories".
    onChange(set.size === allIds.length ? [] : [...set]);
  };
  const patternsIn = (catId) => catalog.patterns.filter((p) => p.category === catId);

  const tile = (cat) => {
    const active = allSelected || value.includes(cat.id);
    const pats = patternsIn(cat.id);
    return (
      <button
        key={cat.id}
        type="button"
        onClick={() => toggle(cat.id)}
        className={`text-left p-3 rounded-xl border transition ${
          active ? "border-brand bg-brand/10" : "border-line hover:border-line2"
        }`}
      >
        <div className="flex items-center gap-2">
          <span className={`w-4 h-4 grid place-items-center rounded border ${active ? "bg-brand border-brand text-[#07101f]" : "border-line2"}`}>
            {active && <Icon name="check" className="w-3 h-3" />}
          </span>
          <span className="text-sm font-medium text-ink flex-1 min-w-0 truncate">{cat.name}</span>
          <span className="text-[10px] font-bold text-brand bg-brand/10 rounded-full px-2 py-0.5 shrink-0">{pats.length}</span>
        </div>
        <p className="text-[11px] text-muted mt-1.5 pl-6">
          {pats.slice(0, 4).map((p, i) => (
            <span key={p.id} className={sevTone[p.severity]}>
              {p.name}{i < Math.min(pats.length, 4) - 1 ? ", " : ""}
            </span>
          ))}
          {pats.length > 4 && <span className="text-muted"> +{pats.length - 4} more</span>}
        </p>
      </button>
    );
  };

  const featureCats = catalog.categories.filter((c) => c.id === FEATURE_CAT);
  const otherCats = catalog.categories.filter((c) => c.id !== FEATURE_CAT);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs text-dim">
          {allSelected ? "Scanning ALL pattern categories" : `${value.length} categor${value.length === 1 ? "y" : "ies"} selected`}
          <span className="text-muted"> · {catalog.categories.length} categories · {catalog.patterns.length} patterns</span>
        </p>
        <button type="button" className="text-xs text-brand hover:underline" onClick={() => onChange([])}>
          Select all
        </button>
      </div>

      {/* Feature checks first, in their own section. Only rendered when the
          category exists, so an installation without it looks exactly as before. */}
      {featureCats.length > 0 && (
        <div className="mb-4">
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <span className="text-[10px] font-bold tracking-[.09em] uppercase text-muted">Feature checks</span>
            <span className="text-[11px] text-muted">reports whether each feature exists in the repository</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">{featureCats.map(tile)}</div>
          <div className="border-t border-line mt-4" />
        </div>
      )}

      {featureCats.length > 0 && (
        <span className="block text-[10px] font-bold tracking-[.09em] uppercase text-muted mb-2">
          Security &amp; quality patterns
        </span>
      )}
      <div className="grid sm:grid-cols-2 gap-2">{otherCats.map(tile)}</div>
    </div>
  );
}
