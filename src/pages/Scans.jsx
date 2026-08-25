import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Badge, Stat, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import ScanModal from "../components/ScanModal.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };
const STATUSES = ["completed", "running", "queued", "failed"];
// Human scope label from a scan's resolved categories ([] = every category).
const scopeLabel = (s) => {
  const c = Array.isArray(s.categories) ? s.categories : [];
  return c.length === 0 ? "All categories" : `${c.length} categor${c.length === 1 ? "y" : "ies"}`;
};
// Deterministic monogram (avatar) for a repository name.
const MONO_COLORS = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#dc2626"];
const monoColor = (name = "") => MONO_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % MONO_COLORS.length];
const monoChar = (name = "") => { const p = name.split(/[-_ ]/).filter(Boolean); return ((p[1] || p[0] || "?")[0] || "?").toUpperCase(); };

export default function Scans() {
  const { can } = useAuth();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [repos, setRepos] = useState([]);
  const [filters, setFilters] = useState({ status: "", repository: "" });
  const [stats, setStats] = useState({ total: 0, completed: 0, failed: 0, avg: 0 });
  const [reloadKey, setReloadKey] = useState(0);
  const [rescan, setRescan] = useState(null); // { repo, scanType, categories } for the Run Scan dialog
  const canDelete = can("delete:scans");
  const canRun = can("run:scans");

  useEffect(() => { api.get("/repositories").then(setRepos).catch(() => {}); }, []);

  // KPI tiles reflect the current filters (server aggregation).
  useEffect(() => {
    api.get("/scans/stats" + qs({ repository: filters.repository, status: filters.status, organization: orgParam }))
      .then(setStats).catch(() => {});
  }, [filters, orgParam, reloadKey]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/scans" + qs({
        page, pageSize, sort, dir, q,
        repository: filters.repository, status: filters.status,
        organization: orgParam,
      })),
    [filters, orgParam]
  );
  const reload = () => setReloadKey((k) => k + 1);

  const bulkDelete = async (ids, clear) => {
    if (!(await confirm({ title: `Delete ${ids.length} scan(s)?`, message: "The selected scans and their associated bugs will be removed.", danger: true, confirmText: "Delete" }))) return;
    try {
      const res = await api.post("/scans/bulk-delete", { ids });
      clear(); reload();
      toast.success("Scans deleted", `${res.deletedScans} scans, ${res.deletedBugs} bugs removed.`);
    } catch (e) { toast.error("Delete failed", e.message); }
  };

  // Rescan: open the Run Scan dialog pre-filled with this scan's repository,
  // scan type, and the categories it used (checkboxes pre-selected) so the user
  // can review/adjust before running.
  const openRescan = (s) => {
    const repoId = s.repository?._id || s.repository;
    const repo = repos.find((r) => r._id === repoId);
    if (!repo) { toast.error("Rescan unavailable", "The repository for this scan no longer exists."); return; }
    setRescan({ repo, scanType: s.scanType || "full", categories: Array.isArray(s.categories) ? s.categories : [] });
  };

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "repository", header: "Repository", sortable: true,
      exportValue: (s) => s.repository?.name || "—",
      render: (s) => {
        const name = s.repository?.name || "—";
        return (
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg grid place-items-center text-white text-xs font-extrabold shrink-0" style={{ background: monoColor(name) }}>{monoChar(name)}</span>
            <div className="min-w-0">
              <div className="font-semibold text-ink truncate">{name}</div>
              {s.project?.name && <div className="text-[11px] text-muted truncate leading-tight">{s.project.name}</div>}
            </div>
          </div>
        );
      } },
    { key: "categories", header: "Scope", sortable: false,
      exportValue: (s) => scopeLabel(s),
      render: (s) => {
        const all = !(Array.isArray(s.categories) && s.categories.length);
        return <span className={`inline-flex items-center text-xs font-medium rounded-full px-2.5 py-1 ${all ? "bg-brand/12 text-brand" : "border border-line text-dim"}`}>{scopeLabel(s)}</span>;
      } },
    { key: "trigger", header: "Trigger", sortable: true,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5 text-xs text-dim capitalize">
          <Icon name={s.trigger === "scheduled" ? "calendar" : "user"} className="w-3.5 h-3.5 opacity-60" />
          {s.trigger}
        </span>
      ) },
    { key: "runBy", header: "Run by", sortable: false, hideable: true,
      exportValue: (s) => { const r = s.runBy; if (!r || r.role === "system") return "System"; return `${r.name} (${r.role === "owner" ? "Owner" : "Member"})`; },
      render: (s) => {
        const r = s.runBy || { name: "System", role: "system" };
        if (r.role === "system") {
          return <span className="inline-flex items-center gap-1.5 text-xs text-dim border border-line rounded-full px-2 py-0.5"><Icon name="settings" className="w-3.5 h-3.5 opacity-60" /> System</span>;
        }
        return (
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-full grid place-items-center text-white text-[10px] font-bold shrink-0" style={{ background: monoColor(r.name) }}>{monoChar(r.name)}</span>
            <span className="text-sm text-ink truncate">{r.name}</span>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${r.role === "owner" ? "bg-brand/12 text-brand" : "bg-surface2 text-dim"}`}>{r.role === "owner" ? "Owner" : "Member"}</span>
          </div>
        );
      } },
    { key: "findingsCount", header: "Findings", sortable: true,
      render: (s) => {
        const n = s.findingsCount || 0;
        if (n === 0) return <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ok"><Icon name="check" className="w-3.5 h-3.5" /> Clean</span>;
        const sc = s.severityCounts || {};
        const d = sc.danger || 0, w = sc.warn || 0, inf = sc.info || 0, tot = d + w + inf;
        const tone = n >= 10 ? "text-danger" : "text-warn";
        return (
          <div className="flex items-center gap-2.5">
            <span className={`font-extrabold tabular-nums ${tone}`}>{n.toLocaleString()}</span>
            {tot > 0 && (
              <span className="flex w-12 h-1.5 rounded-full overflow-hidden bg-surface2">
                {d > 0 && <span className="bg-danger h-full" style={{ width: `${(d / tot) * 100}%` }} />}
                {w > 0 && <span className="bg-warn h-full" style={{ width: `${(w / tot) * 100}%` }} />}
                {inf > 0 && <span className="bg-brand h-full" style={{ width: `${(inf / tot) * 100}%` }} />}
              </span>
            )}
          </div>
        );
      } },
    { key: "durationMs", header: "Duration", sortable: true,
      exportValue: (s) => (s.durationMs / 1000).toFixed(1) + "s",
      render: (s) => <span className="text-muted tabular-nums">{(s.durationMs / 1000).toFixed(1)}s</span> },
    { key: "status", header: "Status", sortable: true, render: (s) => <Badge tone={statusTone[s.status]} dot>{s.status}</Badge> },
    { key: "createdAt", header: "When", sortable: true, hideable: true,
      exportValue: (s) => new Date(s.createdAt).toLocaleString(),
      render: (s) => <span className="text-dim" title={new Date(s.createdAt).toLocaleString()}>{relativeTime(s.createdAt)}</span> },
  ];

  const toolbar = (
    <>
      {isSuper && (
        <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
      )}
      <FilterSelect icon="repo" value={filters.repository} onChange={(v) => setFilters({ ...filters, repository: v })}
        options={[{ value: "", label: "All repositories" }, ...repos.map((r) => ({ value: r._id, label: r.name, group: r.project?.name || "Unassigned" }))]} />
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
    </>
  );

  const activeChips = [
    filters.repository && { key: "repository", label: `Repo: ${repos.find((r) => r._id === filters.repository)?.name || "—"}` },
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
      <button onClick={() => setFilters({ status: "", repository: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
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
        columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} exportName="scans"
        searchPlaceholder="Search type, status, trigger…" toolbar={toolbar} facets={facets}
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        selectable={canDelete} onRowClick={(s) => navigate(`/scans/${s._id}`)} emptyIcon="⟳" emptyTitle="No matching scans"
        emptyHint="Adjust the filters, or run a scan from a repository."
        rowActions={(s) => (
          <div className="flex items-center gap-1.5">
            {canRun && (
              <button
                onClick={(e) => { e.stopPropagation(); openRescan(s); }}
                className="text-muted hover:text-brand"
                title={`Rescan ${s.repository?.name || "repository"} (${s.scanType})`}
              >
                <Icon name="refresh" className="w-4 h-4" />
              </button>
            )}
            <button onClick={() => navigate(`/scans/${s._id}`)} className="text-muted hover:text-ink" title="View findings"><Icon name="eye" className="w-4 h-4" /></button>
          </div>
        )}
        bulkActions={(ids, clear) => (
          <button onClick={() => bulkDelete(ids, clear)} className="px-2.5 py-1 rounded-lg bg-danger/12 border border-danger/40 text-danger text-xs inline-flex items-center gap-1.5">
            <Icon name="trash" className="w-3.5 h-3.5" /> Delete selected
          </button>
        )}
      />

      {/* Rescan: Run Scan dialog pre-filled with the row's repo, type, and categories. */}
      <ScanModal
        open={!!rescan}
        onClose={() => setRescan(null)}
        repo={rescan?.repo}
        initialScanType={rescan?.scanType}
        initialCategories={rescan?.categories}
        onDone={reload}
      />
    </div>
  );
}
