import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { useTheme } from "../theme.jsx";
import { Icon } from "./icons.jsx";

export default function CommandPalette({ open, onClose }) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const { toggleTheme } = useTheme();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);

  const commands = useMemo(() => {
    const go = (to) => () => { navigate(to); onClose(); };
    const items = [
      { group: "Navigate", label: "Dashboard", icon: "dashboard", perm: "view:dashboard", run: go("/") },
      { group: "Navigate", label: "Projects", icon: "projects", perm: "view:projects", run: go("/projects") },
      { group: "Navigate", label: "Repositories", icon: "repo", perm: "view:repositories", run: go("/repositories") },
      { group: "Navigate", label: "Schedules", icon: "schedule", perm: "view:schedules", run: go("/schedules") },
      { group: "Navigate", label: "Scans", icon: "scan", perm: "view:reports", run: go("/scans") },
      { group: "Navigate", label: "Bugs", icon: "bug", perm: "view:bugs", run: go("/bugs") },
      { group: "Navigate", label: "Reports", icon: "reports", perm: "view:reports", run: go("/reports") },
      { group: "Navigate", label: "Users", icon: "users", perm: "view:users", run: go("/users") },
      { group: "Navigate", label: "Settings", icon: "settings", perm: "manage:smtp", run: go("/settings") },
      { group: "Actions", label: "Add repository", icon: "plus", perm: "create:repositories", run: go("/repositories") },
      { group: "Actions", label: "New project", icon: "plus", perm: "create:projects", run: go("/projects") },
      { group: "Actions", label: "Toggle light / dark theme", icon: "sun", run: () => { toggleTheme(); onClose(); } },
    ];
    return items.filter((i) => !i.perm || can(i.perm));
  }, [navigate, onClose, can, toggleTheme]);

  const filtered = commands.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => { setQ(""); setActive(0); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
      if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
      if (e.key === "Enter") { e.preventDefault(); filtered[active]?.run(); }
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, active, onClose]);

  if (!open) return null;
  let lastGroup = null;

  return (
    <div className="fixed inset-0 z-[55] grid place-items-start pt-[12vh] px-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-xl mx-auto rounded-2xl border border-line2 bg-surface overflow-hidden animate-pop"
        style={{ boxShadow: "var(--shadow)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-4 border-b border-line">
          <Icon name="search" className="w-5 h-5 text-muted" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }}
            placeholder="Type a command or search…" className="flex-1 bg-transparent py-3.5 text-sm text-ink focus:outline-none placeholder:text-muted" />
          <kbd className="text-[10px] text-muted bg-bg border border-line rounded px-1.5 py-0.5">ESC</kbd>
        </div>
        <div className="p-2 max-h-80 overflow-auto text-sm">
          {filtered.length === 0 && <p className="px-3 py-6 text-center text-muted">No matches.</p>}
          {filtered.map((c, i) => {
            const head = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <div key={c.label}>
                {head && <p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted font-semibold">{head}</p>}
                <button onClick={c.run} onMouseEnter={() => setActive(i)}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left ${i === active ? "bg-brand/12 text-ink" : "text-dim hover:bg-surface2"}`}>
                  <Icon name={c.icon} className={`w-4 h-4 ${i === active ? "text-brand" : ""}`} />
                  {c.label}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
