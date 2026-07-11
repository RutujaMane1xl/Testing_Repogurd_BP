import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Badge, Select, Spinner, Modal, Field, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import StatusPill from "../components/StatusPill.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

const sevTone = { critical: "red", high: "red", medium: "yellow", low: "blue", info: "slate" };
const sevRank = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };
const STATUS = ["open", "in_progress", "resolved", "ignored"];

// Friendly "type of error" derived from the finding category.
const CAT = {
  secrets: { label: "Secret leak", tone: "red" },
  credentials: { label: "Credential", tone: "red" },
  pii: { label: "Personal data (PII)", tone: "yellow" },
  links: { label: "Exposed URL", tone: "blue" },
  network: { label: "Network address", tone: "blue" },
  contact: { label: "Contact info", tone: "slate" },
};
const catInfo = (c) => CAT[c] || { label: c || "Other", tone: "slate" };
const cleanTitle = (b) => (b.title || "").replace(/\s+in\s+\S+:\d+\s*$/, "");

const isSuppressed = (s) => s === "resolved" || s === "ignored";

export default function Bugs() {
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [projects, setProjects] = useState([]);
  const [filters, setFilters] = useState({ status: "", severity: "", project: "", type: "" });
  const [detail, setDetail] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { api.get("/projects").then(setProjects).catch(() => {}); }, []);

  // Server-side fetcher consumed by DataTable (page/sort/search + the filters above).
  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/bugs" + qs({
        page, pageSize, sort, dir, q,
        status: filters.status, severity: filters.severity,
        category: filters.type, project: filters.project,
        organization: orgParam,
      })),
    [filters, orgParam]
  );
  const reload = () => setReloadKey((k) => k + 1);

  // Super admins act within each bug's own organization (the list may span orgs).
  const bugOrg = (b) => (isSuper ? b?.organization?._id || b?.organization : undefined);
  const setStatus = async (b, status) => { await api.patch(`/bugs/${b._id}` + qs({ organization: bugOrg(b) }), { status }); reload(); };
  const bulkStatus = async (ids, status, clear) => {
    try {
      await api.post("/bugs/bulk-status", { ids, status });
      clear(); reload();
      toast.success(`${ids.length} marked ${status.replace("_", " ")}`, isSuppressed(status) ? "These findings will be skipped in future scans." : undefined);
    } catch (e) { toast.error("Update failed", e.message); }
  };
  const setDetailStatus = async (status) => { await api.patch(`/bugs/${detail._id}` + qs({ organization: bugOrg(detail) }), { status }); setDetail({ ...detail, status }); reload(); };

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "category", header: "Type", sortable: true,
      exportValue: (b) => catInfo(b.category).label,
      render: (b) => <Badge tone={catInfo(b.category).tone}>{catInfo(b.category).label}</Badge> },
    { key: "title", header: "Issue", sortable: true, className: "max-w-sm",
      exportValue: (b) => cleanTitle(b),
      render: (b) => (<div><p className="text-ink font-medium">{cleanTitle(b)}</p><p className="text-xs text-muted mt-0.5 line-clamp-1">{b.suggestedFix}</p></div>) },
    { key: "severity", header: "Severity", sortable: true, sortValue: (b) => sevRank[b.severity] || 0,
      render: (b) => <Badge tone={sevTone[b.severity]}>{b.severity}</Badge> },
    { key: "project", header: "Project", sortable: projects.length > 1,
      exportValue: (b) => b.project?.name || "—", sortValue: (b) => b.project?.name || "",
      render: (b) => <span className="text-dim">{b.project?.name || "—"}</span> },
    { key: "repository", header: "Repository", sortable: true, hideable: true,
      exportValue: (b) => b.repository?.name || "—", sortValue: (b) => b.repository?.name || "",
      render: (b) => <span className="text-dim">{b.repository?.name || "—"}</span> },
    { key: "file", header: "Location", sortable: true, className: "font-mono text-xs text-muted",
      exportValue: (b) => `${b.file}:${b.line}`, render: (b) => `${b.file}:${b.line}` },
    { key: "status", header: "Status", sortable: true, hideable: false,
      render: (b) => <StatusPill value={b.status} options={STATUS} suppressed={isSuppressed(b.status)} onChange={(s) => setStatus(b, s)} /> },
  ];

  const toolbar = (
    <>
      {isSuper && (
        <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
      )}
      {/* Only show the project filter when there's more than one project to choose
          from — with a single project it does nothing. */}
      {projects.length > 1 && (
        <FilterSelect icon="projects" value={filters.project} onChange={(v) => setFilters({ ...filters, project: v })}
          options={[{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
      )}
      <FilterSelect icon="bug" value={filters.type} onChange={(v) => setFilters({ ...filters, type: v })}
        options={[{ value: "", label: "All types" }, ...Object.entries(CAT).map(([k, v]) => ({ value: k, label: v.label }))]} />
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUS.map((s) => ({ value: s, label: s.replace("_", " ") }))]} />
      <FilterSelect value={filters.severity} onChange={(v) => setFilters({ ...filters, severity: v })}
        options={[{ value: "", label: "All severities" }, ...["critical", "high", "medium", "low", "info"].map((s) => ({ value: s, label: s }))]} />
    </>
  );

  // Active-filter chips for the facets row.
  const activeChips = [
    filters.project && { key: "project", label: `Project: ${projects.find((p) => p._id === filters.project)?.name || "—"}` },
    filters.type && { key: "type", label: `Type: ${catInfo(filters.type).label}` },
    filters.status && { key: "status", label: `Status: ${filters.status.replace("_", " ")}` },
    filters.severity && { key: "severity", label: `Severity: ${filters.severity}` },
  ].filter(Boolean);
  const facets = activeChips.length ? (
    <>
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Filters</span>
      {activeChips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-brand/10 text-brand">
          {c.label}
          <button onClick={() => setFilters({ ...filters, [c.key]: "" })} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
        </span>
      ))}
      <button onClick={() => setFilters({ status: "", severity: "", project: "", type: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  return (
    <div>
      <PageHeader title="Bugs & Findings"
        subtitle="Security issues auto-generated from scans. Mark findings Resolved or Ignored to skip them in future scans. Select rows for bulk actions." />

      <div className="flex items-start gap-2.5 text-sm rounded-xl px-4 py-3 mb-4 bg-brand/8 border border-brand/25 text-ink">
        <Icon name="alert" className="w-4 h-4 mt-0.5 text-brand shrink-0" />
        <span>Findings marked <b className="text-ok">Resolved</b> or <b className="text-muted">Ignored</b> are suppressed — they won't be re-detected or recreated on the next scan. Set back to <b>Open</b> to un-suppress.</span>
      </div>

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} exportName="bugs"
        searchPlaceholder="Search issue, file, evidence…" toolbar={toolbar} facets={facets} selectable
        initialSort={{ key: "severity", dir: "desc" }} pageSize={25} onRowClick={(b) => setDetail(b)}
        bulkActions={(ids, clear) => (
          <>
            <button onClick={() => bulkStatus(ids, "resolved", clear)} className="px-2.5 py-1 rounded-lg bg-ok/12 border border-ok/40 text-ok text-xs inline-flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Resolve</button>
            <button onClick={() => bulkStatus(ids, "ignored", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs inline-flex items-center gap-1.5"><Icon name="x" className="w-3.5 h-3.5" /> Ignore</button>
            <button onClick={() => bulkStatus(ids, "open", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs">Reopen</button>
          </>
        )}
        rowActions={(b) => (
          <button onClick={() => setDetail(b)} className="text-muted hover:text-ink" title="View details"><Icon name="eye" className="w-4 h-4" /></button>
        )}
        emptyIcon="⬡" emptyTitle="No matching bugs" emptyHint="Adjust the filters, or run a security scan to surface issues." />

      {/* Issue details */}
      <Modal open={!!detail} onClose={() => setDetail(null)} wide title="Issue details">
        {detail && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <Badge tone={catInfo(detail.category).tone}>{catInfo(detail.category).label}</Badge>
                  <Badge tone={sevTone[detail.severity]}>{detail.severity}</Badge>
                  {detail.priority && <Badge tone="slate">priority: {detail.priority}</Badge>}
                </div>
                <h3 className="text-lg font-semibold text-ink">{cleanTitle(detail)}</h3>
              </div>
              <div>
                <p className="label">Status</p>
                <select className="input !w-44" value={detail.status} onChange={(e) => setDetailStatus(e.target.value)}>
                  {STATUS.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {[["Project", detail.project?.name || "—"], ["Repository", detail.repository?.name || "—"],
                ["File", `${detail.file}:${detail.line}`], ["Detected", new Date(detail.createdAt).toLocaleString()]].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-line bg-bg px-3 py-2">
                  <p className="text-[11px] uppercase tracking-wide text-muted">{k}</p>
                  <p className={`text-sm text-ink mt-0.5 break-all ${k === "File" ? "font-mono text-xs" : ""}`}>{v}</p>
                </div>
              ))}
            </div>

            {detail.evidence && (
              <Field label="Detected value (evidence)">
                <pre className="bg-bg border border-line rounded-lg p-3 text-xs font-mono text-ink overflow-auto whitespace-pre-wrap break-all">{detail.evidence}</pre>
              </Field>
            )}

            {detail.description && (
              <Field label="Description"><p className="text-sm text-dim">{detail.description}</p></Field>
            )}

            {detail.suggestedFix && (
              <div className="rounded-lg border border-ok/25 bg-ok/10 p-3">
                <p className="text-xs font-semibold text-ok mb-1 flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Suggested fix</p>
                <p className="text-sm text-dim">{detail.suggestedFix}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
