import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Card, Spinner } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import { useAuth } from "../../auth.jsx";
import DataTable from "../../components/DataTable.jsx";
import FilterSelect from "../../components/FilterSelect.jsx";
import { Tile, Delta, LineChart, Legend, SectionTitle, StatusBadge, ToneBadge, METRIC_HELP, ALERT_TYPE, Spark, Meter, OrgAvatar, ago, fmtS, fmtN, fmtDT, fmtPct, incNo, thresholdLines, STATUS } from "./shared.jsx";

const STATUSES = [{ value: "", label: "All statuses" }, { value: "healthy", label: "Healthy" }, { value: "warning", label: "Warning" }, { value: "slow", label: "Slow" }, { value: "critical", label: "Critical" }];
const TONE_COLOUR = { red: "rgb(var(--c-danger))", orange: "#ea580c", yellow: "rgb(var(--c-warn))", green: "rgb(var(--c-ok))", slate: "rgb(var(--c-muted))" };
const LIST_SIZE = 5;

// The Overview: a health strip (pages measured, the status share, the counts),
// the four figures with their change, the chart, and three lists — recent
// alerts, the slowest pages and the organizations — each paged on the server
// through the same endpoints the Alerts, Pages and Organizations tabs use.
export default function OverviewTab({ ctx }) {
  const { orgParam, period, compare, goTab, openPages, setCounts, isAll, live } = ctx;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  // A filter change reloads with the spinner; the live tick reloads quietly
  // (the figures on screen stay until the new ones arrive).
  useEffect(() => {
    let alive = true;
    const first = !data || data.period.key !== period || data.scope.organization !== (orgParam === "all" ? null : orgParam);
    if (first) { setData(null); setError(""); }
    api.get("/page-performance/overview" + qs({ period, compare, organization: orgParam }))
      .then((d) => { if (alive) { setData(d); setCounts({ openIncidents: d.tiles.openIncidents }); } })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [orgParam, period, compare, live]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <div className="py-16 grid place-items-center"><Spinner className="w-6 h-6" /></div>;
  const t = data.tiles, th = data.thresholds.pageLoad;
  const series = [
    { key: "p95", label: "P95 load time", color: "rgb(var(--c-accent))", values: data.trend.map((b) => ({ at: b.at, v: b.p95 })) },
    { key: "avg", label: "Average load time", color: "rgb(var(--c-ok))", values: data.trend.map((b) => ({ at: b.at, v: b.avg })) },
  ];
  const p95s = t.p95 == null ? null : t.p95 / 1000;
  const p95Tone = p95s == null ? undefined : p95s > th.critical ? "critical" : p95s > th.slow ? "slow" : p95s > th.warning ? "warning" : "healthy";

  return (
    <div className="space-y-5">
      <HealthStrip t={t} th={th} isAll={isAll} goTab={goTab} openPages={openPages} />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <Tile icon="activity" label="Page loads" title={METRIC_HELP.loads} value={fmtN(t.loads)}
          sub={<span className="flex items-end justify-between gap-2"><span>{t.loadsDelta != null ? <span className={`font-semibold ${t.loadsDelta >= 0 ? "text-ok" : "text-dim"}`}>{t.loadsDelta >= 0 ? "▲" : "▼"} {Math.abs(t.loadsDelta)} %</span> : "—"} vs the previous period · {fmtN(t.users)} user{t.users === 1 ? "" : "s"}</span><Spark points={data.trend.map((b) => ({ p95: b.loads }))} color="rgb(var(--c-accent))" /></span>} />
        <Tile icon="activity" label="Average page load" title={METRIC_HELP.avg} value={fmtS(t.avg)} sub={<Delta now={t.avg} before={t.avgPrev} />} />
        <Tile icon="reports" label="P95 page load" title={METRIC_HELP.p95} value={fmtS(t.p95)} tone={p95Tone}
          sub={<><Delta now={t.p95} before={t.p95Prev} />{p95Tone && p95Tone !== "healthy" && <span className="block mt-0.5">{STATUS[p95Tone].label.toLowerCase()} — over {th[p95Tone].toFixed(1)} s</span>}</>} />
        <Tile icon="reports" label="P99 page load" title={METRIC_HELP.p99} value={fmtS(t.p99)} sub={<Delta now={t.p99} before={t.p99Prev} />} />
      </div>

      <div className="grid lg:grid-cols-3 gap-3 sm:gap-4">
        <Card className="lg:col-span-2">
          <SectionTitle title={isAll ? "Page load across all organizations" : "Page load"} sub={`P95 and average per ${data.period.bucket} · page loads as bars · ${data.period.timezone}`} />
          <LineChart series={series} bars={data.trend.map((b) => ({ at: b.at, v: b.loads }))} lines={thresholdLines(data.thresholds)} markers={data.deployments.map((d) => ({ at: d.at, label: "Backend restart" }))} bucket={data.period.bucket} timezone={data.period.timezone} />
          <Legend items={[{ label: "P95 load time", color: "rgb(var(--c-accent))" }, { label: "Average load time", color: "rgb(var(--c-ok))" }, { label: "Page loads", color: "rgb(var(--c-accent))", opacity: .3, bar: true }, { label: "Backend restart", color: "rgb(var(--c-muted))" }]} />
        </Card>
        <RecentAlerts ctx={ctx} />
      </div>

      <div className="grid lg:grid-cols-3 gap-3 sm:gap-4 items-start">
        <div className="lg:col-span-2">
          <SectionTitle title="Slowest pages" sub="By P95 loading time in this period · click a row to open the page" right={<button className="btn-subtle text-xs" onClick={() => openPages("")}>All pages →</button>} />
          <SlowestPages ctx={ctx} thresholds={data.thresholds} />
        </div>
        {isAll ? <OrganizationsPanel ctx={ctx} /> : <AtAGlance ctx={ctx} t={t} th={data.thresholds} />}
      </div>

      {/* what is recorded — moved here from Settings & Recipients (22/09/2026); the retention figure comes from this tab's own response */}
      <Card>
        <div className="flex items-start gap-3 mb-4">
          <span className="w-8 h-8 rounded-lg grid place-items-center bg-ok/15 text-ok shrink-0"><Icon name="shield" className="w-4 h-4" /></span>
          <div><h3 className="font-semibold text-ink text-sm">What is recorded</h3><p className="text-[11.5px] text-muted mt-0.5">And what never is — for every page open, for every user, in every organization</p></div>
          <button type="button" onClick={() => goTab("settings")} className="ml-auto text-[11.5px] font-semibold text-brand hover:underline whitespace-nowrap">Retention &amp; recipients in Settings →</button>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Recorded per page load</p>
            <ul className="space-y-1.5">
              {["Organization, page and the selected project scope", "Timings — load, TTFB, FCP, LCP, CLS, INP", "The page's API calls: duration, the API's own time and database time, HTTP status", "Browser and device type", "The user — hashed per day, never identified"].map((x) => (
                <li key={x} className="flex gap-2 text-[12.5px] text-dim leading-snug"><Icon name="check" className="w-3.5 h-3.5 text-ok shrink-0 mt-0.5" />{x}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Never recorded</p>
            <ul className="space-y-1.5">
              {["Passwords and tokens", "Query strings and form values", "File contents and findings", "The email address of a visitor"].map((x) => (
                <li key={x} className="flex gap-2 text-[12.5px] text-dim leading-snug"><Icon name="x" className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />{x}</li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-line">
          {[`Raw loads · ${data.period.retentionDays || 30} days`, "Daily history · 13 months", "Sent after the page renders · batched · never blocks a page", "Every row carries its organization · reads scoped by the tenant plugin"].map((x) => (
            <span key={x} className="inline-flex items-center rounded-full border border-line bg-surface2 px-2.5 py-0.5 text-[11px] font-medium text-dim">{x}</span>
          ))}
        </div>
      </Card>
    </div>
  );
}

/** Pages measured, the status share as a bar with clickable counts, and the headline counts. */
const PERIOD_LABEL = { today: "Today", "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", custom: "Custom range" };

/**
 * "At a glance" — the single-organization card (the all-organizations view
 * has the Organizations panel in this spot): four quick counts for the
 * period, each with its plain meaning, the limit or total it is measured
 * against, a colour chip and a link to the detail. The four figures come
 * from the Overview response; when incidents are open, the newest one is
 * read from GET /incidents?open=1 (one row) so the line can name it.
 */
function AtAGlance({ ctx, t, th }) {
  const { org, orgParam, period, goTab, openPages, openIncident, live } = ctx;
  const { organizations } = useAuth();
  const orgName = (organizations || []).find((o) => String(o._id) === String(org))?.name || "";
  const [newest, setNewest] = useState(null); // the newest open incident, when there is one
  useEffect(() => {
    if (!t.openIncidents) { setNewest(null); return; }
    let alive = true;
    api.get("/page-performance/incidents" + qs({ page: 1, pageSize: 1, open: "1", sort: "startedAt", dir: "desc", organization: orgParam })).then((r) => alive && setNewest(r.rows?.[0] || null)).catch(() => {});
    return () => { alive = false; };
  }, [t.openIncidents, orgParam, live]);
  const errLimit = th?.errorRate?.warning ?? 2, errOver = (t.errorRate || 0) > errLimit;
  const per100 = t.errorRate ? Math.round(t.errorRate) : 0;
  const sev = { warning: "Warning", slow: "Slow", critical: "Critical" };
  const rows = [
    { icon: errOver ? "x" : "check", tone: errOver ? "warn" : "ok", label: "Opens with a failed request", value: fmtPct(t.errorRate), chip: errOver ? ["over the limit", "warn"] : ["fine", "ok"],
      meaning: t.errorRate ? <>Page opens where at least one request to the server failed (error 500, no reply…). <b className="text-dim font-semibold">About {per100 || "fewer than 1"} of every 100 opens</b> · limit {errLimit} of 100.</> : <>No open had a failed request in this period · limit {errLimit} of 100.</>,
      link: errOver ? ["See which pages →", () => openPages("")] : null },
    { icon: "users", tone: "brand", label: "People who opened pages", value: fmtN(t.users), meaning: "Different users in the period — counted, never identified." },
    { icon: "columns", tone: "slate", label: "Pages opened", value: <>{fmtN(t.pages)} <span className="text-[12px] text-muted font-semibold">/ {fmtN(t.pagesTotal)}</span></>,
      meaning: <>Pages with at least one open in the period, out of the <b className="text-dim font-semibold">{fmtN(t.pagesTotal)}</b> pages RepoGuard has. The others were not visited.</>, link: ["All pages →", () => openPages("")] },
    { icon: t.openIncidents ? "alert" : "check", tone: t.openIncidents ? "danger" : "ok", label: "Open incidents", value: fmtN(t.openIncidents), chip: t.openIncidents ? ["act now", "danger"] : ["all clear", "ok"],
      meaning: t.openIncidents
        ? <>Slow-page incidents still open right now — the alert recipients have been emailed.{newest ? <> <b className="text-dim font-semibold">{fmtN(t.openIncidents)} open: {newest.pageName || newest.route} · {sev[newest.severity] || newest.severity} since {fmtDT(newest.startedAt)}.</b></> : null}</>
        : <>Slow-page incidents still open right now — the ones that send emails. <b className="text-dim font-semibold">0 = nothing is being alerted on.</b></>,
      link: t.openIncidents ? [newest ? "Open the incident →" : "Incidents →", () => (newest ? openIncident(newest._id) : goTab("incidents"))] : ["Incidents →", () => goTab("incidents")] },
  ];
  const ICON_BG = { warn: "bg-warn/15 text-warn", ok: "bg-ok/15 text-ok", brand: "bg-brand/15 text-brand", slate: "bg-surface2 text-dim", danger: "bg-danger/15 text-danger" };
  const CHIP = { warn: "bg-warn/15 text-warn", ok: "bg-ok/15 text-ok", danger: "bg-danger/15 text-danger" };
  return (
    <Card>
      <SectionTitle title={`At a glance · ${PERIOD_LABEL[period] || period}${orgName ? ` · ${orgName}` : ""}`} sub="Four quick counts for the period — the details are one click away" />
      <div>
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[34px_1fr_auto] gap-2.5 items-center py-2.5 border-t border-line first:border-t-0">
            <span className={`w-[34px] h-[34px] rounded-lg grid place-items-center ${ICON_BG[r.tone]}`}><Icon name={r.icon} className="w-4 h-4" /></span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-ink">{r.label}</p>
              <p className="text-[11.5px] text-muted leading-snug mt-px">{r.meaning}</p>
              {r.link && <button type="button" onClick={r.link[1]} className="text-[11px] font-semibold text-brand hover:underline mt-0.5">{r.link[0]}</button>}
            </div>
            <div className="text-right">
              <p className="text-[20px] font-extrabold leading-tight text-ink tabular-nums">{r.value}</p>
              {r.chip && <span className={`inline-flex items-center text-[10.5px] font-bold px-1.5 py-px rounded mt-1 ${CHIP[r.chip[1]]}`}>{r.chip[0]}</span>}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted mt-2 pt-2 border-t border-line">Counts follow the period and organization filters above · updates live</p>
    </Card>
  );
}

function HealthStrip({ t, th, isAll, goTab, openPages }) {
  const measured = t.pages || 0;
  const segs = [["healthy", t.healthy], ["warning", t.warning], ["slow", t.slow], ["critical", t.critical]];
  const share = (n) => (measured ? Math.round((n / measured) * 100) : 0);
  return (
    <Card>
      <div className="grid gap-4 xl:grid-cols-[auto_1fr_auto] items-center">
        <button type="button" onClick={() => openPages("")} className="flex items-center gap-3 text-left" title="Open the Pages tab">
          <span className="w-10 h-10 rounded-xl grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="columns" className="w-5 h-5" /></span>
          <span><span className="block text-[26px] font-bold font-display leading-none tabular-nums tracking-tight">{fmtN(t.pages)} <span className="text-[15px] text-muted font-semibold">/ {fmtN(t.pagesTotal)}</span></span><span className="block text-[11.5px] text-dim mt-1">pages measured in this period · click a status to filter the Pages tab</span></span>
        </button>
        <div className="min-w-0">
          <div className="flex h-3 rounded-full overflow-hidden bg-surface2 border border-line" title={segs.map(([k, n]) => `${STATUS[k].label} ${n}`).join(" · ")}>
            {segs.map(([k, n]) => <span key={k} className="h-full" style={{ width: `${share(n)}%`, background: STATUS[k].color }} />)}
          </div>
          <div className="flex flex-wrap gap-2 mt-2.5">
            {segs.map(([k, n]) => (
              <button key={k} type="button" onClick={() => openPages(k)} title={`Pages tab, ${STATUS[k].label} only`}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-dim hover:text-ink hover:border-line2 transition">
                <i className="w-2 h-2 rounded-full" style={{ background: STATUS[k].color }} />{STATUS[k].label} <b className="text-ink tabular-nums">{fmtN(n)}</b>
                {k !== "healthy" && <span className="font-medium text-muted">P95 over {th[k].toFixed(1)} s</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-6 xl:justify-end">
          {isAll && <MiniStat value={t.organizations} label={`organization${t.organizations === 1 ? "" : "s"}`} onClick={() => goTab("organizations")} title="Open the Organizations tab" />}
          <MiniStat value={t.users} label="users in this period" title={METRIC_HELP.users} />
          <MiniStat value={t.openIncidents} label={`open incident${t.openIncidents === 1 ? "" : "s"}`} danger={t.openIncidents > 0} onClick={() => goTab("incidents")} title="Open the Incidents tab" />
        </div>
      </div>
    </Card>
  );
}

function MiniStat({ value, label, danger, onClick, title }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} title={title} className={`text-right ${onClick ? "hover:opacity-80" : ""}`}>
      <span className={`block text-[20px] font-bold font-display leading-none tabular-nums ${danger ? "text-danger" : "text-ink"}`}>{fmtN(value)}</span>
      <span className="block text-[11px] text-muted mt-1 whitespace-nowrap">{label}</span>
    </Tag>
  );
}

/** ‹ 1 2 3 › for the two small lists. */
function MiniPager({ page, pageSize, total, onPage, label }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0, to = Math.min(page * pageSize, total || 0);
  const start = Math.max(1, Math.min(page - 2, pages - 4)), nums = [];
  for (let n = start; n <= Math.min(pages, start + 4); n++) nums.push(n);
  const btn = (n, content, disabled, on) => <button key={String(n) + content} type="button" disabled={disabled} onClick={() => onPage(n)} className={`w-[26px] h-[26px] rounded-md border text-xs ${on ? "border-brand bg-brand text-white font-semibold" : "border-line bg-surface text-dim hover:text-ink"} disabled:opacity-40`}>{content}</button>;
  return (
    <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted pt-3 mt-3 border-t border-line">
      <span className="tabular-nums">{fmtN(from)}–{fmtN(to)} of {fmtN(total || 0)} {label}</span>
      <div className="flex gap-1">{btn(page - 1, "‹", page <= 1)}{nums.map((n) => btn(n, String(n), false, n === page))}{btn(page + 1, "›", page >= pages)}</div>
    </div>
  );
}

/** The latest alert decisions, five a page, from GET /alerts. */
function RecentAlerts({ ctx }) {
  const { orgParam, openPage, openIncident, goTab, live } = ctx;
  const [page, setPage] = useState(1);
  const [res, setRes] = useState(null);
  useEffect(() => { setPage(1); }, [orgParam]);
  useEffect(() => {
    let alive = true;
    api.get("/page-performance/alerts" + qs({ page, pageSize: LIST_SIZE, sort: "createdAt", dir: "desc", organization: orgParam }))
      .then((r) => alive && setRes(r)).catch(() => alive && setRes({ rows: [], filtered: 0 }));
    return () => { alive = false; };
  }, [page, orgParam, live]);
  return (
    <Card>
      <SectionTitle title="Recent alerts" sub="Emails sent to the alert recipients · newest first" right={<button className="btn-subtle text-xs" onClick={() => goTab("alerts")}>View all →</button>} />
      {!res ? <div className="py-8 grid place-items-center"><Spinner className="w-5 h-5" /></div> : res.rows.length ? (
        <>
          <div>
            {res.rows.map((a) => {
              const pair = ALERT_TYPE[a.type] || [a.type, "slate"];
              return (
                <div key={a._id} className="flex gap-2.5 py-2.5 border-t border-line first:border-t-0 first:pt-0">
                  <i className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: TONE_COLOUR[pair[1]] || TONE_COLOUR.slate }} />
                  <div className="min-w-0 text-[12.5px] leading-snug">
                    <div className="flex items-center gap-2 flex-wrap"><ToneBadge pair={pair} /><button type="button" className="text-ink hover:text-brand font-medium" onClick={() => openPage(a.route)}>{a.pageName || a.route}</button>{a.incidentNumber ? <button type="button" className="text-brand font-mono text-xs" onClick={() => openIncident(a.incident)}>{incNo(a.incidentNumber)}</button> : null}</div>
                    <p className="text-[11px] text-muted mt-0.5 truncate">{a.organization?.name || "Platform"} · {a.status === "sent" ? `sent to ${(a.recipients || []).join(", ")}` : a.reason || a.status} · {fmtDT(a.createdAt)}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <MiniPager page={page} pageSize={LIST_SIZE} total={res.filtered} onPage={setPage} label="alerts" />
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-line bg-surface2/60 px-4 py-6 text-center">
          <span className="inline-grid place-items-center w-9 h-9 rounded-full bg-ok/15 text-ok mb-2"><Icon name="check" className="w-4 h-4" /></span>
          <p className="text-sm text-ink font-medium">All quiet</p>
          <p className="text-xs text-muted mt-0.5">No page has crossed a threshold for this scope.</p>
        </div>
      )}
    </Card>
  );
}

/** The pages with loads, slowest first — the Pages tab's endpoint, five a page. */
function SlowestPages({ ctx, thresholds }) {
  const { orgParam, period, openPage, live } = ctx;
  const [status, setStatus] = useState("");
  const [bucket, setBucket] = useState(""); // one slot of the trend line ("hour" | "day"), from the response
  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/pages" + qs({ page, pageSize, sort: sort || "p95", dir: dir || "desc", q, period, organization: orgParam, status, measured: "1" }))
      .then((r) => { setBucket(r.period?.bucket || ""); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [period, orgParam, status]);
  const critical = (r) => r.thresholds?.pageLoad?.critical ?? thresholds?.pageLoad?.critical ?? 4;
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "name", header: "Page", sortable: true, render: (r) => <span className="min-w-0"><span className="block text-ink font-medium truncate">{r.name}</span><span className="block text-[11px] font-mono text-muted truncate">{r.route}</span></span> },
    { key: "spark", header: "Trend", headerSub: bucket ? `P95 per ${bucket}` : "", sortable: false, exportValue: (r) => (r.spark || []).map((p) => p.p95).join(" "), render: (r) => <Spark points={r.spark} color={STATUS[r.status]?.color || "rgb(var(--c-accent))"} bucket={bucket} /> },
    { key: "loads", header: "Page loads", headerTitle: METRIC_HELP.loads, sortable: true, className: "text-right tabular-nums", render: (r) => fmtN(r.loads) },
    { key: "avg", header: "Average open", exportHeader: "Average open (Avg load)", headerSub: "Avg load", headerTitle: METRIC_HELP.avg, sortable: true, className: "text-right tabular-nums", render: (r) => <span className="text-dim">{fmtS(r.avg)}</span> },
    { key: "p95", header: "Slowest 5 of 100", exportHeader: "Slowest 5 of 100 (P95)", headerSub: "P95 · alerts use this", headerTitle: METRIC_HELP.p95, sortable: true, className: "text-right tabular-nums", render: (r) => <Meter value={r.p95} critical={critical(r)} status={r.status} /> },
    { key: "errorRate", header: "Errors", headerTitle: METRIC_HELP.errorRate, sortable: true, className: "text-right tabular-nums", hideable: true, render: (r) => <span className={r.errorRate > 0 ? "text-danger font-semibold" : "text-muted"}>{fmtPct(r.errorRate)}</span> },
    { key: "lastAt", header: "Last accessed", headerTitle: "When this page was last opened in the period.", sortable: true, hideable: true, exportValue: (r) => (r.lastAt ? fmtDT(r.lastAt) : ""), render: (r) => <span className="text-muted text-xs whitespace-nowrap" title={r.lastAt ? fmtDT(r.lastAt) : ""}>{ago(r.lastAt)}</span> },
    { key: "status", header: "Status", sortable: true, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <DataTable columns={columns} fetcher={fetcher} filterDeps={[period, orgParam, status]} refreshKey={live} exportName="page-performance-slowest-pages"
      searchPlaceholder="Search page…" initialSort={{ key: "p95", dir: "desc" }} pageSize={LIST_SIZE} pageSizes={[5, 10, 25]} getId={(r) => r.route}
      toolbar={<FilterSelect value={status} onChange={setStatus} options={STATUSES} />}
      onRowClick={(r) => openPage(r.route)}
      emptyIcon="📄" emptyTitle="No records found" emptyHint="No page has loads in this period." />
  );
}

/** Every organization with its loads and speed, five a page, from GET /organizations. */
function OrganizationsPanel({ ctx }) {
  const { period, goTab, selectOrg, live } = ctx;
  const [page, setPage] = useState(1);
  const [res, setRes] = useState(null);
  useEffect(() => { setPage(1); }, [period]);
  useEffect(() => {
    let alive = true;
    api.get("/page-performance/organizations" + qs({ page, pageSize: LIST_SIZE, sort: "loads", dir: "desc", period, organization: "all" }))
      .then((r) => alive && setRes(r)).catch(() => alive && setRes({ rows: [], filtered: 0, counts: {} }));
    return () => { alive = false; };
  }, [page, period, live]);
  const max = res ? Math.max(1, ...res.rows.map((r) => r.loads || 0)) : 1;
  return (
    <Card>
      <SectionTitle title="Organizations — traffic and speed" sub="Bar: page loads · right: average and P95 · colour: the worst page status" right={<button className="btn-subtle text-xs" onClick={() => goTab("organizations")}>Details →</button>} />
      {!res ? <div className="py-8 grid place-items-center"><Spinner className="w-5 h-5" /></div> : res.rows.length ? (
        <>
          <div>
            {res.rows.map((o) => (
              <button key={o.organization || "platform"} type="button" onClick={() => selectOrg(o.organization)} title="Narrow every tab to this organization"
                className="flex items-center gap-2.5 w-full text-left py-2.5 border-t border-line first:border-t-0 first:pt-0 group">
                <OrgAvatar name={o.name} />
                <span className="flex-1 min-w-0">
                  <span className="flex justify-between gap-2 text-[12.5px]"><span className="font-semibold text-ink truncate group-hover:text-brand">{o.name}</span><span className="text-[11px] text-muted tabular-nums whitespace-nowrap">{fmtN(o.loads)} loads · avg {fmtS(o.avg)} · P95 {fmtS(o.p95)}</span></span>
                  <span className="block h-1.5 rounded-full bg-surface2 mt-1.5 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.round(((o.loads || 0) / max) * 100)}%`, background: STATUS[o.status]?.color || "rgb(var(--c-ok))" }} /></span>
                </span>
                <StatusBadge status={o.status} />
              </button>
            ))}
          </div>
          <MiniPager page={page} pageSize={LIST_SIZE} total={res.filtered} onPage={setPage} label="organizations" />
        </>
      ) : <p className="text-sm text-muted text-center py-6">No records found.</p>}
    </Card>
  );
}
