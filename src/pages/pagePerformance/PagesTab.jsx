import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Badge, Modal, Field, useToast } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import FilterSelect from "../../components/FilterSelect.jsx";
import { StatusBadge, STATUS, METRIC_HELP, Spark, Meter, StatusChips, ago, fmtS, fmtN, fmtDT, fmtPct } from "./shared.jsx";
import { ResolveCell, resolveText, detailAnchor, useAiPrompt, AiPromptModal, Bulb } from "./Resolve.jsx";
import { ProblemSummaryModal } from "./ProblemSummary.jsx";
import { LoadTimeInfo, LoadTimeHelpModal, waitedMs, fmtWaited } from "./LoadTimeHelp.jsx";

const TYPES = [{ value: "", label: "All page types" }, ...["dashboard", "list", "detail", "report", "form", "settings", "other"].map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))];
const MEASURED = [{ value: "1", label: "Pages with loads" }, { value: "", label: "Every page" }];

const TYPE_ICON = { dashboard: "dashboard", list: "columns", detail: "file", report: "reports", form: "pencil", settings: "settings", other: "grip" };

// Every RepoGuard page with its figures for the period. Pages come from the
// application's own routes — nothing to add; Edit renames a page, pauses its
// monitoring or sets the page's own thresholds. Status chips above the table
// count the whole scope and filter it; each row carries a P95 sparkline and
// a meter against the critical threshold. "How to resolve" says what to do
// about each page, and the fix prompt (one row, or the selected rows)
// writes the whole fix request to copy into Claude (Resolve.jsx).
export default function PagesTab({ ctx }) {
  const { orgParam, period, compare, openPage, pagesStatus, live } = ctx;
  const toast = useToast();
  const prompt = useAiPrompt({ orgParam, period, compare });
  const [summary, setSummary] = useState(false); // the Problem summary window
  const [help, setHelp] = useState(null); // the row whose load times are explained ("How this is worked out")
  const [filters, setFilters] = useState({ status: pagesStatus || "", type: "", measured: "1" }); // status: the chip clicked on the Overview, if any
  const [editing, setEditing] = useState(null); // page row being edited
  const [reloadKey, setReloadKey] = useState(0);
  const [counts, setCounts] = useState(null);
  const [bucket, setBucket] = useState(""); // "hour" | "day" — one slot of the trend line, from the response
  const [thresholds, setThresholds] = useState(null);

  useEffect(() => { api.get("/page-performance/settings").then((s) => setThresholds(s.global.thresholds)).catch(() => {}); }, []);

  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/pages" + qs({ page, pageSize, sort: sort || "p95", dir: dir || "desc", q, period, organization: orgParam, status: filters.status, type: filters.type, measured: filters.measured }))
      .then((r) => { setCounts(r.counts); setBucket(r.period?.bucket || ""); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [orgParam, period, filters]);

  const critical = (r) => r.thresholds?.pageLoad?.critical ?? thresholds?.pageLoad?.critical ?? 4;
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "name", header: "Page", sortable: true, render: (r) => (
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0 bg-surface2 text-dim"><Icon name={TYPE_ICON[r.type] || "grip"} className="w-4 h-4" /></span>
        <span className="min-w-0"><span className="block text-ink font-medium truncate">{r.name}</span><span className="block text-[11px] font-mono text-muted truncate">{r.route}</span></span>
      </span>
    ) },
    { key: "spark", header: "Trend", headerSub: bucket ? `P95 per ${bucket} · needs opens in 2+ ${bucket}s` : "P95 over the period", sortable: false, exportValue: (r) => (r.spark || []).map((p) => p.p95).join(" "), render: (r) => <Spark points={r.spark} color={STATUS[r.status]?.color || "rgb(var(--c-accent))"} bucket={bucket} /> },
    { key: "loads", header: "Page loads", headerSub: "opens · users · time waited", headerTitle: METRIC_HELP.loads, sortable: true, className: "text-right tabular-nums", render: (r) => <span>{fmtN(r.loads)}<span className="block text-[11px] text-muted">{fmtN(r.users)} user{r.users === 1 ? "" : "s"}</span>
      {waitedMs(r) != null && <span className="inline-flex items-center gap-1 mt-1 text-[11px] text-dim bg-surface2 border border-line rounded-md px-1.5 py-px whitespace-nowrap" title="All the opens' load times added together (average × opens)">⏱ <b className="text-ink font-semibold">{fmtWaited(waitedMs(r))}</b> waited in total</span>}</span> },
    { key: "avg", header: "Average open", exportHeader: "Average open (Avg load)", headerSub: "Avg load · all opens ÷ opens", headerTitle: METRIC_HELP.avg, sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.avg)}</span> },
    { key: "p50", header: "Typical open", exportHeader: "Typical open (P50)", headerSub: "P50 · half were faster", headerTitle: METRIC_HELP.p50, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{fmtS(r.p50)}</span> },
    { key: "p95", header: "Slowest 5 of 100", exportHeader: "Slowest 5 of 100 (P95)", headerSub: "P95 · alerts use this", headerTitle: METRIC_HELP.p95, sortable: true, className: "text-right tabular-nums", render: (r) => <span className="inline-flex items-start gap-0.5"><Meter value={r.p95} critical={critical(r)} status={r.status} /><LoadTimeInfo onClick={() => setHelp(r)} /></span> },
    { key: "p99", header: "Slowest 1 of 100", exportHeader: "Slowest 1 of 100 (P99)", headerSub: "P99 · the worst opens", headerTitle: METRIC_HELP.p99, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{fmtS(r.p99)}</span> },
    { key: "ttfbAvg", header: "TTFB", headerTitle: "Time to first byte on full page loads (browser refresh): how long the server took to start answering.", sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{r.ttfbAvg ? fmtS(r.ttfbAvg) : "—"}</span> },
    { key: "lcpP75", header: "LCP", headerTitle: "Largest contentful paint on full page loads: when the biggest visible element appeared (75 % of loads were faster).", sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{r.lcpP75 ? fmtS(r.lcpP75) : "—"}</span> },
    { key: "errorRate", header: "Errors", headerTitle: METRIC_HELP.errorRate, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className={r.errorRate > 0 ? "text-danger font-semibold" : "text-muted"}>{fmtPct(r.errorRate)}</span> },
    { key: "resolve", header: "How to resolve", headerTitle: "What to do about the page, worked out from its own figures for the period — the reason under it. Fix prompt writes the whole fix request to copy into Claude.", sortable: false, hideable: true,
      exportValue: (r) => resolveText(r.resolve), render: (r) => <ResolveCell row={r} onOpen={(anchor) => { detailAnchor.id = anchor; openPage(r.route); }} onPrompt={() => prompt.generate([r])} /> },
    { key: "lastAt", header: "Last accessed", headerTitle: "When this page was last opened in the period.", sortable: true, hideable: true, exportValue: (r) => r.lastAt ? fmtDT(r.lastAt) : "", render: (r) => <span className="text-muted text-xs whitespace-nowrap" title={r.lastAt ? fmtDT(r.lastAt) : ""}>{ago(r.lastAt)}</span> },
    { key: "status", header: "Status", headerTitle: "Healthy · Warning · Slow · Critical — from the page's P95 (and TTFB, LCP, errors) against the thresholds.", sortable: true, render: (r) => <span className="inline-flex items-center gap-1.5"><StatusBadge status={r.status} />{!r.monitoring && <Badge tone="slate">Paused</Badge>}</span> },
  ];

  const toolbar = (
    <>
      <FilterSelect value={filters.measured} onChange={(v) => setFilters({ ...filters, measured: v })} options={MEASURED} />
      <FilterSelect value={filters.type} onChange={(v) => setFilters({ ...filters, type: v })} options={TYPES} />
    </>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <StatusChips counts={counts} value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })} allLabel="All pages" allCount={counts?.measured} />
        <button type="button" onClick={() => setSummary(true)} className="btn-ghost text-xs" title="Every page's problem in plain words — what is wrong, why it matters and what to do">
          <Icon name="menu" className="w-3.5 h-3.5 text-brand" /> Problem summary
          {counts && counts.warning + counts.slow + counts.critical > 0 && <span className="ml-0.5 px-1.5 py-px rounded-full bg-danger text-white text-[10px] font-extrabold leading-4">{counts.warning + counts.slow + counts.critical}</span>}
        </button>
        <span className="text-[11px] text-muted ml-auto">Status follows the page's P95 (and TTFB, LCP, errors) against the thresholds · hover a column header for its definition · click a row for the page view</span>
      </div>
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, period, orgParam, reloadKey]} refreshKey={live} exportName="page-performance"
        searchPlaceholder="Search page name or URL…" toolbar={toolbar} initialSort={{ key: "p95", dir: "desc" }} pageSize={25} getId={(r) => r.route}
        onRowClick={(r) => openPage(r.route)}
        selectable bulkActions={(routes) => (
          <button onClick={() => prompt.generate(routes, { onlyProblems: true })} title="One fix request for the selected pages that have a problem — healthy pages are left out. No AI key needed."
            className="px-3 py-1 rounded-lg bg-surface border border-brand/40 text-brand text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand/10">
            <Bulb className="w-3.5 h-3.5" /> Fix prompt ({routes.length})
          </button>
        )}
        rowActions={(r) => (
          <span className="inline-flex items-center gap-2">
            <button onClick={(e) => { e.stopPropagation(); openPage(r.route); }} className="text-muted hover:text-ink" title="View page"><Icon name="eye" className="w-4 h-4" /></button>
            <button onClick={(e) => { e.stopPropagation(); setEditing(r); }} className="text-muted hover:text-ink" title="Edit page"><Icon name="pencil" className="w-4 h-4" /></button>
          </span>
        )}
        emptyIcon="📈" emptyTitle="No records found" emptyHint="Page loads appear here as users open RepoGuard's pages." />
      <EditPageModal page={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setReloadKey((k) => k + 1); toast.success("Page updated successfully."); }} />
      <ProblemSummaryModal open={summary} onClose={() => setSummary(false)} ctx={ctx} prompt={prompt} />
      <LoadTimeHelpModal row={help} period={period} onClose={() => setHelp(null)} />
      <AiPromptModal prompt={prompt} />
    </>
  );
}

