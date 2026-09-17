import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

/**
 * Premium styled filter dropdown (replaces native <select> in toolbars).
 * props: value, onChange, options [{value,label,group?}], icon?, defaultValue (=="" considered inactive)
 *
 * Grouping: when any option carries a `group`, those options render under their
 * group heading (alphabetical, "Unassigned" last) and an inline search appears
 * that matches on both the option label and its group name — the same rule
 * RepoSelect uses for the Run Scan picker. Options WITHOUT a group (e.g. the
 * "All repositories" reset) stay pinned above the headings and are never
 * filtered out, so the filter can always be cleared while searching.
 * An option with `first: true` (e.g. "All of <project>") sorts first in its
 * group, is left out of the heading's count, and shows without the
 * " · group" suffix on the button. Filters whose options carry no group
 * render exactly as they did before.
 */
export default function FilterSelect({ value, onChange, options, icon, width }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", f);
    return () => document.removeEventListener("click", f);
  }, []);
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const grouped = options.some((o) => o.group);
  const current = options.find((o) => o.value === value) || options[0];
  const active = value !== "" && value != null;
  // Grouped menus need more room for "repo · project"; ungrouped keeps its old width.
  const menuWidth = width || (grouped ? "w-64" : "min-w-[150px]");

  const { pinned, groups } = useMemo(() => {
    if (!grouped) return { pinned: options, groups: [] };
    const q = query.trim().toLowerCase();
    const top = [];
    const map = new Map();
    for (const o of options) {
      if (!o.group) { top.push(o); continue; } // reset entries are never filtered
      if (q && !`${o.label} ${o.group}`.toLowerCase().includes(q)) continue;
      if (!map.has(o.group)) map.set(o.group, []);
      map.get(o.group).push(o);
    }
    const arr = [...map.entries()].map(([name, items]) => ({
      name,
      items: items.sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0) || String(a.label).localeCompare(String(b.label))),
    }));
    arr.sort((a, b) => (a.name === "Unassigned" ? 1 : b.name === "Unassigned" ? -1 : a.name.localeCompare(b.name)));
    return { pinned: top, groups: arr };
  }, [options, grouped, query]);

  const option = (o, indent = false) => (
    <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }}
      className={`w-full flex items-center justify-between gap-3 ${indent ? "pl-7 pr-2.5" : "px-2.5"} py-2 rounded-lg text-sm text-left ${o.value === value ? "bg-brand/12 text-ink" : "text-dim hover:bg-surface2"}`}>
      <span className="truncate">{o.label}</span>
      {o.value === value && <Icon name="check" className="w-3.5 h-3.5 text-brand shrink-0" />}
    </button>
  );

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-sm transition ${active ? "border-brand bg-brand/8 text-ink" : "border-line bg-surface text-dim hover:border-line2 hover:text-ink"}`}>
        {icon && <Icon name={icon} className="w-4 h-4 text-muted" />}
        <span className={`truncate ${grouped ? "max-w-[200px]" : "max-w-[140px]"}`}>
          {current?.label}
          {grouped && current?.group && !current.first && <span className="text-muted"> · {current.group}</span>}
        </span>
        <Icon name="chevronDown" className="w-3.5 h-3.5 opacity-50" />
      </button>
      {open && (
        <div className={`absolute left-0 top-[calc(100%+6px)] z-30 ${menuWidth} menu-pop max-h-72 overflow-auto`}>
          {grouped && (
            <div className="relative mb-1.5">
              <Icon name="search" className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…"
                className="w-full bg-bg border border-line rounded-lg pl-8 pr-2 py-1.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60" />
            </div>
          )}

          {pinned.map((o) => option(o))}

          {grouped && groups.length === 0 && <p className="px-2.5 py-3 text-sm text-muted text-center">No matches.</p>}

          {groups.map((g) => (
            <div key={g.name} className="mb-1">
              <p className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <Icon name="folderOpen" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{g.name}</span>
                <span className="ml-auto font-normal normal-case tracking-normal tabular-nums">{g.items.filter((o) => !o.first).length}</span>
              </p>
              {g.items.map((o) => option(o, true))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
