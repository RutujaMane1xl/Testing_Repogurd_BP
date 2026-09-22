import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Card, Spinner, Badge, useToast } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import FilterSelect from "../../components/FilterSelect.jsx";
import { Tile, Delta, LineChart, Legend, Bars, SectionTitle, StatusBadge, ToneBadge, METRIC_HELP, INCIDENT_STATUS, ALERT_TYPE, SEVERITY_LABEL, fmtS, fmtSec, fmtN, fmtDT, fmtPct, incNo, thresholdLines } from "./shared.jsx";
import { EditPageModal } from "./PagesTab.jsx";
import { detailAnchor, useAiPrompt, AiPromptModal, Bulb } from "./Resolve.jsx";
import { LoadTimeInfo, LoadTimeHelpModal } from "./LoadTimeHelp.jsx";

/** Why the page has its colour, in one clause: the P95 against its limit, or the failed requests / full-reload figures when those are what crossed a limit. */
function colourReason(now, t, status) {
  const p95s = now.p95 != null ? now.p95 / 1000 : null, p95Over = p95s != null && p95s > t.pageLoad.warning, errOver = now.errorRate > t.errorRate.warning;
  const limit = status === "critical" ? t.pageLoad.critical : status === "slow" ? t.pageLoad.slow : t.pageLoad.warning;
  if (status === "healthy") return `comes from the ${fmtS(now.p95)} being under the ${fmtSec(t.pageLoad.warning)} limit${now.errorRate ? ` (${fmtPct(now.errorRate)} of opens had a failed request — under the ${t.errorRate.warning} % limit)` : ""}`;
  if (p95Over) return `comes from the ${fmtS(now.p95)} being over the ${fmtSec(limit)} limit${errOver ? ` (and ${fmtPct(now.errorRate)} of opens had a failed request)` : ""}`;
  if (errOver) return `comes from ${fmtPct(now.errorRate)} of opens having a failed request (limit ${t.errorRate.warning} %) — the loading time itself is within the limit`;
  return "comes from the first-byte or main-content time on full reloads being over its limit — the loading time itself is within the limit";
}
/** The plain meaning under a tile's number (the compare delta follows it). */
const Plain = ({ children }) => <span className="block text-[11px] text-dim leading-snug mb-1 [&_b]:text-ink [&_b]:font-semibold">{children}</span>;

