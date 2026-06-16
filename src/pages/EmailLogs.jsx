import { useCallback, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Badge } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const TEMPLATE = { scan_report: { label: "Report", tone: "brand" }, scan_critical_alert: { label: "Critical alert", tone: "red" } };
const initials = (e = "?") => (e.split("@")[0] || "?").slice(0, 2).toUpperCase();

export default function EmailLogs() {
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [filters, setFilters] = useState({ status: "", template: "" });

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/email-logs" + qs({ page, pageSize, sort, dir, q, status: filters.status, template: filters.template, organization: orgParam })),
    [filters, orgParam]
  );

  const columns = [
    { key: "recipient", header: "Recipient", sortable: true,
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg grid place-items-center text-[10px] font-bold bg-brand/15 text-brand shrink-0">{initials(r.recipient)}</span>
          <span className="text-ink font-medium truncate">{r.recipient}</span>
        </div>
      ) },
    ...(showOrg ? [{ key: "organizationName", header: "Organization", render: (r) => <span className="text-dim">{r.organizationName || "—"}</span> }] : []),
    { key: "context", header: "Project / Repository", exportValue: (r) => `${r.projectName || "—"} / ${r.repositoryName || "—"}`,
      render: (r) => <div className="min-w-0"><p className="text-ink truncate">{r.repositoryName || "—"}</p><p className="text-muted text-xs truncate">{r.projectName || "—"}</p></div> },
    { key: "subject", header: "Subject", className: "max-w-xs", render: (r) => <span className="text-dim truncate block">{r.subject}</span> },
    { key: "template", header: "Type", render: (r) => { const t = TEMPLATE[r.template] || { label: r.template, tone: "slate" }; return <Badge tone={t.tone}>{t.label}</Badge>; } },
    { key: "createdAt", header: "Sent", sortable: true, exportValue: (r) => new Date(r.createdAt).toLocaleString(), render: (r) => <span className="text-muted whitespace-nowrap">{relativeTime(r.createdAt)}</span> },
    { key: "status", header: "Delivery", sortable: true,
      exportValue: (r) => ({ sent: "Sent", skipped: "Muted", failed: "Failed" }[r.status] || r.status),
      render: (r) => {
        const m = { sent: ["green", "Sent"], skipped: ["slate", "Muted"], failed: ["red", "Failed"] }[r.status] || ["slate", r.status];
        return <Badge tone={m[0]} dot title={r.error || undefined}>{m[1]}</Badge>;
      } },
    { key: "pdfAttached", header: "PDF", exportValue: (r) => (r.pdfAttached ? "Attached" : "—"),
      render: (r) => r.template === "scan_critical_alert" ? <span className="text-muted text-xs">N/A</span> : <Badge tone={r.pdfAttached ? "green" : "slate"}>{r.pdfAttached ? "Attached" : "—"}</Badge> },
  ];

  const toolbar = (
    <>
      {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All deliveries" }, { value: "sent", label: "Sent" }, { value: "skipped", label: "Muted" }, { value: "failed", label: "Failed" }]} />
      <FilterSelect icon="mail" value={filters.template} onChange={(v) => setFilters({ ...filters, template: v })}
        options={[{ value: "", label: "All types" }, { value: "scan_report", label: "Report" }, { value: "scan_critical_alert", label: "Critical alert" }]} />
    </>
  );

  return (
    <div>
      <PageHeader title="Email Logs" subtitle="Every scan report and alert email sent — recipient, delivery status and PDF attachment." />
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam]} exportName="email-logs" getId={(r) => r._id}
        toolbar={toolbar} searchPlaceholder="Search recipient, subject, repository…"
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25} emptyIcon="✉" emptyTitle="No emails sent yet"
        emptyHint="Scan report emails appear here once a scan completes." />
    </div>
  );
}
