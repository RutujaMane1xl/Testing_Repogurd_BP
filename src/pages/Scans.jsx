import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Badge, Stat, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";

const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };
const typeTone = { full: "blue", security: "red", bug: "yellow", accessibility: "purple", performance: "green" };
const SCAN_TYPES = ["full", "security", "accessibility", "performance", "bug"];
const STATUSES = ["completed", "running", "queued", "failed"];

export default function Scans() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [repos, setRepos] = useState([]);
  const [filters, setFilters] = useState({ status: "", type: "", repository: "" });
  const [stats, setStats] = useState({ total: 0, completed: 0, failed: 0, avg: 0 });
  const [reloadKey, setReloadKey] = useState(0);
  const canDelete = can("delete:scans");

  useEffect(() => { api.get("/repositories").then(setRepos).catch(() => {}); }, []);

  // KPI tiles reflect the current filters (server aggregation).
  useEffect(() => {
    api.get("/scans/stats" + qs({ repository: filters.repository, scanType: filters.type, status: filters.status }))
      .then(setStats).catch(() => {});
  }, [filters, reloadKey]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/scans" + qs({
        page, pageSize, sort, dir, q,
        repository: filters.repository, scanType: filters.type, status: filters.status,
      })),
    [filters]
  );
  const reload = () => setReloadKey((k) => k + 1);

  const bulkDelete = async (ids, clear) => {
    if (!confirm(`Delete ${ids.length} scan(s) and their associated bugs?`)) return;
    try {
      const res = await api.post("/scans/bulk-delete", { ids });
      clear(); reload();
      toast.success("Scans deleted", `${res.deletedScans} scans, ${res.deletedBugs} bugs removed.`);
    } catch (e) { toast.error("Delete failed", e.message); }
  };

  const columns = [
    { key: "repository", header: "Repository", sortable: true, className: "text-ink font-medium",
      exportValue: (s) => s.repository?.name || "—", render: (s) => s.repository?.name || "—" },
    { key: "scanType", header: "Type", sortable: true,
      render: (s) => <Badge tone={typeTone[s.scanType] || "slate"}>{s.scanType}</Badge> },
    { key: "trigger", header: "Trigger", sortable: true, className: "capitalize text-muted" },
    { key: "findingsCount", header: "Findings", sortable: true, className: "font-semibold text-ink" },
    { key: "durationMs", header: "Duration", sortable: true,
      exportValue: (s) => (s.durationMs / 1000).toFixed(1) + "s", render: (s) => <span className="text-muted">{(s.durationMs / 1000).toFixed(1)}s</span> },
    { key: "status", header: "Status", sortable: true, render: (s) => <Badge tone={statusTone[s.status]} dot>{s.status}</Badge> },
    { key: "createdAt", header: "When", sortable: true, hideable: true,
      exportValue: (s) => new Date(s.createdAt).toLocaleString(),
      render: (s) => <span className="text-muted">{new Date(s.createdAt).toLocaleString()}</span> },
  ];

  const toolbar = (
    <>
      <FilterSelect icon="repo" value={filters.repository} onChange={(v) => setFilters({ ...filters, repository: v })}
        options={[{ value: "", label: "All repositories" }, ...repos.map((r) => ({ value: r._id, label: r.name }))]} />
      <FilterSelect value={filters.type} onChange={(v) => setFilters({ ...filters, type: v })}
        options={[{ value: "", label: "All types" }, ...SCAN_TYPES.map((t) => ({ value: t, label: t }))]} />
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
    </>
  );

  const activeChips = [
    filters.repository && { key: "repository", label: `Repo: ${repos.find((r) => r._id === filters.repository)?.name || "—"}` },
    filters.type && { key: "type", label: `Type: ${filters.type}` },
    filters.status && { key: "status", label: `Status: ${filters.status}` },
  ].filter(Boolean);
  const facets = activeChips.length ? (
    <>
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Filters</span>
      {activeChips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-brand/10 text-brand">
          {c.label}<button onClick={() => setFilters({ ...filters, [c.key]: "" })} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
        </span>
      ))}
      <button onClick={() => setFilters({ status: "", type: "", repository: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  return (
    <div>
      <PageHeader title="Scans" subtitle="History of manual and scheduled scans. Click a row to view its findings; click any column header to sort." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat icon={<Icon name="scan" className="w-5 h-5" />} label="Total scans" value={stats.total} tone="blue" />
        <Stat icon={<Icon name="check" className="w-5 h-5" />} label="Completed" value={stats.completed} tone="green" />
        <Stat icon={<Icon name="alert" className="w-5 h-5" />} label="Failed" value={stats.failed} tone="red" />
        <Stat icon={<Icon name="activity" className="w-5 h-5" />} label="Avg findings" value={stats.avg.toLocaleString()} tone="purple" />
      </div>

      <DataTable
        columns={columns} fetcher={fetcher} filterDeps={[filters, reloadKey]} exportName="scans"
        searchPlaceholder="Search type, status, trigger…" toolbar={toolbar} facets={facets}
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        selectable={canDelete} onRowClick={(s) => navigate(`/scans/${s._id}`)} emptyIcon="⟳" emptyTitle="No matching scans"
        emptyHint="Adjust the filters, or run a scan from a repository."
        rowActions={(s) => (
          <button onClick={() => navigate(`/scans/${s._id}`)} className="text-muted hover:text-ink" title="View findings"><Icon name="eye" className="w-4 h-4" /></button>
        )}
        bulkActions={(ids, clear) => (
          <button onClick={() => bulkDelete(ids, clear)} className="px-2.5 py-1 rounded-lg bg-danger/12 border border-danger/40 text-danger text-xs inline-flex items-center gap-1.5">
            <Icon name="trash" className="w-3.5 h-3.5" /> Delete selected
          </button>
        )}
      />
    </div>
  );
}