// One page, one scope: figures against the compare period, the timeline with
// incident band and backend restarts, where the time goes, the API calls and
// database commands behind it, split by project scope / organization / device,
// and the diagnosis with recommended actions.
export default function PageDetailTab({ ctx, route }) {
  const { orgParam, period, compare, openIncident, isAll, openGuide, live } = ctx;
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const prompt = useAiPrompt({ orgParam, period, compare });
  const [help, setHelp] = useState(false); // "How this is worked out" — the load-time figures explained

  // A filter or page change reloads with the spinner; the live tick quietly.
  useEffect(() => {
    let alive = true;
    const first = !data || data.page.route !== route || data.period.key !== period;
    if (first) { setData(null); setError(""); }
    api.get("/page-performance/pages/detail" + qs({ route, period, compare, organization: orgParam }))
      .then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [route, period, compare, orgParam, reloadKey, live]); // eslint-disable-line react-hooks/exhaustive-deps
  // "See the API calls / database commands" from the Pages tab: scroll to that table once the page has loaded
  useEffect(() => {
    if (!data || !detailAnchor.id) return;
    const id = detailAnchor.id; detailAnchor.id = null;
    const t = setTimeout(() => document.getElementById(`pp-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => clearTimeout(t);
  }, [data]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <div className="py-16 grid place-items-center"><Spinner className="w-6 h-6" /></div>;
  const { page, now, before, thresholds: t, contributors, scopes, organisations, breakdown, incidents, alerts, deployments, diagnosis, openIncident: open } = data;
  const series = [
    { key: "p95", label: "P95", color: "rgb(var(--c-danger))", values: data.trend.map((b) => ({ at: b.at, v: b.p95 })) },
    { key: "avg", label: "Average", color: "rgb(var(--c-accent))", values: data.trend.map((b) => ({ at: b.at, v: b.avg })) },
  ];
  const vital = (v, levels, unit = "s") => v == null ? "—" : levels ? `${v / 1000 > levels.critical ? "critical" : v / 1000 > levels.slow ? "slow" : v / 1000 > levels.warning ? "warning" : "healthy"} · ${unit === "s" ? `> ${fmtSec(levels.warning)} warns` : ""}` : "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink flex items-center gap-2 flex-wrap">{page.name} <StatusBadge status={data.status} />{!page.monitoring && <Badge tone="slate">Monitoring paused</Badge>}</h2>
          <p className="text-xs text-muted mt-1 font-mono">{page.route} <span className="font-sans">· Type: {page.type}</span></p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost text-xs" onClick={() => openGuide("load")} title="What every figure means and how it is measured"><Icon name="info" className="w-3.5 h-3.5 text-brand" /> How these are measured</button>
          <button className="btn-ghost text-xs" onClick={() => prompt.generate([page])} title="Writes the whole fix request for this page — copy it into Claude or any assistant. No AI key needed."><Bulb className="w-3.5 h-3.5 text-brand" /> Fix prompt</button>
          <button className="btn-ghost text-xs" onClick={() => setEditing(page)}><Icon name="pencil" className="w-3.5 h-3.5" /> Edit page &amp; thresholds</button>
          {open && <button className="btn-danger text-xs" onClick={() => openIncident(open._id)}>{incNo(open.number)} · {SEVERITY_LABEL[open.severity]}</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <Tile icon="activity" label="Page loads" title={METRIC_HELP.loads} value={fmtN(now.loads)} sub={<Plain>{fmtN(now.users)} user{now.users === 1 ? "" : "s"} · <b>{fmtN(now.loads)} open{now.loads === 1 ? "" : "s"}</b>, each with its own stopwatch time</Plain>} />
        <Tile icon="activity" label="Average open" title={METRIC_HELP.avg} value={fmtS(now.avg)} sub={<><Plain>the {fmtN(now.loads)} time{now.loads === 1 ? "" : "s"} <b>added up ÷ {fmtN(now.loads)}</b></Plain><Delta now={now.avg} before={before.avg} /></>} />
        <Tile icon="reports" label="Typical open (P50)" title={METRIC_HELP.p50} value={fmtS(now.p50)} sub={<><Plain><b>half of the opens were faster</b> than this — what most users feel</Plain><Delta now={now.p50} before={before.p50} /></>} />
        <Tile icon="reports" label="3 of 4 faster (P75)" title={METRIC_HELP.p75} value={fmtS(now.p75)} sub={<><Plain><b>3 of every 4 opens</b> finished within this</Plain><Delta now={now.p75} before={before.p75} /></>} />
        <Tile icon="reports" label={<>Slowest 5 of 100 (P95) <LoadTimeInfo onClick={() => setHelp(true)} /></>} title={METRIC_HELP.p95} value={fmtS(now.p95)} tone={data.status} sub={<><Plain><b>95 of 100 opens within this</b> — alerts &amp; the colour use it · limit {fmtSec(t.pageLoad.warning)} / {fmtSec(t.pageLoad.slow)} / {fmtSec(t.pageLoad.critical)}</Plain><Delta now={now.p95} before={before.p95} /></>} />
        <Tile icon="reports" label="Slowest 1 of 100 (P99)" title={METRIC_HELP.p99} value={fmtS(now.p99)} sub={<><Plain><b>the worst open</b> anyone had — 99 of 100 were within this</Plain><Delta now={now.p99} before={before.p99} /></>} />
      </div>
      {/* the six figures read together, in plain words — and a warning when there are too few opens for them to mean much */}
      {now.loads > 0 && (
        <div className="grid lg:grid-cols-[1fr_auto] gap-3 items-center rounded-xl border border-brand/30 bg-brand/5 px-3.5 py-3">
          <p className="text-[12.5px] text-dim leading-relaxed">
            <b className="text-ink font-semibold">In plain words:</b> this page was opened <b className="text-ink">{fmtN(now.loads)} time{now.loads === 1 ? "" : "s"}</b> by {fmtN(now.users)} user{now.users === 1 ? "" : "s"} in the period. Put the {fmtN(now.loads)} open{now.loads === 1 ? "" : "s"} in a line from fastest to slowest: the middle one is <b className="text-ink">{fmtS(now.p50)}</b> (typical), 3 of 4 are within <b className="text-ink">{fmtS(now.p75)}</b>, 95 of 100 are within <b className="text-ink">{fmtS(now.p95)}</b>, and the slowest {now.loads >= 100 ? "1 of 100 is over" : "is"} <b className="text-ink">{fmtS(now.p99)}</b>. Adding the times up and dividing by {fmtN(now.loads)} gives the average, <b className="text-ink">{fmtS(now.avg)}</b>{now.avg != null && now.p50 != null && now.avg > now.p50 * 1.3 ? " — pulled up by the few slow opens, which is why it is higher than the typical open" : ""}.
            {" "}The <b className="text-ink">{({ healthy: "Healthy", warning: "Warning", slow: "Slow", critical: "Critical" })[data.status] || data.status}</b> colour {colourReason(now, t, data.status)}.
            {" "}<button type="button" onClick={() => setHelp(true)} className="text-brand font-semibold hover:underline">How this is worked out →</button>
          </p>
          {now.loads < 20 && <p className="text-[12px] text-warn bg-warn/10 border border-warn/35 rounded-lg px-2.5 py-2 max-w-[360px]">⚠ <b className="text-ink font-semibold">Only {fmtN(now.loads)} open{now.loads === 1 ? "" : "s"}</b> — with so few, "typical" and "slowest" are simply {now.loads === 1 ? "that one open" : "those opens"}. The figures start to mean something from about 20 opens.</p>}
        </div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <Tile icon="send" label="TTFB (full loads)" value={fmtS(now.ttfbAvg)} sub={vital(now.ttfbAvg, t.ttfb)} />
        <Tile icon="eye" label="FCP (full loads)" value={fmtS(now.fcpAvg)} sub="first paint" />
        <Tile icon="eye" label="LCP P75 (full loads)" value={fmtS(now.lcpP75)} sub={vital(now.lcpP75, t.lcp)} />
        <Tile icon="columns" label="CLS" value={now.cls == null ? "—" : now.cls.toFixed(3)} sub={now.cls == null ? "" : now.cls > 0.25 ? "poor" : now.cls > 0.1 ? "needs improvement" : "good"} />
        <Tile icon="play" label="INP P75" value={fmtS(now.inpP75)} sub={now.inpP75 == null ? "" : now.inpP75 > 500 ? "poor" : now.inpP75 > 200 ? "needs improvement" : "good"} />
        <Tile icon="alert" label="Loads with a failed request" value={fmtPct(now.errorRate)} sub={`> ${t.errorRate.warning} % warns`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-3 sm:gap-4">
        <Card className="lg:col-span-2">
          <SectionTitle title="Load time over the period" sub={`P95 and average per ${data.period.bucket} · ${data.period.timezone}${open ? " · the incident window is shaded" : ""}`} />
          <LineChart series={series} lines={thresholdLines(t)} markers={deployments.map((d) => ({ at: d.at, label: "Backend restart" }))} band={open ? { from: open.startedAt, to: open.resolvedAt || new Date() } : null} bucket={data.period.bucket} timezone={data.period.timezone} />
          <Legend items={[{ label: "P95", color: "rgb(var(--c-danger))" }, { label: "Average", color: "rgb(var(--c-accent))" }, { label: "Backend restart", color: "rgb(var(--c-muted))" }, ...(open ? [{ label: "Incident window", color: "rgb(var(--c-danger))", opacity: .2, bar: true }] : [])]} />
        </Card>
        <Card>
          <SectionTitle title="Where the time goes" sub={contributors.total ? `Average share of a ${fmtS(contributors.total)} load · measured in RepoGuard's own backend` : "No loads in this period"} />
          <Bars rows={contributors.parts.map((p) => ({ label: p.label, value: p.ms, share: p.share, color: p.label.startsWith("Database") ? "rgb(var(--c-danger))" : p.label.startsWith("API") ? "rgb(var(--c-warn))" : p.label.startsWith("Frontend") ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))" }))} />
          <div className="mt-4 space-y-2">
            {data.resolve && (
              <div className={`border-l-[3px] rounded-r-lg px-3 py-2 text-[12.5px] ${data.resolve.kind === "ok" ? "border-ok bg-ok/10" : "border-brand bg-brand/10"}`}>
                <p className="font-semibold text-ink">How to resolve</p>
                <p className="text-ink mt-0.5">{data.resolve.text}</p>
                {data.resolve.why && <p className="text-muted text-[11.5px] mt-0.5"><span className="text-dim font-semibold">Why:</span> {data.resolve.why}</p>}
              </div>
            )}
            {diagnosis ? (
              <>
                {diagnosis.causes.map((c, i) => (
                  <div key={i} className={`border-l-[3px] rounded-r-lg px-3 py-2 text-[12.5px] ${c.confidence === "high" ? "border-danger bg-danger/10" : c.confidence === "medium" ? "border-warn bg-warn/10" : "border-line2 bg-surface2"}`}>
                    <p className="font-semibold text-ink">Possible cause · {c.confidence} confidence</p><p className="text-dim mt-0.5">{c.text}</p>
                  </div>
                ))}
                {!!diagnosis.recommendations?.length && (
                  <div className="border-l-[3px] border-brand bg-brand/10 rounded-r-lg px-3 py-2 text-[12.5px]">
                    <p className="font-semibold text-ink">Recommended actions</p>
                    <ol className="list-decimal pl-4 mt-1 space-y-1 text-dim">{diagnosis.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ol>
                  </div>
                )}
                {diagnosis.baseline?.avg ? <p className="text-[11px] text-muted">7-day baseline before this window: average {fmtSec(diagnosis.baseline.avg)} · P95 {fmtSec(diagnosis.baseline.p95)}</p> : null}
              </>
            ) : <p className="text-[11.5px] text-muted">{isAll ? "Pick one organization in the filter above for a diagnosis — causes are attributed per organization." : "A diagnosis appears once this page has loads in the period."}</p>}
          </div>
        </Card>
      </div>

      <div id="pp-apis"><ApiCallsTable ctx={ctx} route={route} /></div>

      <div className="grid lg:grid-cols-3 gap-3 sm:gap-4 items-start">
        <div className="lg:col-span-2" id="pp-queries"><DbCommandsTable ctx={ctx} route={route} /></div>
        <Card>
          <SectionTitle title="Who and how" sub="Split by project scope, device and browser" />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">By selected scope</p>
          <Bars rows={scopes.map((s) => ({ label: s.label, value: s.p95, share: null, color: "rgb(var(--c-accent))" }))} />
          <p className="text-[11px] text-muted mt-2 mb-4">P95 by the project or repository the user had selected — the wider the scope, the more data the page reads.</p>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">By device · browser</p>
          <div className="text-[12.5px] space-y-1">
            {breakdown.devices.map((d) => <p key={d.key} className="flex justify-between"><span className="text-dim">{d.key[0].toUpperCase() + d.key.slice(1)}</span><span className="tabular-nums">{fmtN(d.loads)} loads · P95 {fmtS(d.p95)}</span></p>)}
            <div className="flex flex-wrap gap-1.5 pt-2">{breakdown.browsers.map((b) => <Badge key={b.key} tone="slate">{b.key} {fmtN(b.loads)}</Badge>)}</div>
            {!!breakdown.kinds.length && <p className="text-[11px] text-muted pt-2">{breakdown.kinds.map((k) => `${k.key === "load" ? "Full loads" : "In-app navigations"}: ${fmtN(k.loads)} (P95 ${fmtS(k.p95)})`).join(" · ")}</p>}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-3 sm:gap-4">
        {isAll && (
          <Card pad={false}>
            <div className="px-5 pt-4"><SectionTitle title="Same page, other organizations" sub="Whether it is the page or the data" /></div>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr><th className="th">Organization</th><th className="th text-right">Page loads</th><th className="th text-right">Users</th><th className="th text-right">Avg</th><th className="th text-right">P95</th></tr></thead>
              <tbody>{organisations.map((o) => <tr key={o.organization || "p"} className="border-t border-line"><td className="cell text-ink">{o.name}</td><td className="cell text-right tabular-nums">{fmtN(o.loads)}</td><td className="cell text-right tabular-nums">{fmtN(o.users)}</td><td className="cell text-right tabular-nums">{fmtS(o.avg)}</td><td className="cell text-right tabular-nums">{fmtS(o.p95)}</td></tr>)}
              {!organisations.length && <tr><td className="cell text-muted text-center py-6" colSpan={5}>No records found.</td></tr>}</tbody>
            </table></div>
          </Card>
        )}
        <Card>
          <SectionTitle title="Incident and alert history" sub="This page · this scope" />
          <div className="space-y-2 text-[12.5px]">
            {incidents.map((i) => (
              <button key={i._id} type="button" onClick={() => openIncident(i._id)} className="w-full text-left flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface2">
                <span className="font-mono text-xs text-brand">{incNo(i.number)}</span><ToneBadge pair={[SEVERITY_LABEL[i.severity], i.severity === "critical" ? "red" : i.severity === "slow" ? "orange" : "yellow"]} /><ToneBadge pair={INCIDENT_STATUS[i.status]} />
                <span className="text-dim">{i.organization?.name ? `${i.organization.name} · ` : ""}{fmtDT(i.startedAt)} · P95 {fmtSec(i.current?.p95)} over {fmtSec(i.threshold)} · {fmtN(i.affectedLoads)} loads affected</span>
              </button>
            ))}
            {alerts.map((a) => <p key={a._id} className="text-muted px-2">{fmtDT(a.createdAt)} · <ToneBadge pair={ALERT_TYPE[a.type]} /> {a.status === "sent" ? `sent to ${a.recipients.join(", ")}` : `${a.status}${a.reason ? ` — ${a.reason}` : ""}`}</p>)}
            {!incidents.length && !alerts.length && <p className="text-muted">No incidents or alerts for this page in this scope.</p>}
          </div>
        </Card>
      </div>
      <EditPageModal page={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setReloadKey((k) => k + 1); toast.success("Page updated successfully."); }} />
      <AiPromptModal prompt={prompt} />
      <LoadTimeHelpModal row={help ? { name: page.name, route: page.route, loads: now.loads, users: now.users, avg: now.avg, p50: now.p50, p95: now.p95, p99: now.p99 } : null} period={period} onClose={() => setHelp(false)} />
    </div>
  );
}

const CALLS = [{ value: "", label: "All calls" }, { value: "1", label: "Slow calls only" }];
const PAGE_SIZES = [5, 10, 25];
const bytes = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b || 0} B`);

/** Database / API work / network of one API call as a small stacked bar. */
function TimeStack({ a }) {
  if (a.avg == null || a.serverMs == null) return <span className="text-muted text-xs">—</span>;
  const db = Math.max(0, a.dbMs || 0), work = Math.max(0, (a.serverMs || 0) - db), net = Math.max(0, a.avg - (a.serverMs || 0)), total = Math.max(1, db + work + net);
  const w = (v) => `${Math.round((v / total) * 100)}%`;
  return (
    <span className="flex h-2 w-28 rounded-full overflow-hidden bg-surface2" title={`database ${fmtS(db)} · API work ${fmtS(work)} · network ${fmtS(net)}`}>
      <span className="h-full" style={{ width: w(db), background: "rgb(var(--c-danger))" }} /><span className="h-full" style={{ width: w(work), background: "rgb(var(--c-warn))" }} /><span className="h-full" style={{ width: w(net), background: "rgb(var(--c-muted))" }} />
    </span>
  );
}
const Method = ({ m }) => <span className={`inline-block text-[10px] font-extrabold tracking-wide px-1.5 rounded ${m === "GET" ? "bg-brand/15 text-brand" : "bg-ok/15 text-ok"} mr-1.5 align-middle`}>{m}</span>;

/** Every API request the page makes — GET /pages/apis, searched, sorted and paged on the server. */
function ApiCallsTable({ ctx, route }) {
  const { orgParam, period, live } = ctx;
  const [slow, setSlow] = useState("");
  const [counts, setCounts] = useState(null);
  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/pages/apis" + qs({ route, page, pageSize, sort: sort || "avg", dir: dir || "desc", q, period, organization: orgParam, slow }))
      .then((r) => { setCounts({ ...r.counts, thresholdApi: r.thresholds?.api?.warning }); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [route, period, orgParam, slow]);
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "path", header: "Endpoint", sortable: true, exportValue: (r) => `${r.method} ${r.path}`, render: (r) => <span className="min-w-0"><span className="block"><Method m={r.method} /><span className="font-mono text-xs text-ink break-all">{r.path}</span></span><span className="block text-[11px] text-muted mt-0.5">{fmtN(Math.round(r.dbOps || 0))} database command{Math.round(r.dbOps || 0) === 1 ? "" : "s"}</span></span> },
    { key: "perLoad", header: "Per load", headerTitle: "How many times the page calls this endpoint when it opens.", sortable: true, className: "text-right tabular-nums", render: (r) => r.perLoad },
    { key: "calls", header: "Calls", headerTitle: "Calls recorded in the period.", sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => fmtN(r.calls) },
    { key: "avg", header: "Avg", headerTitle: "Average time of one call, from the request to the last byte.", sortable: true, className: "text-right tabular-nums", render: (r) => <b className="text-ink">{fmtS(r.avg)}</b> },
    { key: "p95", header: "P95", headerTitle: METRIC_HELP.p95, sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.p95)}</span> },
    { key: "wait", header: "First byte", headerTitle: "Average wait until the first byte of the reply.", sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{fmtS(r.wait)}</span> },
    { key: "stack", header: "Where the time goes", headerTitle: "Database (red) · the API's own work (amber) · network (grey) — hover for the figures.", sortable: false, exportValue: (r) => `db ${fmtS(r.dbMs)} / api ${fmtS(r.serverMs)} / total ${fmtS(r.avg)}`, render: (r) => <TimeStack a={r} /> },
    { key: "serverMs", header: "API time", headerTitle: "The API's own time on the server (X-RG-Server-Ms), including its database commands.", sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className="text-dim">{fmtS(r.serverMs)}</span> },
    { key: "dbMs", header: "Database", headerTitle: "Time the API spent waiting for MongoDB (X-RG-DB-Ms).", sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.dbMs)}</span> },
    { key: "bytes", header: "Size", headerTitle: "Average size of the reply.", sortable: true, className: "text-right tabular-nums", hideable: true, exportValue: (r) => r.bytes, render: (r) => <span className="text-dim">{bytes(r.bytes)}</span> },
    { key: "errors", header: "Errors", headerTitle: "Calls that failed (status 0 or 4xx/5xx).", sortable: true, className: "text-right tabular-nums", render: (r) => <span className={r.errors > 0 ? "text-danger font-semibold" : "text-muted"}>{fmtN(r.errors)}</span> },
    { key: "status", header: "Status", headerTitle: "Against the API response and database query thresholds.", sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];
  const slowestOver = counts?.slowest && counts.thresholdApi != null && counts.slowest.avg >= counts.thresholdApi * 1000;
  const header = (
    <TableHeader icon="route" title="API calls on this page" sub="Every API request the page makes when it opens · averages over the period">
      {counts && <>
        <Stat value={fmtN(counts.all)} label={`endpoint${counts.all === 1 ? "" : "s"}`} />
        <Stat value={counts.callsPerLoad} label="calls per load" />
        <Stat value={counts.apiMsPerLoad != null ? fmtS(counts.apiMsPerLoad) : "—"} label="API time per load" />
        {counts.slowest && <Stat mono value={<><Method m={counts.slowest.method} />{counts.slowest.path} · {fmtS(counts.slowest.avg)}</>} label={slowestOver ? `slowest call · over ${fmtSec(counts.thresholdApi)}` : "slowest call"} tone={slowestOver ? "bad" : ""} />}
      </>}
    </TableHeader>
  );
  return (
    <DataTable header={header} columns={columns} fetcher={fetcher} filterDeps={[route, period, orgParam, slow]} refreshKey={live} exportName="page-performance-api-calls"
      searchPlaceholder="Search endpoint…" initialSort={{ key: "avg", dir: "desc" }} pageSize={5} pageSizes={PAGE_SIZES} getId={(r) => `${r.method} ${r.path}`}
      toolbar={<><FilterSelect value={slow} onChange={setSlow} options={CALLS} /><StackLegend /></>}
      emptyIcon="🔌" emptyTitle="No records found" emptyHint="No API calls were recorded for this page in the period." />
  );
}

/** The database commands behind the page — GET /pages/queries, searched, sorted and paged on the server. */
function DbCommandsTable({ ctx, route }) {
  const { orgParam, period, live } = ctx;
  const [slow, setSlow] = useState("");
  const [counts, setCounts] = useState(null);
  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/pages/queries" + qs({ route, page, pageSize, sort: sort || "avg", dir: dir || "desc", q, period, organization: orgParam, slow }))
      .then((r) => { setCounts(r.counts); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [route, period, orgParam, slow]);
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "query", header: "Command", headerTitle: "Collection and command only — never a query's values.", sortable: true, render: (r) => { const i = r.query.indexOf("."); return <span className="font-mono text-xs text-ink">{i > 0 ? <><b>{r.query.slice(0, i)}</b>{r.query.slice(i)}</> : r.query}</span>; } },
    { key: "api", header: "Behind", headerTitle: "The API call that ran it.", sortable: true, render: (r) => <span className="font-mono text-[11px] text-muted break-all">{r.api}</span> },
    { key: "avg", header: "Avg", headerTitle: "Average time of one run.", sortable: true, className: "text-right tabular-nums", render: (r) => <b className={r.status === "healthy" ? "text-ink" : "text-danger"}>{fmtS(r.avg)}</b> },
    { key: "max", header: "Max", headerTitle: "The slowest run in the period.", sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.max)}</span> },
    { key: "count", header: "Seen", headerTitle: "How many times it ran in the period.", sortable: true, className: "text-right tabular-nums", render: (r) => fmtN(r.count) },
    { key: "share", header: "Share of database time", headerTitle: "This command's share of all the database time behind the page.", sortable: true, exportValue: (r) => `${r.share} %`, render: (r) => <span className="block"><span className="tabular-nums text-dim">{r.share} %</span><span className="block h-1.5 w-24 rounded-full bg-surface2 mt-1 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${r.share}%`, background: "rgb(var(--c-danger))" }} /></span></span> },
    { key: "status", header: "Status", headerTitle: "Against the database query thresholds.", sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];
  const header = (
    <TableHeader icon="braces" title="Slow database commands" sub="Collection and command only — never a query's values · Seen = runs in the period">
      {counts && <>
        <Stat value={fmtN(counts.all)} label={`command${counts.all === 1 ? "" : "s"}`} />
        <Stat value={fmtN(counts.runs)} label={`run${counts.runs === 1 ? "" : "s"}`} />
        <Stat value={fmtN(counts.slow)} label="over the threshold" tone={counts.slow ? "bad" : "good"} />
      </>}
    </TableHeader>
  );
  return (
    <DataTable header={header} columns={columns} fetcher={fetcher} filterDeps={[route, period, orgParam, slow]} refreshKey={live} exportName="page-performance-database-commands"
      searchPlaceholder="Search command or API…" initialSort={{ key: "avg", dir: "desc" }} pageSize={5} pageSizes={PAGE_SIZES} getId={(r) => `${r.query} ${r.api}`}
      toolbar={<FilterSelect value={slow} onChange={setSlow} options={[{ value: "", label: "All commands" }, { value: "1", label: "Slow commands only" }]} />}
      emptyIcon="🗄️" emptyTitle="No records found" emptyHint="No database commands were recorded for this page in the period." />
  );
}

/** The table card's header: an icon, the title, one line, and the figures as a stat strip. */
function TableHeader({ icon, title, sub, children }) {
  return (
    <div className="flex flex-wrap items-center gap-4 px-4 py-3.5 border-b border-line">
      <div className="flex items-center gap-2.5 min-w-[260px] flex-1">
        <span className="w-[34px] h-[34px] rounded-[10px] grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name={icon} className="w-4 h-4" /></span>
        <div className="min-w-0"><h3 className="font-semibold text-ink text-sm">{title}</h3><p className="text-[11.5px] text-muted mt-0.5">{sub}</p></div>
      </div>
      {children && <div className="flex items-stretch rounded-[10px] border border-line bg-surface2 overflow-x-auto">{children}</div>}
    </div>
  );
}
function Stat({ value, label, tone, mono }) {
  const colour = tone === "bad" ? "text-danger" : tone === "good" ? "text-ok" : "text-ink";
  return (
    <div className="px-3.5 py-2 border-l border-line first:border-l-0 min-w-[100px]">
      <p className={`${mono ? "font-mono text-[12.5px] font-semibold pt-0.5" : "font-display text-base font-bold tracking-tight"} leading-tight whitespace-nowrap tabular-nums ${colour}`}>{value}</p>
      <p className="text-[10.5px] uppercase tracking-wider text-muted mt-0.5 whitespace-nowrap">{label}</p>
    </div>
  );
}
/** The stacked bar's colours, in the toolbar. */
const StackLegend = () => (
  <span className="hidden md:inline-flex items-center gap-2.5 text-[11px] text-muted ml-1">Where the time goes:
    {[["rgb(var(--c-danger))", "database"], ["rgb(var(--c-warn))", "API work"], ["rgb(var(--c-muted))", "network"]].map(([c, l]) => <span key={l} className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: c }} />{l}</span>)}
  </span>
);
