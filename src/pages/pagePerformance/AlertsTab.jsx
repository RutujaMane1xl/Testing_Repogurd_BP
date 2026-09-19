import { useCallback, useState } from "react";
import { api, qs } from "../../api.js";
import DataTable from "../../components/DataTable.jsx";
import FilterSelect from "../../components/FilterSelect.jsx";
import { Card } from "../../components/ui.jsx";
import { ToneBadge, ALERT_TYPE, fmtDT, incNo, SectionTitle } from "./shared.jsx";

const TYPES = [{ value: "", label: "All alert types" }, ...Object.entries(ALERT_TYPE).map(([v, [l]]) => ({ value: v, label: l }))];
const DELIVERY = [{ value: "", label: "All deliveries" }, { value: "sent", label: "Sent" }, { value: "failed", label: "Failed" }, { value: "skipped", label: "Skipped" }, { value: "suppressed", label: "Suppressed" }];
const DELIVERY_PAIR = { sent: ["Sent", "green"], failed: ["Failed", "red"], skipped: ["Skipped", "slate"], suppressed: ["Suppressed", "slate"] };

// Every alert decision the monitor made: sent, retried, failed, or suppressed
// by the cooldown — with the recipients. The email itself is also in Email Logs.
export default function AlertsTab({ ctx }) {
  const { orgParam, openPage, openIncident, isAll, live } = ctx;
  const [filters, setFilters] = useState({ type: "", status: "" });

  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/alerts" + qs({ page, pageSize, sort, dir, q, organization: orgParam, type: filters.type, status: filters.status }))
      .then((r) => ({ ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) })),
  [orgParam, filters]);

  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "createdAt", header: "When", sortable: true, exportValue: (r) => fmtDT(r.createdAt), render: (r) => <span className="text-dim text-xs tabular-nums">{fmtDT(r.createdAt)}</span> },
    { key: "type", header: "Type", sortable: true, render: (r) => <ToneBadge pair={ALERT_TYPE[r.type]} /> },
    ...(isAll ? [{ key: "organization", header: "Organization", sortable: false, exportValue: (r) => r.organization?.name || "", render: (r) => <span className="text-dim">{r.organization?.name || "Platform"}</span> }] : []),
    { key: "pageName", header: "Page", sortable: true, render: (r) => <button type="button" className="text-left" onClick={(e) => { e.stopPropagation(); openPage(r.route); }}><span className="text-ink font-medium hover:text-brand">{r.pageName}</span><span className="block text-[11px] font-mono text-muted">{r.route}</span></button> },
    { key: "incidentNumber", header: "Incident", sortable: false, exportValue: (r) => incNo(r.incidentNumber), render: (r) => r.incident ? <button type="button" className="font-mono text-xs text-brand" onClick={(e) => { e.stopPropagation(); openIncident(r.incident); }}>{incNo(r.incidentNumber)}</button> : "—" },
    { key: "recipients", header: "Recipients", sortable: false, exportValue: (r) => (r.recipients || []).join(", "), render: (r) => <span className="text-dim text-xs break-all">{(r.recipients || []).join(", ") || "—"}</span> },
    { key: "status", header: "Delivery", sortable: true, exportValue: (r) => r.status, render: (r) => <span className="inline-flex flex-col gap-0.5"><ToneBadge pair={DELIVERY_PAIR[r.status] || [r.status, "slate"]} />{(r.reason || r.error) && <span className="text-[11px] text-muted">{r.reason || r.error}</span>}</span> },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title="How alerts are sent" sub="Recipients are the alert recipients in Settings and, when enabled, the organization's owner. One email per incident and severity; repeats inside the cooldown are recorded as suppressed; a recovery email closes the loop." />
      </Card>
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam]} refreshKey={live} exportName="page-performance-alerts"
        searchPlaceholder="Search page, recipient or subject…" initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        toolbar={<><FilterSelect value={filters.type} onChange={(v) => setFilters({ ...filters, type: v })} options={TYPES} /><FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })} options={DELIVERY} /></>}
        emptyIcon="📭" emptyTitle="No records found" emptyHint="Alerts appear here when an incident opens, escalates or recovers." />
    </div>
  );
}
