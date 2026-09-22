import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Badge } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import { StatusBadge, STATUS, METRIC_HELP, Spark, Meter, StatusChips, OrgAvatar, Tile, fmtS, fmtN, fmtPct } from "./shared.jsx";

// One row per organization, each computed only from that organization's own
// page loads — paginated and sorted on the server. Clicking a row narrows the
// whole module to that organization.
export default function OrganisationsTab({ ctx }) {
  const { period, orgParam, selectOrg, openPage, live } = ctx;
  const [status, setStatus] = useState("");
  const [counts, setCounts] = useState(null);
  const [bucket, setBucket] = useState(""); // one slot of the trend line ("hour" | "day"), from the response
  const [thresholds, setThresholds] = useState(null);
  useEffect(() => { api.get("/page-performance/settings").then((s) => setThresholds(s.global.thresholds)).catch(() => {}); }, []);

  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/organizations" + qs({ page, pageSize, sort: sort || "p95", dir: dir || "desc", q, period, organization: orgParam, status }))
      .then((r) => { setCounts(r.counts); setBucket(r.period?.bucket || ""); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [period, orgParam, status]);

  const critical = thresholds?.pageLoad?.critical ?? 4;
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "name", header: "Organization", sortable: true, render: (r) => (
      <span className="flex items-center gap-2.5 min-w-0">
        <OrgAvatar name={r.name} />
        <span className="min-w-0"><span className="block text-ink font-medium truncate">{r.name}</span><span className="block text-[11px] text-muted truncate">{[r.plan, r.timezone, r.profile].filter(Boolean).join(" · ") || "—"}</span></span>
      </span>
    ) },
    { key: "spark", header: "Trend", headerSub: bucket ? `P95 per ${bucket}` : "", sortable: false, exportValue: (r) => (r.spark || []).map((p) => p.p95).join(" "), render: (r) => <Spark points={r.spark} color={STATUS[r.status]?.color || "rgb(var(--c-accent))"} bucket={bucket} /> },
    { key: "loads", header: "Page loads", headerTitle: METRIC_HELP.loads, sortable: true, className: "text-right tabular-nums", render: (r) => <span>{fmtN(r.loads)}<span className="block text-[11px] text-muted">{fmtN(r.users)} user{r.users === 1 ? "" : "s"}</span></span> },
    { key: "avg", header: "Average open", exportHeader: "Average open (Avg load)", headerSub: "Avg load", headerTitle: METRIC_HELP.avg, sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.avg)}</span> },
    { key: "p95", header: "Slowest 5 of 100", exportHeader: "Slowest 5 of 100 (P95)", headerSub: "P95 · alerts use this", headerTitle: METRIC_HELP.p95, sortable: true, className: "text-right tabular-nums", render: (r) => <Meter value={r.p95} critical={critical} status={r.status} /> },
    { key: "p99", header: "Slowest 1 of 100", exportHeader: "Slowest 1 of 100 (P99)", headerSub: "P99 · the worst opens", headerTitle: METRIC_HELP.p99, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{fmtS(r.p99)}</span> },
    { key: "errorRate", header: "Errors", headerTitle: METRIC_HELP.errorRate, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className={r.errorRate > 0 ? "text-danger font-semibold" : "text-muted"}>{fmtPct(r.errorRate)}</span> },
    { key: "slowest", header: "Slowest page", sortable: false, exportValue: (r) => r.slowest ? `${r.slowest.route} (${fmtS(r.slowest.p95)})` : "", render: (r) => r.slowest ? (
      <button type="button" className="text-left" onClick={(e) => { e.stopPropagation(); selectOrg(r.organization); openPage(r.slowest.route); }} title="Open this page for the organization">
        <span className="font-mono text-xs text-ink hover:text-brand">{r.slowest.route}</span><span className="block text-[11px] text-muted tabular-nums">{fmtS(r.slowest.p95)} P95</span>
      </button>
    ) : <span className="text-muted">—</span> },
    { key: "data", header: "Data size", sortable: false, hideable: true, exportValue: (r) => `${r.repositories} repos · ${r.bugs} bugs`, render: (r) => <span className="text-dim text-xs tabular-nums whitespace-nowrap">{fmtN(r.repositories)} repos<span className="block">{fmtN(r.bugs)} bugs</span></span> },
    { key: "openIncidents", header: "Incidents", sortable: true, render: (r) => r.openIncidents ? <Badge tone="red">{r.openIncidents} open</Badge> : <span className="text-muted">—</span> },
    { key: "status", header: "Status", sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
        <Tile icon="globe" label="Organizations with page loads" value={counts ? fmtN(counts.all) : "…"} sub="in this period" />
        <Tile icon="users" label="Users" value={counts ? fmtN(counts.users) : "…"} sub="hashed per day — never identified" />
        <Tile icon="activity" label="Page loads" value={counts ? fmtN(counts.loads) : "…"} sub="across these organizations" />
        <Tile icon="alert" label="Need attention" tone={counts && counts.critical ? "critical" : counts && counts.slow ? "slow" : counts && counts.warning ? "warning" : "healthy"} value={counts ? fmtN(counts.warning + counts.slow + counts.critical) : "…"} sub={counts ? `${counts.critical} critical · ${counts.slow} slow · ${counts.warning} warning` : ""} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <StatusChips counts={counts} value={status} onChange={setStatus} allLabel="All organizations" allCount={counts?.all} />
        <span className="text-[11px] text-muted ml-auto">Each row comes only from that organization's own page loads · click a row to narrow every tab to it</span>
      </div>
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[period, orgParam, status]} refreshKey={live} exportName="page-performance-organizations"
        searchPlaceholder="Search organization…" initialSort={{ key: "p95", dir: "desc" }} pageSize={10} getId={(r) => r.organization || "platform"}
        onRowClick={(r) => selectOrg(r.organization)}
        rowActions={(r) => <button onClick={(e) => { e.stopPropagation(); selectOrg(r.organization); }} className="text-muted hover:text-ink" title="Open this organization"><Icon name="eye" className="w-4 h-4" /></button>}
        emptyIcon="🏢" emptyTitle="No records found" emptyHint="Organizations appear here as their users open pages." />
    </>
  );
}
