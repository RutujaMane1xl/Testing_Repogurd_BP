import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Badge } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const TEMPLATE = { scan_report: { label: "Report", tone: "brand" }, scan_critical_alert: { label: "Critical alert", tone: "red" } };
const initials = (e = "?") => (e.split("@")[0] || "?").slice(0, 2).toUpperCase();
const num = (v) => (v ?? 0).toLocaleString();

/* One cell of the counts strip. Its own component so the four read identically. */
function Stat({ label, value, sub, tone = "text-ink" }) {
  return (
    <div className="px-[18px] py-[15px] border-r border-line last:border-r-0">
      <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-muted">{label}</p>
      <p className={`text-[24px] font-bold mt-1.5 tabular-nums leading-tight ${tone}`}>{num(value)}</p>
      <p className="text-[11.5px] text-muted mt-0.5">{sub}</p>
    </div>
  );
}

export default function EmailLogs() {
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [filters, setFilters] = useState({ status: "", template: "" });
  // The rolling-window chip. When it is on, the table shows the same span the
  // stats strip counts, so the figure and the rows can never disagree.
  const [recent, setRecent] = useState(false);
  const [stats, setStats] = useState(null);
  // The server owns the window length, so the chip and the strip cannot drift
  // apart if it ever changes.
  const hours = stats?.windowHours ?? 24;

  // Counted on the server: the list is paginated, so counting the loaded rows
  // would only ever describe one page. Follows the organisation filter, as the
  // table does.
  useEffect(() => {
    api.get("/email-logs/stats" + qs({ organization: orgParam }))
      .then(setStats).catch(() => setStats(null));
  }, [orgParam]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/email-logs" + qs({ page, pageSize, sort, dir, q, status: filters.status, template: filters.template, recent: recent ? 1 : undefined, organization: orgParam })),
    [filters, recent, orgParam]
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
      <button type="button" onClick={() => setRecent((v) => !v)}
        title={recent ? "Show every email again" : `Show only the last ${hours} hours`}
        className={`h-8 inline-flex items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition ${
          recent ? "bg-brand/15 border-brand/55 text-brand" : "border-line bg-surface2 text-dim hover:text-ink"}`}>
        Last {hours} hours{recent && <span className="opacity-70 text-[10px]">✕</span>}
      </button>
    </>
  );

  return (
    <div>
      <PageHeader title="Email Logs" subtitle="Every scan report and alert email sent — recipient, delivery status and PDF attachment." />

      {/* The window at a glance. Failed stays grey at zero so the strip is quiet
          on a normal day, and turns red only when something actually failed. */}
      {stats && (
        <div className="card grid grid-cols-2 lg:grid-cols-4 mb-4 overflow-hidden">
          <Stat label={`Sent · last ${hours} hours`} value={stats.sent} tone="text-ok"
            sub={stats.change === 0
              ? "same as the period before"
              : <><span className={stats.change > 0 ? "text-ok font-bold" : "text-danger font-bold"}>
                  {stats.change > 0 ? "▲" : "▼"} {Math.abs(stats.change)}
                </span> vs the {hours} hours before</>} />
          <Stat label={`Failed · last ${hours} hours`} value={stats.failed}
            tone={stats.failed ? "text-danger" : "text-dim"}
            sub={stats.failed ? "rejected by the relay" : "nothing was rejected"} />
          <Stat label="With a PDF" value={stats.withPdf}
            sub={`of ${stats.total} — the rest are alerts`} />
          <Stat label="All time" value={stats.allTime}
            sub={`${stats.allSent} sent · ${stats.allFailed} failed`} />
        </div>
      )}

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam]} exportName="email-logs" getId={(r) => r._id}
        toolbar={toolbar} searchPlaceholder="Search recipient, subject, repository…"
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25} emptyIcon="✉" emptyTitle="No emails sent yet"
        emptyHint="Scan report emails appear here once a scan completes." />
    </div>
  );
}
