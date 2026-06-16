import { useMemo, useState } from "react";
import { Icon } from "./icons.jsx";

const initials = (n = "?") => {
  const p = String(n).trim().split(/\s+/);
  return ((p[0]?.[0] || "") + (p[1]?.[0] || "")).toUpperCase() || "?";
};

// Searchable, scrollable multi-select for assigning members to a project.
// Scales cleanly to large teams: selected members show as removable avatar
// chips, the full list is filterable + scrollable, with a live count and
// select-all / clear actions.
//   members: [{ id, name, email }]   value: string[] of ids   onChange(ids)
export default function MemberAssignPicker({ members = [], value = [], onChange, label = "Assigned members", hint }) {
  const [q, setQ] = useState("");
  const selected = useMemo(() => new Set((value || []).map(String)), [value]);
  const term = q.trim().toLowerCase();
  const filtered = members.filter(
    (m) => !term || m.name?.toLowerCase().includes(term) || m.email?.toLowerCase().includes(term)
  );
  const selectedMembers = members.filter((m) => selected.has(String(m.id)));

  const toggle = (id) => {
    const k = String(id);
    const next = new Set(selected);
    next.has(k) ? next.delete(k) : next.add(k);
    onChange([...next]);
  };

  if (members.length === 0) {
    return (
      <div>
        <label className="label">{label}</label>
        <p className="text-xs text-muted">No members to assign yet — invite teammates from the Members page.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label className="label !mb-0 inline-flex items-center gap-2">
          {label}
          <span className="text-[11px] font-semibold text-brand bg-brand/15 rounded-full px-2 py-0.5">{selected.size} selected</span>
        </label>
        <div className="flex items-center gap-1 text-xs">
          <button type="button" onClick={() => onChange(members.map((m) => String(m.id)))} className="text-muted hover:text-brand px-1.5 py-0.5">Select all</button>
          <button type="button" onClick={() => onChange([])} className="text-muted hover:text-brand px-1.5 py-0.5">Clear</button>
        </div>
      </div>

      {/* selected chips */}
      <div className="flex flex-wrap gap-1.5 min-h-[34px] max-h-24 overflow-auto p-1.5 rounded-lg border border-dashed border-line2 mb-2.5">
        {selectedMembers.length === 0 ? (
          <span className="text-xs text-muted px-1 py-0.5">No members assigned yet — search and select below.</span>
        ) : selectedMembers.map((m) => (
          <span key={m.id} className="inline-flex items-center gap-1.5 bg-brand/12 text-ink rounded-full pl-1 pr-1.5 py-0.5 text-xs">
            <span className="w-[18px] h-[18px] rounded-full bg-brand text-white text-[9px] grid place-items-center">{initials(m.name)}</span>
            {m.name}
            <button type="button" onClick={() => toggle(m.id)} className="text-muted hover:text-danger" aria-label={`Remove ${m.name}`}>
              <Icon name="x" className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>

      {/* search */}
      <div className="relative mb-2">
        <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members by name or email…" className="input pl-9" />
      </div>

      {/* list */}
      <div className="rounded-lg border border-line max-h-52 overflow-auto">
        {filtered.length === 0 ? (
          <p className="text-center text-xs text-muted py-4">No members match your search.</p>
        ) : filtered.map((m) => {
          const on = selected.has(String(m.id));
          return (
            <button type="button" key={m.id} onClick={() => toggle(m.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left border-t border-line first:border-t-0 transition ${on ? "bg-brand/10" : "hover:bg-surface2"}`}>
              <span className="w-7 h-7 shrink-0 rounded-full bg-brand text-white text-[11px] font-medium grid place-items-center">{initials(m.name)}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] text-ink truncate">{m.name}</span>
                <span className="block text-[11px] text-muted truncate">{m.email}</span>
              </span>
              <span className={`w-5 h-5 shrink-0 rounded-full grid place-items-center border transition ${on ? "bg-brand border-brand text-white" : "border-line text-transparent"}`}>
                <Icon name="check" className="w-3 h-3" />
              </span>
            </button>
          );
        })}
      </div>

      {hint && <p className="text-[11px] text-muted mt-2">{hint}</p>}
    </div>
  );
}
