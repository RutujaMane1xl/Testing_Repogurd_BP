import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

// Repository picker that groups repositories under their project, with an inline
// search. Keeps the same value contract as a plain select (value = repo id),
// so it's a drop-in replacement wherever a repository is chosen.
export default function RepoSelect({ value, onChange, repos = [], invalid = false, placeholder = "Select…" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("click", onDoc); document.removeEventListener("keydown", onEsc); };
  }, []);
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const selected = repos.find((r) => String(r._id) === String(value));

  // Group by project name (repos without a project fall under "Unassigned",
  // which is always sorted last).
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map();
    for (const r of repos) {
      const pname = r.project?.name || "Unassigned";
      if (q && !`${r.name} ${pname}`.toLowerCase().includes(q)) continue;
      if (!map.has(pname)) map.set(pname, []);
      map.get(pname).push(r);
    }
    const arr = [...map.entries()].map(([name, items]) => ({ name, items: items.sort((a, b) => a.name.localeCompare(b.name)) }));
    arr.sort((a, b) => (a.name === "Unassigned" ? 1 : b.name === "Unassigned" ? -1 : a.name.localeCompare(b.name)));
    return arr;
  }, [repos, query]);

  const pick = (r) => { onChange(r._id); setOpen(false); };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`input flex items-center justify-between text-left ${invalid ? "border-danger focus:border-danger focus:ring-danger/20" : ""}`}>
        <span className={`truncate ${selected ? "text-ink" : "text-muted"}`}>
          {selected
            ? <>{selected.name}{selected.project?.name && <span className="text-muted"> · {selected.project.name}</span>}</>
            : placeholder}
        </span>
        <Icon name="chevronDown" className={`w-4 h-4 text-muted shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 menu-pop max-h-72 overflow-auto p-1.5">
          <div className="relative mb-1.5">
            <Icon name="search" className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search repositories…"
              className="w-full bg-bg border border-line rounded-lg pl-8 pr-2 py-1.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60" />
          </div>

          {groups.length === 0 && <p className="px-2.5 py-3 text-sm text-muted text-center">No repositories match.</p>}

          {groups.map((g) => (
            <div key={g.name} className="mb-1">
              <p className="flex items-center gap-1.5 px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <Icon name="folderOpen" className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{g.name}</span>
              </p>
              {g.items.map((r) => {
                const on = String(r._id) === String(value);
                return (
                  <button key={r._id} type="button" onClick={() => pick(r)}
                    className={`w-full flex items-center justify-between gap-2 pl-7 pr-2.5 py-2 rounded-lg text-sm text-left ${on ? "bg-brand/12 text-ink" : "text-dim hover:bg-surface2 hover:text-ink"}`}>
                    <span className="truncate inline-flex items-center gap-2"><Icon name="repo" className="w-3.5 h-3.5 shrink-0" /> {r.name}</span>
                    {on && <Icon name="check" className="w-3.5 h-3.5 text-brand shrink-0" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
