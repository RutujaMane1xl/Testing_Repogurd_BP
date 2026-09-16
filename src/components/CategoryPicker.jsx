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
 * value: array of selected category ids (empty array = "all"), or `null` for
 *        "nothing selected" — the state "Unselect all" leads to. `null` is a
 *        UI-only value: an owner must disable its Save / Start while it holds
 *        it (see `isNoneSelected`) and never send it, because downstream an
 *        empty list means every category.
 * onChange(nextValue)
 */
export const isNoneSelected = (value) => value === null;

export default function CategoryPicker({ value = [], onChange }) {
  const [catalog, setCatalog] = useState(null);

  useEffect(() => {
    api.get("/patterns").then(setCatalog).catch(() => setCatalog({ categories: [], patterns: [] }));
  }, []);

  if (!catalog) return <p className="text-muted text-sm">Loading patterns…</p>;

  const none = value === null;
  const allSelected = !none && value.length === 0;
  const allIds = catalog.categories.map((c) => c.id);

  // An empty array is a SENTINEL meaning "every category" — that is the contract
  // the scanner expects (scanRunner treats an empty array as "scan everything").
  // So a click has to expand the sentinel into the real list before toggling:
  // building a Set straight from `[]` made the first click turn "all selected"
  // into "only the one you clicked".
  const toggle = (id) => {
    const set = new Set(none ? [] : allSelected ? allIds : value);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    // Unticking the last tile leads to "nothing selected" (null), the same
    // state as Unselect all; it used to be refused because an empty array
    // would have meant "all". Collapse back to the sentinel once everything
    // is selected again, so the header keeps reading "Scanning ALL pattern
    // categories".
    onChange(set.size === 0 ? null : set.size === allIds.length ? [] : [...set]);
  };
  const patternsIn = (catId) => catalog.patterns.filter((p) => p.category === catId);

  const tile = (cat) => {
    const active = allSelected || (!none && value.includes(cat.id));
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
        {none ? (
          <p className="text-xs font-semibold text-warn">No categories selected</p>
        ) : (
          <p className="text-xs text-dim">
            {allSelected ? "Scanning ALL pattern categories" : `${value.length} categor${value.length === 1 ? "y" : "ies"} selected`}
            <span className="text-muted"> · {catalog.categories.length} categories · {catalog.patterns.length} patterns</span>
          </p>
        )}
        {/* Each link is disabled when it would change nothing. */}
        <span className="flex items-center gap-2 text-xs">
          <button type="button" className="text-brand hover:underline disabled:text-muted disabled:no-underline disabled:cursor-default"
            onClick={() => onChange([])} disabled={allSelected}>
            Select all
          </button>
          <span className="text-line2" aria-hidden="true">·</span>
          <button type="button" className="text-brand hover:underline disabled:text-muted disabled:no-underline disabled:cursor-default"
            onClick={() => onChange(null)} disabled={none}>
            Unselect all
          </button>
        </span>
      </div>
      {none && (
        <p className="mb-3 rounded-lg border border-dashed border-warn/50 bg-warn/10 px-3.5 py-2.5 text-xs text-dim">
          <b className="text-warn font-semibold">No categories selected.</b> Tick at least one category, or use Select all for a complete scan.
        </p>
      )}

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
