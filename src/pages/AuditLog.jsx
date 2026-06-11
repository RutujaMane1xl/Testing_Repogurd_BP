import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Stat } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const CATEGORIES = ["auth", "users", "repos", "scans", "patterns", "findings", "settings", "security"];
const RESULTS = ["success", "failure", "denied"];
const CAT_COLOR = {
  auth: "#2563eb", users: "#9333ea", repos: "#0d9488", scans: "#16a34a",
  patterns: "#6366f1", findings: "#d97706", settings: "#8b929d", security: "#dc2626",
};
const MONO_COLORS = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#dc2626"];
const monoColor = (name = "") => MONO_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % MONO_COLORS.length];
const monoChar = (name = "?") => (name.trim()[0] || "?").toUpperCase();
const actorName = (s) => s.user?.name || s.actorName || "System";
const actorEmail = (s) => s.user?.email || s.actorEmail || "";

const RESULT_TONE = {
  success: ["bg-ok/12", "text-ok", "bg-ok"],
  failure: ["bg-warn/12", "text-warn", "bg-warn"],
  denied: ["bg-danger/12", "text-danger", "bg-danger"],
};

export default function AuditLog() {
  const [filters, setFilters] = useState({ category: "", result: "" });
  const [stats, setStats] = useState({ total24h: 0, failedLogins: 0, denied: 0, actors: 0 });

  useEffect(() => { api.get("/audit/stats").then(setStats).catch(() => {}); }, []);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/audit" + qs({ page, pageSize, sort, dir, q, category: filters.category, result: filters.result })),
    [filters]
  );

  const columns = [
    { key: "createdAt", header: "Time", sortable: true,
      exportValue: (s) => new Date(s.createdAt).toLocaleString(),
      render: (s) => <span className="text-dim" title={new Date(s.createdAt).toLocaleString()}>{relativeTime(s.createdAt)}<span className="block text-[11px] text-muted">{new Date(s.createdAt).toLocaleTimeString()}</span></span> },
    { key: "actor", header: "Actor", sortable: false,
      exportValue: (s) => actorName(s),
      render: (s) => {
        const name = actorName(s);
        return (
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg grid place-items-center text-white text-xs font-extrabold shrink-0" style={{ background: monoColor(name) }}>{monoChar(name)}</span>
            <div className="min-w-0">
              <div className="font-semibold text-ink truncate">{name}</div>
              {actorEmail(s) && <div className="text-[11px] text-muted truncate leading-tight">{actorEmail(s)}</div>}
            </div>
          </div>
        );
      } },
    { key: "action", header: "Action", sortable: true,
      render: (s) => (
        <span className="inline-flex items-center gap-2 text-sm font-medium text-ink">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: CAT_COLOR[s.category] || "#8b929d" }} />
          {s.action}
        </span>
      ) },
    { key: "resource", header: "Resource", sortable: false,
      exportValue: (s) => s.resourceName || s.resourceType || "—",
      render: (s) => (
        <span className="text-xs text-dim">
          {s.resourceName ? <b className="text-ink font-medium">{s.resourceName}</b> : (s.resourceType || <span className="text-muted">—</span>)}
        </span>
      ) },
    { key: "result", header: "Result", sortable: true,
      render: (s) => {
        const [bg, tx, dot] = RESULT_TONE[s.result] || ["bg-surface2", "text-muted", "bg-muted"];
        return <span className={`inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-2.5 py-1 ${bg} ${tx}`}><span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{s.result}</span>;
      } },
    { key: "ip", header: "IP", sortable: false, hideable: true,
      render: (s) => <span className="font-mono text-xs text-muted">{s.ip || "—"}</span> },
  ];

  const toolbar = (
    <>
      <FilterSelect value={filters.category} onChange={(v) => setFilters({ ...filters, category: v })}
        options={[{ value: "", label: "All categories" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))]} />
      <FilterSelect value={filters.result} onChange={(v) => setFilters({ ...filters, result: v })}
        options={[{ value: "", label: "All results" }, ...RESULTS.map((r) => ({ value: r, label: r }))]} />
    </>
  );

  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Append-only record of who did what, when, and from where. Click a column header to sort; export for compliance." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat icon={<Icon name="activity" className="w-5 h-5" />} label="Events · 24h" value={stats.total24h.toLocaleString()} tone="blue" />
        <Stat icon={<Icon name="alert" className="w-5 h-5" />} label="Failed logins" value={stats.failedLogins} tone="red" />
        <Stat icon={<Icon name="shield" className="w-5 h-5" />} label="Denied actions" value={stats.denied} tone="yellow" />
        <Stat icon={<Icon name="users" className="w-5 h-5" />} label="Active actors" value={stats.actors} tone="purple" />
      </div>

      <DataTable
        columns={columns} fetcher={fetcher} filterDeps={[filters]} exportName="audit-log"
        searchPlaceholder="Search actor, action, resource, IP…" toolbar={toolbar}
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        emptyIcon="📋" emptyTitle="No audit events" emptyHint="Events appear here as users act in the system." />
    </div>
  );
}
