import { useEffect, useMemo, useRef, useState } from "react";
import { api, qs, downloadFile } from "../api.js";
import { PageHeader, Skeleton, Menu, MenuItem, MenuLabel, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

/* ---------------------------------------------------------------------------
 * AI Cost & Usage — read-only dashboard tracking AI spend, token consumption
 * and model performance across providers, per user and per project. Every
 * request carries the active-org header + orgParam, so each organisation sees
 * only its own usage (super admins can pick an org, or view the platform total).
 * ------------------------------------------------------------------------- */

const RANGES = [["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];
const BREAKDOWNS = [["project", "By project"], ["user", "By user"], ["model", "By model"]];

// Categorical colours per provider — fixed so they read the same in both themes.
const PROVIDER = {
  anthropic: { label: "Anthropic", color: "#a78bfa" },
  openai: { label: "OpenAI", color: "#3ecf8e" },
  google: { label: "Google", color: "#60a5fa" },
  azure: { label: "Azure", color: "#f5b042" },
};
const provColor = (p) => PROVIDER[p]?.color || "#94a3b8";
const provLabel = (p) => PROVIDER[p]?.label || (p ? p[0].toUpperCase() + p.slice(1) : "Unknown");
// Avatar tints for user / project rows.
const AVATAR = ["#6366f1", "#0d9488", "#d97706", "#7c3aed", "#e11d48", "#16a34a", "#0891b2"];

const money = (n) => "$" + Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const avgMoney = (n) => { const v = Number(n || 0); return v >= 1 ? money(v) : "$" + v.toFixed(4); };
const num = (n) => Number(n || 0).toLocaleString("en-GB");
const fmtTok = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(n);
};
const fmtDay = (iso) => {
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
};

/* Delta chip — for cost / avg, an increase is worse (red), a decrease better (green). */
function Delta({ value }) {
  if (value == null) return <span className="text-muted">no prior data</span>;
  const cls = value > 0 ? "text-danger" : value < 0 ? "text-ok" : "text-muted";
  const arrow = value > 0 ? "▲" : value < 0 ? "▼" : "•";
  return <span className={`font-bold ${cls}`}>{arrow} {Math.abs(value)}%</span>;
}

/* KPI tile. */
function Kpi({ svg, label, value, sub }) {
  return (
    <div className="card card-pad">
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted">
        <span className="text-brand">{svg}</span>{label}
      </div>
      <p className="text-[25px] font-bold text-ink mt-2 leading-none">{value}</p>
      <p className="text-[11.5px] text-muted mt-1.5 truncate">{sub}</p>
    </div>
  );
}
const ki = (path) => <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{path}</svg>;
const IC = {
  spend: ki(<><path d="M12 1v22" /><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" /></>),
  tokens: ki(<><path d="M4 7h16M4 12h16M4 17h10" /></>),
  req: ki(<><path d="M4 4h16v6H4zM4 14h16v6H4z" /></>),
  avg: ki(<><path d="M3 3v18h18" /><path d="M7 14l3-3 3 3 5-6" /></>),
  ok: ki(<><path d="M20 6L9 17l-5-5" /></>),
  proj: ki(<><path d="M3 17l6-6 4 4 8-8" /><path d="M21 7v6h-6" /></>),
  org: ki(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
};

/* Spend-over-time area chart (SVG). */
function SpendArea({ series, total }) {
  const W = 720, H = 190, top = 12, bottom = 26, padL = 6, padR = 6;
  const pts = series || [];
  const n = pts.length;
  const max = Math.max(1, ...pts.map((p) => p.cost));
  const x = (i) => padL + (n <= 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (n - 1));
  const y = (v) => top + (1 - v / max) * (H - top - bottom);
  const coords = pts.map((p, i) => [x(i), y(p.cost)]);
  const poly = coords.map((c) => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
  const area = coords.length
    ? `M ${x(0).toFixed(1)} ${(H - bottom).toFixed(1)} ` + coords.map((c) => `L ${c[0].toFixed(1)} ${c[1].toFixed(1)}`).join(" ") + ` L ${x(n - 1).toFixed(1)} ${(H - bottom).toFixed(1)} Z`
    : "";
  const peak = pts.reduce((a, p) => (p.cost > a.cost ? p : a), { cost: 0, date: "" });
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="190" preserveAspectRatio="none" role="img" aria-label="Daily spend">
        <defs>
          <linearGradient id="ausp" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="rgb(var(--c-accent))" stopOpacity="0.32" />
            <stop offset="1" stopColor="rgb(var(--c-accent))" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f, i) => {
          const yy = top + f * (H - top - bottom);
          return <line key={i} x1={padL} y1={yy} x2={W - padR} y2={yy} stroke="rgb(var(--c-line) / 0.7)" strokeWidth="1" />;
        })}
        {area && <path d={area} fill="url(#ausp)" />}
        {poly && <polyline points={poly} fill="none" stroke="rgb(var(--c-accent))" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />}
        {coords.length > 0 && <circle cx={coords[n - 1][0]} cy={coords[n - 1][1]} r="3.4" fill="rgb(var(--c-accent))" />}
      </svg>
      <div className="flex items-center justify-between text-[11px] text-muted mt-1 px-1">
        <span>{pts[0] ? fmtDay(pts[0].date) : ""}</span>
        <span>{total > 0 && peak.date ? `Peak ${money(peak.cost)} · ${fmtDay(peak.date)}` : "No spend recorded in this period"}</span>
        <span>{pts[n - 1] ? fmtDay(pts[n - 1].date) : ""}</span>
      </div>
    </div>
  );
}

/* Cost-by-provider donut (SVG). */
function Donut({ data, total }) {
  const R = 54, C = 2 * Math.PI * R;
  const segs = (data || []).filter((d) => d.cost > 0);
  let offset = 0;
  return (
    <div className="flex items-center gap-4 flex-wrap">
      <svg viewBox="0 0 130 130" width="130" height="130" className="shrink-0">
        <circle cx="65" cy="65" r={R} fill="none" stroke="rgb(var(--c-surface2))" strokeWidth="16" />
        {segs.map((d) => {
          const len = (d.cost / (total || 1)) * C;
          const el = (
            <circle key={d.provider} cx="65" cy="65" r={R} fill="none" stroke={provColor(d.provider)} strokeWidth="16"
              strokeDasharray={`${len.toFixed(2)} ${(C - len).toFixed(2)}`} strokeDashoffset={(-offset).toFixed(2)}
              transform="rotate(-90 65 65)" />
          );
          offset += len;
          return el;
        })}
        <text x="65" y="61" textAnchor="middle" fill="rgb(var(--c-ink))" fontSize="17" fontWeight="800">{total >= 1000 ? "$" + (total / 1000).toFixed(1) + "k" : money(total)}</text>
        <text x="65" y="78" textAnchor="middle" fill="rgb(var(--c-muted))" fontSize="9">total</text>
      </svg>
      <div className="flex flex-col gap-2 min-w-[150px] flex-1">
        {segs.length === 0 && <span className="text-[12px] text-muted">No spend recorded.</span>}
        {segs.map((d) => (
          <span key={d.provider} className="inline-flex items-center gap-2 text-[12px] text-dim">
            <i className="w-2.5 h-2.5 rounded" style={{ background: provColor(d.provider) }} />
            {provLabel(d.provider)}
            <b className="ml-auto text-ink">{money(d.cost)}</b>
            <span className="text-muted w-9 text-right">{total ? Math.round((d.cost / total) * 100) : 0}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* Cost-by-model horizontal bars. */
function ModelBars({ models }) {
  const list = (models || []).slice(0, 6);
  const max = Math.max(1, ...list.map((m) => m.cost));
  if (!list.length) return <p className="text-[12.5px] text-muted">No model usage recorded in this period.</p>;
  return (
    <div className="flex flex-col gap-3">
      {list.map((m) => (
        <div key={m.model}>
          <div className="flex items-center justify-between text-[12.5px] mb-1">
            <span className="inline-flex items-center gap-2 font-semibold min-w-0">
              <i className="w-2.5 h-2.5 rounded shrink-0" style={{ background: provColor(m.provider) }} />
              <span className="font-mono text-[11.5px] truncate">{m.model}</span>
            </span>
            <span className="font-bold text-ink shrink-0">{money(m.cost)}</span>
          </div>
          <div className="h-2 rounded bg-surface2 overflow-hidden">
            <div className="h-full rounded" style={{ width: `${(m.cost / max) * 100}%`, background: provColor(m.provider) }} />
          </div>
          <div className="text-[10.5px] text-muted mt-0.5">{fmtTok(m.tokens)} tokens · {num(m.requests)} requests</div>
        </div>
      ))}
    </div>
  );
}

/* Mini share bar used in the breakdown table. */
function ShareBar({ pct }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-block h-1.5 w-16 rounded bg-surface2 overflow-hidden align-middle">
        <span className="block h-full rounded bg-brand" style={{ width: `${Math.min(100, pct || 0)}%` }} />
      </span>
      <span className="text-[11px] text-muted w-9">{pct || 0}%</span>
    </span>
  );
}

function TrendCell({ value }) {
  if (value == null) return <span className="text-muted text-[11px]">—</span>;
  const cls = value > 0 ? "text-danger" : value < 0 ? "text-ok" : "text-muted";
  return <span className={`text-[12px] font-bold ${cls}`}>{value > 0 ? "▲" : value < 0 ? "▼" : "•"} {Math.abs(value)}%</span>;
}

export default function AiUsage() {
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, orgParam } = useOrgFilter();
  // Real customer organisations only — exclude the platform "Super Admin" home org.
  const orgOptions = orgFilterOptions((organizations || []).filter((o) => !o.isDefault));

  const [range, setRange] = useState("30d");
  const [project, setProject] = useState("");
  const [by, setBy] = useState("project");
  const [projects, setProjects] = useState([]);
  const [summary, setSummary] = useState(null);
  const [breakdown, setBreakdown] = useState({ by: "project", rows: [] });
  const [loading, setLoading] = useState(true);
  const [bLoading, setBLoading] = useState(true);

  useEffect(() => { api.get("/projects").then((r) => setProjects(r?.rows || r || [])).catch(() => {}); }, []);

  const projectOptions = useMemo(
    () => [{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))],
    [projects]
  );

  // Super admins get an extra "By organisation" tab in the all-organisations
  // view; selecting a specific org scopes the whole page to that tenant, so drop
  // that tab and fall back to the per-project breakdown.
  const showOrgBreakdown = isSuper && org === "all";
  useEffect(() => {
    if (showOrgBreakdown) setBy("organization");
    else setBy((b) => (b === "organization" ? "project" : b));
  }, [showOrgBreakdown]);
  const breakdownTabs = showOrgBreakdown ? [["organization", "By organisation"], ...BREAKDOWNS] : BREAKDOWNS;

  // summary — race-safe
  const sReq = useRef(0);
  useEffect(() => {
    const id = ++sReq.current;
    setLoading(true);
    api.get("/ai-usage/summary" + qs({ range, project, organization: orgParam }))
      .then((r) => { if (id === sReq.current) setSummary(r); })
      .catch(() => { if (id === sReq.current) setSummary(null); })
      .finally(() => { if (id === sReq.current) setLoading(false); });
  }, [range, project, orgParam]);

  // breakdown — race-safe
  const bReq = useRef(0);
  useEffect(() => {
    const id = ++bReq.current;
    setBLoading(true);
    api.get("/ai-usage/breakdown" + qs({ by, range, project, organization: orgParam }))
      .then((r) => { if (id === bReq.current) setBreakdown({ by: r?.by || by, rows: r?.rows || [] }); })
      .catch(() => { if (id === bReq.current) setBreakdown({ by, rows: [] }); })
      .finally(() => { if (id === bReq.current) setBLoading(false); });
  }, [by, range, project, orgParam]);

  const exportAs = async (format) => {
    try {
      await downloadFile("/ai-usage/export" + qs({ format, range, project, organization: orgParam }), `ai-cost-usage.${format}`);
      toast.success(`Exported as ${format.toUpperCase()}`);
    } catch (e) { toast.error("Export failed", e.message); }
  };

  const t = summary?.totals || {};
  const totalCost = t.cost || 0;
  const empty = !loading && (t.requests || 0) === 0;

  return (
    <div>
      <PageHeader
        title="AI Cost & Usage"
        subtitle={isSuper
          ? "Platform oversight — AI spend, tokens and model performance across organisations. Pick an organisation, or view the platform total."
          : "Track AI spend, token consumption and model performance across providers — per user and per project for your organisation."}
        actions={
          <Menu trigger={<button className="btn-ghost"><Icon name="download" className="w-4 h-4" /> Export <Icon name="chevronDown" className="w-3.5 h-3.5" /></button>}>
            <MenuLabel>Export current view</MenuLabel>
            <MenuItem onClick={() => exportAs("pdf")}><Icon name="printer" className="w-4 h-4" /> PDF document</MenuItem>
            <MenuItem onClick={() => exportAs("xlsx")}><Icon name="columns" className="w-4 h-4" /> Excel workbook</MenuItem>
            <MenuItem onClick={() => exportAs("csv")}><Icon name="file" className="w-4 h-4" /> CSV file</MenuItem>
          </Menu>
        }
      />

      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {isSuper && (
          <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgOptions} width="min-w-[200px]" />
        )}
        <FilterSelect icon="projects" value={project} onChange={setProject} options={projectOptions} width="min-w-[180px]" />
        <span className="flex-1" />
        <div className="seg-tabs">
          {RANGES.map(([v, label]) => (
            <button key={v} onClick={() => setRange(v)} className={range === v ? "on" : ""}>{label}</button>
          ))}
        </div>
      </div>

      <style>{SEG_STYLE}</style>

      {empty && (
        <div className="card card-pad mb-4 flex items-start gap-3 border-brand/30">
          <div className="w-9 h-9 rounded-lg grid place-items-center bg-brand/12 text-brand shrink-0"><Icon name="command" className="w-5 h-5" /></div>
          <div>
            <p className="font-semibold text-ink">No AI usage recorded for this period.</p>
            <p className="text-sm text-dim mt-0.5">Usage appears here automatically as your team uses the AI fix prompt in the Form Validation Audit. Try a wider date range, or check back after your next AI-assisted action.</p>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        {loading ? (
          Array.from({ length: 6 }).map((_, i) => <div key={i} className="card card-pad"><Skeleton className="h-4 w-20" /><Skeleton className="h-7 w-24 mt-3" /><Skeleton className="h-3 w-16 mt-3" /></div>)
        ) : (
          <>
            <Kpi svg={IC.spend} label="Total spend" value={money(t.cost)} sub={<><Delta value={t.costDelta} /> vs previous {range}</>} />
            <Kpi svg={IC.tokens} label="Tokens" value={fmtTok(t.totalTokens)} sub={`${fmtTok(t.inputTokens)} in · ${fmtTok(t.outputTokens)} out`} />
            <Kpi svg={IC.req} label="Requests" value={num(t.requests)} sub={`${t.successRate ?? 100}% success`} />
            <Kpi svg={IC.avg} label="Avg / request" value={avgMoney(t.avgPerRequest)} sub={<><Delta value={t.avgDelta} /> vs previous</>} />
            {showOrgBreakdown
              ? <Kpi svg={IC.org} label="Organisations" value={num(t.organizations)} sub="active this period" />
              : <Kpi svg={IC.ok} label="Success rate" value={`${t.successRate ?? 100}%`} sub="of all AI requests" />}
            <Kpi svg={IC.proj} label="Projected (30d)" value={money(t.projected)} sub="at current run-rate" />
          </>
        )}
      </div>

      {/* charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4">
        <div className="card card-pad lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-ink text-sm">Spend over time</h3>
            <span className="text-[11.5px] text-muted">daily · last {range}</span>
          </div>
          {loading ? <Skeleton className="h-[190px] w-full" /> : <SpendArea series={summary?.series} total={totalCost} />}
        </div>
        <div className="card card-pad">
          <h3 className="font-bold text-ink text-sm mb-3">Cost by provider</h3>
          {loading ? <Skeleton className="h-[130px] w-full" /> : <Donut data={summary?.byProvider} total={totalCost} />}
        </div>
      </div>

      {/* cost by model */}
      <div className="card card-pad mb-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-ink text-sm">Cost by model</h3>
          <span className="text-[11.5px] text-muted">top {Math.min(6, summary?.byModel?.length || 0)}</span>
        </div>
        {loading ? <Skeleton className="h-24 w-full" /> : <ModelBars models={summary?.byModel} />}
      </div>

      {/* breakdown */}
      <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
        <h3 className="font-bold text-ink text-sm">Breakdown {showOrgBreakdown && <span className="font-normal text-[11.5px] text-muted">· organisation-wise across the platform</span>}</h3>
        <div className="seg-tabs">
          {breakdownTabs.map(([v, label]) => (
            <button key={v} onClick={() => setBy(v)} className={by === v ? "on" : ""}>{label}</button>
          ))}
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[10px] font-bold uppercase tracking-wide text-muted border-b border-line">
              <th className="px-3 py-2.5">{by === "user" ? "User" : by === "model" ? "Model" : by === "organization" ? "Organisation" : "Project"}</th>
              {by === "organization" && (
                <>
                  <th className="px-3 py-2.5 text-right">Projects</th>
                  <th className="px-3 py-2.5 text-right">Users</th>
                </>
              )}
              <th className="px-3 py-2.5 text-right">Requests</th>
              <th className="px-3 py-2.5 text-right">Tokens</th>
              {by === "model" ? (
                <>
                  <th className="px-3 py-2.5 text-right">Avg latency</th>
                  <th className="px-3 py-2.5 text-right">Success</th>
                </>
              ) : (
                <th className="px-3 py-2.5 text-right">Avg / req</th>
              )}
              <th className="px-3 py-2.5 text-right">Spend</th>
              <th className="px-3 py-2.5">Share</th>
              {by !== "model" && <th className="px-3 py-2.5 text-right">Trend</th>}
              {by === "organization" && <th className="px-3 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {bLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-line"><td className="px-3 py-3" colSpan={10}><Skeleton className="h-4 w-full" /></td></tr>
              ))
            ) : breakdown.rows.length === 0 ? (
              <tr><td className="px-3 py-8 text-center text-muted" colSpan={10}>No usage to break down for this period.</td></tr>
            ) : (
              breakdown.rows.map((r, i) => (
                <tr key={r.key} className="border-b border-line last:border-0 hover:bg-surface2">
                  <td className="px-3 py-3">
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      {by === "model" ? (
                        <i className="w-2.5 h-2.5 rounded shrink-0" style={{ background: provColor(r.provider) }} title={provLabel(r.provider)} />
                      ) : (
                        <span className="w-6 h-6 rounded-md grid place-items-center text-[11px] font-bold text-white shrink-0" style={{ background: AVATAR[i % AVATAR.length] }}>
                          {(r.label || "?").trim()[0]?.toUpperCase()}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className={`block truncate font-semibold text-ink ${by === "model" ? "font-mono text-[12.5px]" : ""}`}>{r.label}</span>
                        {by === "user" && r.email && r.email !== r.label && <span className="block truncate text-[11px] text-muted">{r.email}</span>}
                        {by === "model" && <span className="block text-[11px] text-muted">{provLabel(r.provider)}</span>}
                      </span>
                    </span>
                  </td>
                  {by === "organization" && (
                    <>
                      <td className="px-3 py-3 text-right">{num(r.projects)}</td>
                      <td className="px-3 py-3 text-right">{num(r.users)}</td>
                    </>
                  )}
                  <td className="px-3 py-3 text-right">{num(r.requests)}</td>
                  <td className="px-3 py-3 text-right">{fmtTok(r.tokens)}</td>
                  {by === "model" ? (
                    <>
                      <td className="px-3 py-3 text-right">{(r.avgLatencyMs / 1000).toFixed(1)}s</td>
                      <td className="px-3 py-3 text-right">{r.successRate}%</td>
                    </>
                  ) : (
                    <td className="px-3 py-3 text-right font-mono text-[12.5px]">{avgMoney(r.avgPerRequest)}</td>
                  )}
                  <td className="px-3 py-3 text-right font-bold text-ink">{money(r.cost)}</td>
                  <td className="px-3 py-3"><ShareBar pct={r.share} /></td>
                  {by !== "model" && <td className="px-3 py-3 text-right"><TrendCell value={r.trend} /></td>}
                  {by === "organization" && (
                    <td className="px-3 py-3 text-right">
                      <button onClick={() => setOrg(r.key)} className="text-brand font-bold text-[11.5px] hover:underline whitespace-nowrap" title={`View ${r.label} only`}>Open →</button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showOrgBreakdown && (
        <div className="card card-pad mt-4 flex items-start gap-3 border-l-2 border-l-brand">
          <div className="w-8 h-8 rounded-lg grid place-items-center bg-brand/12 text-brand shrink-0"><Icon name="lock" className="w-4 h-4" /></div>
          <p className="text-[12.5px] text-dim">
            <b className="text-ink">Isolated per organisation.</b> This is the only view where usage from different organisations appears together — aggregated for platform oversight. Pick an organisation from the filter and the whole page (KPIs, charts and the By project / user / model tabs) scopes to that tenant alone, exactly as its own admins see it. Super admins are read-only.
          </p>
        </div>
      )}

      <p className="text-[11.5px] text-muted mt-3">
        Costs are estimated from published per-token provider pricing and each recorded AI request. Read-only — figures reflect AI calls RepoGuard makes on your behalf.
      </p>
    </div>
  );
}

const SEG_STYLE = `
.seg-tabs{display:inline-flex;background:rgb(var(--c-surface2));border:1px solid rgb(var(--c-line));border-radius:10px;padding:2px}
.seg-tabs button{border:0;background:transparent;color:rgb(var(--c-dim));font-size:12.5px;font-weight:700;padding:6px 13px;border-radius:8px;cursor:pointer;transition:.15s}
.seg-tabs button:hover{color:rgb(var(--c-ink))}
.seg-tabs button.on{background:rgb(var(--c-accent));color:#fff}
`;
