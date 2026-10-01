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

/* One cell of the counts strip. Its own component so the four read identically.
   `onClick` makes a tile a filter for that day; without it the tile is plain. */
function Stat({ label, value, sub, tone = "text-ink", active, onClick, children }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick}
      className={`text-left px-[18px] py-[15px] border-r border-line last:border-r-0 transition ${
        onClick ? "hover:bg-brand/5 cursor-pointer" : ""} ${active ? "bg-brand/10 shadow-[inset_0_-2px_0_rgb(var(--c-accent))]" : ""}`}>
      <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-muted">{label}</p>
      <p className={`text-[24px] font-bold mt-1.5 tabular-nums leading-tight ${tone}`}>{num(value)}</p>
      {sub && <p className="text-[11.5px] text-muted mt-0.5">{sub}</p>}
      {children}
    </Tag>
  );
}

/* Sent per day, oldest first. Decoration around real numbers — the tallest bar
   is whichever day actually sent most, so today is not flattered by scale. */
function Trend({ days }) {
  const max = Math.max(1, ...days.map((d) => d.sent));
  const last = days.length - 1;
  return (
    <div className="flex items-end gap-[3px] h-[26px] mt-[7px]">
      {days.map((d, i) => (
        <span key={i} title={`${new Date(d.date).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} — ${d.sent} sent`}
          style={{ height: `${Math.max(8, (d.sent / max) * 100)}%` }}
          className={`flex-1 rounded-t-[2px] ${
            i === last ? "bg-ok" : i === last - 1 ? "bg-brand" : "bg-brand/35"}`} />
      ))}
    </div>
  );
}

const dayLabel = (d) => (d ? new Date(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "");

export default function EmailLogs() {
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [filters, setFilters] = useState({ status: "", template: "" });
  // Which calendar day the table is narrowed to: "" | "today" | "yesterday".
  // The tiles set it, so the figure on a tile and the rows below always describe
  // the same day.
  const [day, setDay] = useState("");
  const [stats, setStats] = useState(null);

  // Counted on the server: the list is paginated, so counting the loaded rows
  // would only ever describe one page. Follows the organisation filter, as the
  // table does.
  useEffect(() => {
    api.get("/email-logs/stats" + qs({ organization: orgParam }))
      .then(setStats).catch(() => setStats(null));
  }, [orgParam]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/email-logs" + qs({ page, pageSize, sort, dir, q, status: filters.status, template: filters.template, day: day || undefined, organization: orgParam })),
    [filters, day, orgParam]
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
      {day && (
        <button type="button" onClick={() => setDay("")} title="Show every email again"
          className="h-8 inline-flex items-center gap-1.5 rounded-full border border-brand/55 bg-brand/15 px-3 text-[12px] font-semibold text-brand">
          {day === "today" ? "Today" : "Yesterday"}<span className="opacity-70 text-[10px]">✕</span>
        </button>
      )}
    </>
  );

  return (
    <div>
      <PageHeader title="Email Logs" subtitle="Every scan report and alert email sent — recipient, delivery status and PDF attachment." />

      {/* Calendar days, so "yesterday" means yesterday and the number stops
          moving once the day is over. Today and Yesterday filter the table. */}
      {stats && (
        <div className="card grid grid-cols-2 lg:grid-cols-4 mb-4 overflow-hidden">
          <Stat label="Today" value={stats.today.sent} tone="text-ok"
            active={day === "today"} onClick={() => setDay(day === "today" ? "" : "today")}
            sub={stats.change === 0
              ? "same as yesterday"
              : <><span className={stats.change > 0 ? "text-ok font-bold" : "text-danger font-bold"}>
                  {stats.change > 0 ? "▲" : "▼"} {Math.abs(stats.change)}
                </span> vs yesterday</>} />
          <Stat label="Yesterday" value={stats.yesterday.sent}
            active={day === "yesterday"} onClick={() => setDay(day === "yesterday" ? "" : "yesterday")}
            sub={stats.yesterday.failed
              ? <>{stats.yesterday.sent} sent · <span className="text-danger font-bold">{stats.yesterday.failed} failed</span></>
              : `${dayLabel(stats.trend?.[stats.trend.length - 2]?.date)} · all delivered`} />
          <Stat label={`Last ${stats.trendDays} days`} value={stats.trendTotal}>
            {stats.trend?.length > 0 && <Trend days={stats.trend} />}
          </Stat>
          <Stat label="All time" value={stats.allTime}
            sub={`${stats.allSent} sent · ${stats.allFailed} failed`} />
        </div>
      )}

      {/* `day` belongs here as well as in the fetcher: DataTable refetches off
          filterDeps, so leaving it out meant clicking a tile changed the query
          but never re-ran it. */}
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, day, orgParam]} exportName="email-logs" getId={(r) => r._id}
        toolbar={toolbar} searchPlaceholder="Search recipient, subject, repository…"
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25} emptyIcon="✉" emptyTitle="No emails sent yet"
        emptyHint="Scan report emails appear here once a scan completes." />
    </div>
  );
}
