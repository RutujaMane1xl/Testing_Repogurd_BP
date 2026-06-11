import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../api.js";
import { Card, Badge, Spinner, EmptyState, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import StatusPill from "../components/StatusPill.jsx";
import { severityLevel, SeverityTag, LEVEL } from "../lib/severity.jsx";

const fpOf = (f) => `${f.category || ""}|${f.file || ""}|${f.line ?? ""}|${f.match || ""}`;

const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };
const patTone = { danger: "red", warn: "yellow", info: "blue" };

export default function ScanDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [levelFilter, setLevelFilter] = useState(null); // null = all severities
  const [supMap, setSupMap] = useState({}); // fingerprint -> status

  useEffect(() => {
    api.get(`/scans/${id}`).then(setScan).catch((e) => setError(e.message));
  }, [id]);

  const repoId = scan?.repository?._id;
  useEffect(() => {
    if (!repoId) return;
    api.get(`/suppressions?repository=${repoId}`)
      .then((list) => setSupMap(Object.fromEntries(list.map((s) => [s.fingerprint, s.status]))))
      .catch(() => {});
  }, [repoId]);

  // Set the status (suppress / un-suppress) for one or more findings.
  const setFindingStatus = async (findings, status, clear) => {
    if (!repoId) return;
    const items = findings.map((f) => ({ category: f.category, file: f.file, line: f.line, match: f.match }));
    try {
      await api.post("/suppressions", { repository: repoId, status, items });
      setSupMap((prev) => {
        const m = { ...prev };
        items.forEach((it) => {
          const k = fpOf(it);
          if (status === "resolved" || status === "ignored") m[k] = status; else delete m[k];
        });
        return m;
      });
      clear?.();
      toast.success(`${findings.length} marked ${status}`, status === "open" ? undefined : "Skipped in future scans.");
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // Give each finding a stable id, severity, and current suppression status.
  const rows = useMemo(
    () => (scan?.findings || []).map((f, i) => ({ ...f, _id: `f${i}`, _level: severityLevel(f), _sup: supMap[fpOf(f)] || null })),
    [scan, supMap]
  );

  const counts = useMemo(() => {
    const c = { critical: 0, risk: 0, major: 0, minor: 0 };
    rows.forEach((r) => { c[r._level.key]++; });
    return c;
  }, [rows]);

  if (error) return <EmptyState icon="⚠" title="Scan not found" hint={error} />;
  if (!scan) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const stored = scan.findings?.length || 0;
  const total = scan.findingsCount || 0;

  const columns = [
    { key: "patternName", header: "Type", sortable: true,
      render: (f) => <Badge tone={patTone[f.severity]}>{f.patternName}</Badge> },
    { key: "severity", header: "Severity", sortable: true,
      sortValue: (f) => f._level.rank, exportValue: (f) => f._level.label,
      render: (f) => <SeverityTag finding={f} /> },
    { key: "match", header: "Match", sortable: true, className: "font-mono text-xs break-all text-ink max-w-md" },
    { key: "file", header: "File", sortable: true, className: "font-mono text-xs text-muted" },
    { key: "line", header: "Line", sortable: true },
    { key: "status", header: "Status", hideable: false, exportValue: (f) => f._sup || "open",
      render: (f) => (
        <StatusPill value={f._sup || "open"} options={["open", "resolved", "ignored"]} suppressed={!!f._sup}
          onChange={(s) => setFindingStatus([f], s)} />
      ) },
  ];

  // Rows shown in the table, filtered by the active severity chip.
  const visibleRows = levelFilter ? rows.filter((r) => r._level.key === levelFilter) : rows;

  // Clickable severity filter chips shown in the table's facets row.
  const Chips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Severity</span>
      <button onClick={() => setLevelFilter(null)}
        className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition ${levelFilter === null ? "bg-brand/15 border-brand text-ink" : "border-line text-dim hover:text-ink"}`}>
        All ({rows.length})
      </button>
      {Object.values(LEVEL).reverse().map((l) => counts[l.key] > 0 && (
        <button key={l.key} onClick={() => setLevelFilter(levelFilter === l.key ? null : l.key)}
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition ring-1 ${l.cls} ${levelFilter === l.key ? "ring-current" : "ring-transparent opacity-90 hover:opacity-100"}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> {counts[l.key]} {l.label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <Link to="/scans" className="inline-flex items-center gap-1 text-sm text-dim hover:text-ink mb-4">
        <Icon name="chevronLeft" className="w-4 h-4" /> Scans
      </Link>

      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="text-[22px] font-bold text-ink tracking-tight">{scan.repository?.name || "Repository"}</h1>
          <div className="flex items-center gap-2 mt-2 text-sm text-dim">
            <Badge tone={statusTone[scan.status]} dot>{scan.status}</Badge>
            <span>{(Array.isArray(scan.categories) && scan.categories.length) ? `${scan.categories.length} categories` : "All categories"}</span>
            <span className="text-line2">·</span>
            <span className="capitalize">{scan.trigger}</span>
            <span className="text-line2">·</span>
            <span>{new Date(scan.createdAt).toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          { label: "Findings", value: total.toLocaleString(), icon: "scan", tone: "bg-brand/12 text-brand" },
          { label: "Files scanned", value: scan.filesScanned?.toLocaleString() || 0, icon: "repo", tone: "bg-violet-500/12 text-violet-300" },
          { label: "Duration", value: `${(scan.durationMs / 1000).toFixed(1)}s`, icon: "schedule", tone: "bg-warn/12 text-warn" },
          { label: "Critical + Risk", value: counts.critical + counts.risk, icon: "alert", tone: "bg-danger/12 text-danger" },
        ].map((s) => (
          <Card key={s.label} className="card-hover">
            <div className={`w-9 h-9 grid place-items-center rounded-lg ${s.tone} mb-3`}><Icon name={s.icon} className="w-[18px] h-[18px]" /></div>
            <p className="text-[26px] font-bold text-ink leading-none">{s.value}</p>
            <p className="text-sm text-dim mt-1.5">{s.label}</p>
          </Card>
        ))}
      </div>

      {scan.error && <p className="text-danger text-sm mb-4">Error: {scan.error}</p>}

      <div className="flex items-start gap-2.5 text-sm rounded-xl px-4 py-3 mb-4 bg-brand/8 border border-brand/25 text-ink">
        <Icon name="alert" className="w-4 h-4 mt-0.5 text-brand shrink-0" />
        <span>Mark findings <b className="text-ok">Resolved</b> or <b className="text-muted">Ignored</b> to suppress them — they'll be skipped on this repository's future scans. Set back to <b>Open</b> to un-suppress.</span>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-dim">Findings</h2>
        {total > stored && (
          <span className="text-xs text-muted">Showing first {stored.toLocaleString()} of {total.toLocaleString()} (capped)</span>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={visibleRows}
        exportName={`${scan.repository?.name || "scan"}-findings`}
        initialSort={{ key: "severity", dir: "desc" }}
        pageSize={25}
        selectable
        emptyIcon="🔍"
        emptyTitle="No findings"
        emptyHint="This scan produced no matches."
        facets={<Chips />}
        bulkActions={(ids, clear) => {
          const picked = visibleRows.filter((r) => ids.includes(r._id));
          return (
            <>
              <button onClick={() => setFindingStatus(picked, "resolved", clear)} className="px-2.5 py-1 rounded-lg bg-ok/12 border border-ok/40 text-ok text-xs inline-flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Resolve</button>
              <button onClick={() => setFindingStatus(picked, "ignored", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs inline-flex items-center gap-1.5"><Icon name="x" className="w-3.5 h-3.5" /> Ignore</button>
              <button onClick={() => setFindingStatus(picked, "open", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs">Reopen</button>
            </>
          );
        }}
      />
    </div>
  );
}
