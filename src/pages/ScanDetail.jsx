import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Card, Badge, Spinner, EmptyState, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import StatusPill from "../components/StatusPill.jsx";
import FindingModal from "../components/FindingModal.jsx";
import { severityLevel, SeverityTag, LEVEL } from "../lib/severity.jsx";

// MUST stay identical to fingerprintOf() in Backend/src/services/suppression.js.
//
// A repository-level row (a "required pattern" rule) has file "(repository)",
// line 0 and a match of "Exists" / "Does Not Exist" — so every such rule in a
// category produced the SAME fingerprint, and marking one Resolved marked them
// all. Those rows are qualified with the rule id; every ordinary finding keeps
// the original fingerprint, so existing suppressions still match.
const REPO_LEVEL_FILE = "(repository)";
const fpOf = (f) => {
  const base = `${f.category || ""}|${f.file || ""}|${f.line ?? ""}|${f.match || ""}`;
  return f.file === REPO_LEVEL_FILE && f.patternId ? `${base}|${f.patternId}` : base;
};

const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };
const patTone = { danger: "red", warn: "yellow", info: "blue" };

export default function ScanDetail() {
  const { id } = useParams();
  const { user, isImpersonating } = useAuth();
  const isSuper = !!user?.isSuperAdmin && !isImpersonating;
  const toast = useToast();
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [levelFilter, setLevelFilter] = useState(null); // null = all severities
  const [statusFilter, setStatusFilter] = useState(null); // null|open|resolved|ignored|skipped
  const [featureFilter, setFeatureFilter] = useState(false); // show only Common Feature rows
  const [supMap, setSupMap] = useState({}); // fingerprint -> status
  const [openId, setOpenId] = useState(null); // finding._id shown in the detail modal

  // Super admins read across all orgs (the scan may belong to any tenant), then
  // act within that scan's own organization for writes.
  useEffect(() => {
    api.get("/scans/" + id + qs({ organization: isSuper ? "all" : undefined })).then(setScan).catch((e) => setError(e.message));
  }, [id, isSuper]);

  const repoId = scan?.repository?._id;
  const scanOrg = scan?.organization?._id || scan?.organization; // owning org id
  const ownerOrg = isSuper ? scanOrg : undefined; // scope writes/reads to the scan's org
  useEffect(() => {
    if (!repoId) return;
    api.get("/suppressions" + qs({ repository: repoId, organization: ownerOrg }))
      .then((list) => setSupMap(Object.fromEntries(list.map((s) => [s.fingerprint, s.status]))))
      .catch(() => {});
  }, [repoId, ownerOrg]);

  // Set the status (suppress / un-suppress) for one or more findings.
  const setFindingStatus = async (findings, status, clear) => {
    if (!repoId) return;
    // patternId travels with the item so the server builds the same fingerprint
    // this page does — it is what keeps repository-level rows independent.
    const items = findings.map((f) => ({ category: f.category, file: f.file, line: f.line, match: f.match, patternId: f.patternId }));
    try {
      await api.post("/suppressions" + qs({ organization: ownerOrg }), { repository: repoId, status, items });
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
    () => (scan?.findings || []).map((f, i) => {
      const level = severityLevel(f);
      const feature = f.category === "common-feature";
      // The scanner states the outcome explicitly. Older scans predate that
      // field, so fall back to the severity (a found feature drops to info) and
      // then to the label wording.
      const present = feature && (typeof f.present === "boolean"
        ? f.present
        : level.key === "minor" || /^exists$/i.test(String(f.match || "")));
      return { ...f, _id: `f${i}`, _level: level, _sup: supMap[fpOf(f)] || null, _feature: feature, _present: present };
    }),
    [scan, supMap]
  );

  // Common Feature rows are STATUS, not defects: one per feature, at repository
  // level ("Exists" / "Does Not Exist"). They stay in this table — every count,
  // filter, export and suppression behaves exactly as before — but they are
  // flagged here so the table can pin them to the top and render them as status.
  const featureRows = useMemo(() => rows.filter((r) => r._feature), [rows]);
  const featuresPresent = featureRows.filter((f) => f._present).length;

  const counts = useMemo(() => {
    const c = { critical: 0, risk: 0, major: 0, minor: 0 };
    rows.forEach((r) => { c[r._level.key]++; });
    return c;
  }, [rows]);

  // Status counts. "skipped" = suppressed on future scans (resolved OR ignored).
  const statusCounts = useMemo(() => {
    const c = { open: 0, resolved: 0, ignored: 0, skipped: 0, implemented: 0 };
    rows.forEach((r) => {
      // A feature the scan actually found is Implemented, whatever anyone set
      // earlier — the code is the truth, so it is neither Open nor suppressed.
      if (r._feature && r._present) { c.implemented++; return; }
      if (r._sup === "resolved") { c.resolved++; if (!r._feature) c.skipped++; }
      else if (r._sup === "ignored") { c.ignored++; if (!r._feature) c.skipped++; }
      else c.open++;
    });
    return c;
  }, [rows]);

  if (error) return <EmptyState icon="⚠" title="Scan not found" hint={error} />;
  if (!scan) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const stored = scan.findings?.length || 0;
  const total = scan.findingsCount || 0;

  const columns = [
    { key: "patternName", header: "Type", sortable: true,
      render: (f) => (f._feature ? (
        <span className="inline-flex items-center gap-2">
          <Badge tone="blue">Common Feature</Badge>
          <span className="text-ink">{f.patternName}</span>
        </span>
      ) : <Badge tone={patTone[f.severity]}>{f.patternName}</Badge>) },
    { key: "severity", header: "Severity", sortable: true,
      // Feature rows sort ABOVE every severity so they sit at the top of the
      // default (severity, desc) view — the whole point of putting them here.
      // Their own Severity tag is untouched, so counts and filters are unchanged.
      // Sorting by any other column, or by severity ascending, treats them
      // normally again.
      // Missing features rank above present ones: a feature that still needs
      // implementing is the actionable row, so it leads.
      sortValue: (f) => (f._feature ? LEVEL.critical.rank + (f._present ? 1 : 2) : f._level.rank),
      exportValue: (f) => f._level.label,
      render: (f) => <SeverityTag finding={f} /> },
    { key: "match", header: "Match", sortable: true, className: "font-mono text-xs break-all text-ink max-w-md",
      render: (f) => (f._feature
        ? <Badge tone={f._present ? "green" : "yellow"}>{f.match}</Badge>
        : <span className="font-mono text-xs break-all text-ink">{f.match}</span>) },
    { key: "file", header: "File", sortable: true, className: "font-mono text-xs text-muted",
      // "(repository)" says nothing. Show where the marker was found, or the
      // marker a developer needs to add.
      exportValue: (f) => (f._feature ? (f._present ? `${f.foundFile || ""}${f.foundFile ? ":" + f.foundLine : ""}` : f.pattern || f.file) : f.file),
      render: (f) => {
        if (!f._feature) return <span className="font-mono text-xs text-muted">{f.file}</span>;
        const text = f._present
          ? (f.foundFile ? `${f.foundFile}:${f.foundLine}` : "found in this repository")
          : (f.marker || "not found in this repository");
        return <span className="font-mono text-xs text-muted break-all">{text}</span>;
      } },
    { key: "line", header: "Line", sortable: true,
      // Line 0 does not exist — a repository-level row has no line.
      exportValue: (f) => (f._feature ? "" : f.line),
      render: (f) => (f._feature ? <span className="text-muted">—</span> : f.line) },
    { key: "status", header: "Status", hideable: false,
      exportValue: (f) => (f._feature && f._present ? "implemented" : f._sup || "open"),
      // stopPropagation: the row itself opens the detail modal, and changing a
      // status from the pill must not also open it.
      render: (f) => {
        // A feature the scan actually found is Implemented — decided by the
        // code, so there is nothing to choose. Marking something that
        // demonstrably exists as "Ignored" would only be a contradiction.
        if (f._feature && f._present) {
          return (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ok"
              title="Found in the repository by this scan. Set by the scan, not editable.">
              <Icon name="check" className="w-3.5 h-3.5" /> Implemented
            </span>
          );
        }
        // Everything else — including a MISSING feature — keeps the normal
        // control. Safe for feature rows because the scanner exempts them from
        // suppression, so setting a status records a decision without ever
        // removing the row from a later scan.
        return (
          <span onClick={(e) => e.stopPropagation()}>
            <StatusPill value={f._sup || "open"} options={["open", "resolved", "ignored"]} suppressed={!!f._sup}
              onChange={(s) => setFindingStatus([f], s)} />
          </span>
        );
      } },
  ];

  // Rows shown in the table, filtered by the active severity AND status chips.
  // (Plain computation — must stay below the early returns, so no hook here.)
  let visibleRows = levelFilter ? rows.filter((x) => x._level.key === levelFilter) : rows;
  if (featureFilter) visibleRows = visibleRows.filter((x) => x._feature);
  // `_implemented` is the locked state, so it is excluded from Open, and from
  // Skipped — a feature row is re-detected by every scan, never skipped.
  const isImplemented = (x) => x._feature && x._present;
  if (statusFilter === "open") visibleRows = visibleRows.filter((x) => !x._sup && !isImplemented(x));
  else if (statusFilter === "resolved") visibleRows = visibleRows.filter((x) => x._sup === "resolved" && !isImplemented(x));
  else if (statusFilter === "ignored") visibleRows = visibleRows.filter((x) => x._sup === "ignored" && !isImplemented(x));
  else if (statusFilter === "skipped") visibleRows = visibleRows.filter((x) => !!x._sup && !x._feature);
  else if (statusFilter === "implemented") visibleRows = visibleRows.filter(isImplemented);

  // Index of the finding shown in the detail modal, within the CURRENTLY VISIBLE
  // rows — so prev/next walk the filtered list, and a finding that a filter
  // change hides simply closes the modal (-1) rather than showing the wrong one.
  const openIdx = openId ? visibleRows.findIndex((r) => r._id === openId) : -1;

  // ---- Shared chip styling for the severity + status filter rows ----
  const facetLabel = "text-[10px] uppercase tracking-wider text-muted font-bold w-[58px] shrink-0";
  const allCls = (active) =>
    `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border transition select-none ${active ? "bg-brand text-white border-brand shadow-sm shadow-brand/20" : "border-line text-dim hover:text-ink hover:border-line2"}`;
  const dotCls = (tint, active, disabled = false) =>
    `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition select-none ring-1 ${tint} ${disabled ? "opacity-35 cursor-not-allowed ring-transparent" : active ? "ring-current shadow-sm" : "ring-transparent opacity-85 hover:opacity-100"}`;
  const num = (n, active) => <span className={`tabular-nums ${active ? "opacity-90" : "opacity-55"}`}>{n}</span>;

  // Clickable severity filter chips shown in the table's facets row.
  const Chips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Severity</span>
      <button onClick={() => setLevelFilter(null)} className={allCls(levelFilter === null)}>All {num(rows.length, levelFilter === null)}</button>
      {Object.values(LEVEL).reverse().map((l) => counts[l.key] > 0 && (
        <button key={l.key} onClick={() => setLevelFilter(levelFilter === l.key ? null : l.key)} className={dotCls(l.cls, levelFilter === l.key)}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> {l.label} {num(counts[l.key], levelFilter === l.key)}
        </button>
      ))}
      {/* Common Features sits on this row rather than one of its own: it filters
          the same table, and a third labelled row for a single chip was more
          chrome than it earned. Shown only when the scan has feature rows. */}
      {featureRows.length > 0 && (
        <button
          onClick={() => setFeatureFilter((v) => !v)}
          title={`${featuresPresent} of ${featureRows.length} present`}
          className={dotCls("bg-brand/15 text-brand", featureFilter)}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> Common Features {num(featureRows.length, featureFilter)}
        </button>
      )}
    </div>
  );

  // Status filter chips — the full lifecycle is always shown; statuses with no
  // findings are dimmed and disabled so the row stays balanced and discoverable.
  const STATUS_CHIPS = [
    { key: "open", label: "Open", tint: "bg-brand/15 text-brand" },
    { key: "resolved", label: "Resolved", tint: "bg-ok/15 text-ok" },
    { key: "ignored", label: "Ignored", tint: "bg-surface2 text-dim" },
    { key: "skipped", label: "Skipped", tint: "bg-warn/15 text-warn" },
    // Features the scan found in the repository. Set by the scan, not by a user.
    { key: "implemented", label: "Implemented", tint: "bg-ok/15 text-ok" },
  ];
  const StatusChips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Status</span>
      <button onClick={() => setStatusFilter(null)} className={allCls(statusFilter === null)}>All {num(rows.length, statusFilter === null)}</button>
      {STATUS_CHIPS.map((s) => {
        const n = statusCounts[s.key];
        const active = statusFilter === s.key;
        return (
          <button key={s.key} disabled={!n} onClick={() => setStatusFilter(active ? null : s.key)} className={dotCls(s.tint, active, !n)}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" /> {s.label} {num(n, active)}
          </button>
        );
      })}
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

      {/* Row click opens the full detail modal. Prev/next walk `visibleRows`,
          so the modal follows whatever severity/status filter is active. */}
      {openIdx >= 0 && (
        <FindingModal
          finding={visibleRows[openIdx]}
          scan={scan}
          organization={ownerOrg}
          supStatus={visibleRows[openIdx]._sup}
          occurrences={rows.filter((r) => r.patternId === visibleRows[openIdx].patternId).length}
          index={openIdx}
          total={visibleRows.length}
          onPrev={() => openIdx > 0 && setOpenId(visibleRows[openIdx - 1]._id)}
          onNext={() => openIdx < visibleRows.length - 1 && setOpenId(visibleRows[openIdx + 1]._id)}
          onStatus={(s) => setFindingStatus([visibleRows[openIdx]], s)}
          onClose={() => setOpenId(null)}
        />
      )}

      <DataTable
        columns={columns}
        rows={visibleRows}
        exportName={`${scan.repository?.name || "scan"}-findings`}
        initialSort={{ key: "severity", dir: "desc" }}
        pageSize={25}
        selectable
        onRowClick={(f) => setOpenId(f._id)}
        emptyIcon="🔍"
        emptyTitle="No findings"
        emptyHint="This scan produced no matches."
        facets={
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface2/40 px-3 py-2.5">
            <Chips />
            <div className="h-px bg-line/70" />
            <StatusChips />
          </div>
        }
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