const LEVELS = ["warning", "slow", "critical"];
const METRICS = [["pageLoad", "Page load time (s)"], ["ttfb", "TTFB (s)"], ["lcp", "LCP (s)"], ["api", "API response (s)"], ["db", "Database query (s)"], ["errorRate", "Error rate (%)"]];

/** Edit a page's name, type, monitoring and threshold override. */
export function EditPageModal({ page, onClose, onSaved }) {
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const p = page;
  // (re)initialise when a page is opened; reopening clears earlier errors
  useEffect(() => {
    if (!p) { setForm(null); return; }
    const th = {}; for (const [m] of METRICS) th[m] = { warning: p.thresholds?.[m]?.warning ?? "", slow: p.thresholds?.[m]?.slow ?? "", critical: p.thresholds?.[m]?.critical ?? "" };
    setForm({ route: p.route, name: p.name || "", type: p.type || "other", monitoring: p.monitoring !== false, thresholds: th });
    setErrors({});
  }, [p]);
  if (!p || !form) return null;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setTh = (m, l, v) => setForm((f) => ({ ...f, thresholds: { ...f.thresholds, [m]: { ...f.thresholds[m], [l]: v } } }));
  const validate = () => {
    const e = {};
    if (!form.name.trim() || form.name.trim().length < 2) e.name = "Page Name is required (2–60 characters).";
    for (const [m] of METRICS) for (const l of LEVELS) { const v = form.thresholds[m][l]; if (v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0)) e.thresholds = "Thresholds must be positive numbers."; }
    setErrors(e);
    return !Object.keys(e).length;
  };
  const save = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      await api.put("/page-performance/pages" + qs({ route: form.route }), { name: form.name.trim(), type: form.type, monitoring: form.monitoring, thresholds: form.thresholds });
      onSaved();
    } catch (e) { toast.error("Update failed", e.message); }
    finally { setSaving(false); }
  };
  return (
    <Modal open={!!p} onClose={onClose} title={`Edit Page — ${p.name || p.route}`} wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Page"}</button></>}>
      <p className="text-xs text-muted mb-4">One of RepoGuard's own pages. The route cannot be changed; the name, type, monitoring and thresholds can. Leave a threshold empty to inherit the organization or global value.</p>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Page Name" required error={errors.name}><input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Enter Page Name" maxLength={60} /></Field>
        <Field label="Route"><input className="input" value={form.route} readOnly /></Field>
        <Field label="Page type" required>
          <select className="input" value={form.type} onChange={(e) => set("type", e.target.value)}>{TYPES.filter((t) => t.value).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-dim sm:col-span-2"><input type="checkbox" checked={form.monitoring} onChange={(e) => set("monitoring", e.target.checked)} /> Monitoring on (incidents and alerts for this page)</label>
      </div>
      <div className="mt-5">
        <p className="label">Threshold override for this page</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Metric</th><th className="th">Warning</th><th className="th">Slow</th><th className="th">Critical</th></tr></thead>
            <tbody>
              {METRICS.map(([m, label]) => (
                <tr key={m} className="border-t border-line">
                  <td className="cell text-dim">{label}</td>
                  {LEVELS.map((l) => <td key={l} className="cell"><input className="input w-24" value={form.thresholds[m][l]} onChange={(e) => setTh(m, l, e.target.value)} placeholder="inherit" inputMode="decimal" maxLength={8} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {errors.thresholds && <p className="text-danger text-[11px] mt-1.5">{errors.thresholds}</p>}
      </div>
    </Modal>
  );
}
