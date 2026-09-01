import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Badge, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import StatusPill from "../components/StatusPill.jsx";
import FindingModal from "../components/FindingModal.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

const sevTone = { critical: "red", high: "red", medium: "yellow", low: "blue", info: "slate" };
const sevRank = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };
const STATUS = ["open", "in_progress", "resolved", "ignored"];
// severityLevel() in lib/severity.jsx reads the SCANNER's colour bucket
// (danger/warn/info). A Bug stores critical/high/medium/low, none of which
// match — without this map a high-severity bug would render as "Minor".
const SEV_BUCKET = { critical: "danger", high: "danger", medium: "warn", low: "info", info: "info" };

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
  const [pageRows, setPageRows] = useState([]); // current page, for modal prev/next
  const [origin, setOrigin] = useState(null);   // code context recovered from the scan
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
      })).then((res) => { setPageRows(res.rows || []); return res; }),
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
  // Recover the code context for the open bug from the scan that produced it.
  // Also yields the patternId the explanation is keyed by, including for bugs
  // created before that field existed.
  useEffect(() => {
    if (!detail?._id) { setOrigin(null); return; }
    let alive = true;
    setOrigin(null);
    api.get(`/bugs/${detail._id}/origin` + qs({ organization: bugOrg(detail) }))
      .then((d) => { if (alive) setOrigin(d); })
      .catch(() => { if (alive) setOrigin(null); }); // no scan / no access -> modal still renders
    return () => { alive = false; };
  }, [detail?._id]); // eslint-disable-line react-hooks/exhaustive-deps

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

      {/* Issue details — the SAME component Scan Detail uses. A Bug is adapted
          into the shape it reads; chrome, sections and footer are shared. */}
      {detail && (() => {
        const idx = pageRows.findIndex((b) => b._id === detail._id);
        const go = (i) => { if (pageRows[i]) setDetail(pageRows[i]); };
        const statusSelect = (
          <select className="input !py-1 !text-xs !w-40" value={detail.status}
            onChange={(e) => setDetailStatus(e.target.value)}>
            {STATUS.map((st) => <option key={st} value={st}>{st.replace("_", " ")}</option>)}
          </select>
        );
        return (
          <FindingModal
            finding={{
              patternId: detail.patternId || origin?.patternId || "",
              patternName: cleanTitle(detail),
              category: detail.category,
              severity: SEV_BUCKET[detail.severity] || "info",
              level: detail.severity,
              file: detail.file,
              line: detail.line,
              match: detail.evidence,
              context: origin?.context || detail.evidence || "",
              snippet: origin?.snippet || null,
            }}
            scan={{ repository: detail.repository, project: detail.project, createdAt: detail.createdAt }}
            organization={bugOrg(detail)}
            // Drives the footer's Reopen button, exactly as suppression does on
            // Scan Detail: shown once the bug has moved off "open".
            supStatus={detail.status !== "open" ? detail.status : null}
            extraFix={detail.suggestedFix}
            index={idx < 0 ? 0 : idx}
            total={pageRows.length || 1}
            onPrev={() => go(idx - 1)}
            onNext={() => go(idx + 1)}
            onStatus={(st) => setDetailStatus(st)}
            onClose={() => setDetail(null)}
            recordSections={[
              { title: "Bug", rows: [
                ["Status", statusSelect],
                ["Priority", detail.priority || "—"],
                ["Severity", detail.severity],
                ["Category", catInfo(detail.category).label],
                ["Detected", new Date(detail.createdAt).toLocaleString()],
                ["Last updated", detail.updatedAt ? new Date(detail.updatedAt).toLocaleString() : "—"],
                ["File", <span className="font-mono text-[11.5px] break-all">{detail.file}:{detail.line}</span>, true],
                ["Evidence", <span className="font-mono text-[11.5px] break-all">{detail.evidence || "—"}</span>, true],
                detail.description ? ["Description", detail.description, true] : null,
                detail.suggestedFix ? ["Suggested fix", detail.suggestedFix, true] : null,
              ] },
              { title: "Origin", rows: [
                ["Repository", detail.repository?.name || "—"],
                ["Project", detail.project?.name || "—"],
                ["Rule", cleanTitle(detail)],
                ["Bug id", <span className="font-mono text-[11.5px] break-all">{detail._id}</span>],
              ] },
            ]}
          />
        );
      })()}
    </div>
  );
}
