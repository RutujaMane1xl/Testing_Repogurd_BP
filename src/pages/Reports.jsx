import { useEffect, useMemo, useState } from "react";
import { api, qs, downloadFile } from "../api.js";
import { PageHeader, Card, Badge, Spinner, Stat, useToast, Menu, MenuItem, MenuLabel } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

const C = (v) => `rgb(var(--c-${v}))`;
const SEV_COLOR = { critical: C("danger"), high: "#f97316", medium: C("warn"), low: C("brand"), info: C("muted") };
const STATUS_COLOR = { open: C("danger"), in_progress: C("warn"), resolved: C("ok"), ignored: C("muted") };

const CAT_LABEL = {
  secrets: "Secret leak", credentials: "Credential", pii: "Personal data (PII)",
  links: "Exposed URL", network: "Network address", contact: "Contact info",
};
const catLabel = (c) => CAT_LABEL[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1) : "Other");
const catColor = (c) => (c === "secrets" || c === "credentials" ? C("danger") : c === "pii" ? C("warn") : C("brand"));

/* ---------- Donut (conic-gradient ring) ---------- */
function Donut({ segments, centerTop, centerSub }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  let acc = 0;
  const stops = segments.filter((s) => s.value > 0).map((s) => {
    const start = (acc / total) * 100; acc += s.value; const end = (acc / total) * 100;
    return `${s.color} ${start}% ${end}%`;
  });
  const bg = stops.length ? `conic-gradient(${stops.join(",")})` : "rgb(var(--c-line2))";
  return (
    <div className="relative w-32 h-32 shrink-0 rounded-full" style={{ background: bg }}>
      <div className="absolute inset-[14px] rounded-full bg-surface grid place-items-center">
        <div className="text-center">
          <p className="text-2xl font-bold text-ink leading-none">{centerTop}</p>
          <p className="text-[11px] text-muted mt-0.5">{centerSub}</p>
        </div>
      </div>
    </div>
  );
}
function Legend({ items }) {
  return (
    <div className="space-y-2.5 text-sm flex-1">
      {items.map((it) => (
        <div key={it.label} className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-dim capitalize"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: it.color }} />{it.label}</span>
          <b className="text-ink">{it.value}</b>
        </div>
      ))}
    </div>
  );
}

/* ---------- Area chart ---------- */
function AreaChart({ values }) {
  const w = 600, h = 160;
  if (!values.length) return <div className="h-40 grid place-items-center text-muted text-sm">No scan data yet.</div>;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => {
    const x = values.length > 1 ? (i / (values.length - 1)) * w : w / 2;
    const y = h - (v / max) * (h - 14) - 7;
    return [x, y];
  });
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L${w},${h} L0,${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-40" preserveAspectRatio="none">
      <defs>
        <linearGradient id="rgrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgb(var(--c-accent))" stopOpacity="0.35" />
          <stop offset="1" stopColor="rgb(var(--c-accent))" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke="rgb(var(--c-line))" strokeWidth="1">
        <line x1="0" y1={h * 0.33} x2={w} y2={h * 0.33} /><line x1="0" y1={h * 0.66} x2={w} y2={h * 0.66} />
      </g>
      <path d={area} fill="url(#rgrad)" />
      <path d={line} fill="none" stroke="rgb(var(--c-accent))" strokeWidth="2.5" />
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill="rgb(var(--c-accent))" />)}
    </svg>
  );
}

const healthScore = (r) => {
  if (r.status === "error") return 25;
  if (r.status === "disconnected") return 60;
  return Math.max(8, 100 - Math.min(92, Math.round((r.lastFindingsCount || 0) * 1.5)));
};
const healthTone = (s) => (s < 50 ? "danger" : s < 80 ? "warn" : "ok");

export default function Reports() {
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [data, setData] = useState(null);
  const [bugs, setBugs] = useState([]);

  useEffect(() => {
    const q = qs({ organization: orgParam });
    Promise.all([
      api.get("/reports/overview" + q).catch(() => ({})),
      api.get("/bugs" + q).catch(() => []),
    ]).then(([overview, bugList]) => { setData(overview); setBugs(bugList || []); });
  }, [orgParam]);

  const sevSeg = useMemo(() => {
    const s = data?.bugsBySeverity || {};
    return ["critical", "high", "medium", "low", "info"].map((k) => ({ label: k, value: s[k] || 0, color: SEV_COLOR[k] }));
  }, [data]);
  const statusSeg = useMemo(() => {
    const s = data?.bugsByStatus || {};
    return ["open", "in_progress", "resolved", "ignored"].map((k) => ({ label: k.replace("_", " "), value: s[k] || 0, color: STATUS_COLOR[k] }));
  }, [data]);
  const topTypes = useMemo(() => {
    const m = {};
    bugs.forEach((b) => { m[b.category] = (m[b.category] || 0) + 1; });
    const rows = Object.entries(m).map(([cat, count]) => ({ cat, count })).sort((a, b) => b.count - a.count).slice(0, 6);
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [bugs]);

  if (!data) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const totalScans = Object.values(data.scansByStatus || {}).reduce((a, b) => a + b, 0);
  const totalBugs = Object.values(data.bugsByStatus || {}).reduce((a, b) => a + b, 0);
  const open = data.bugsByStatus?.open || 0;
  const critical = data.bugsBySeverity?.critical || 0;
  const resolved = data.bugsByStatus?.resolved || 0;
  const repos = data.repoHealth || [];
  const resolvedRate = totalBugs ? Math.round((resolved / totalBugs) * 100) : 0;
  const scanTrend = (data.recentScans || []).slice().reverse().map((s) => s.findingsCount || 0);

  const exportAs = async (format) => {
    try {
      await downloadFile("/reports/export" + qs({ format, organization: orgParam }), `repoguard-report.${format}`);
      toast.success(`Exported as ${format.toUpperCase()}`);
    } catch (e) { toast.error("Export failed", e.message); }
  };

  return (
    <div>
      <PageHeader title="Reports" subtitle="Security posture, scan activity and repository health."
        actions={<>
          {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
          <Menu trigger={
            <button className="btn-ghost"><Icon name="download" className="w-4 h-4" /> Export report <Icon name="chevronDown" className="w-3.5 h-3.5" /></button>
          }>
            <MenuLabel>Export as</MenuLabel>
            <MenuItem onClick={() => exportAs("pdf")}><Icon name="printer" className="w-4 h-4" /> PDF document</MenuItem>
            <MenuItem onClick={() => exportAs("xlsx")}><Icon name="reports" className="w-4 h-4" /> Excel (.xlsx)</MenuItem>
            <MenuItem onClick={() => exportAs("csv")}><Icon name="braces" className="w-4 h-4" /> CSV</MenuItem>
          </Menu>
        </>} />

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4 mb-6">
        <Stat icon={<Icon name="scan" className="w-5 h-5" />} label="Total scans" value={totalScans} tone="blue" />
        <Stat icon={<Icon name="bug" className="w-5 h-5" />} label="Open bugs" value={open} tone="red" />
        <Stat icon={<Icon name="alert" className="w-5 h-5" />} label="Critical bugs" value={critical} tone="red" />
        <Stat icon={<Icon name="repo" className="w-5 h-5" />} label="Repositories" value={repos.length} tone="purple" />
        <Stat icon={<Icon name="check" className="w-5 h-5" />} label="Resolved rate" value={`${resolvedRate}%`} tone="green" />
      </div>

      {/* charts row */}
      <div className="grid lg:grid-cols-3 gap-5 mb-6">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-ink">Findings over recent scans</h3>
            <span className="inline-flex items-center gap-1.5 text-xs text-dim"><span className="w-2 h-2 rounded-full bg-brand" />Findings</span>
          </div>
          <AreaChart values={scanTrend} />
        </Card>
        <Card>
          <h3 className="font-semibold text-ink mb-4">Bugs by severity</h3>
          <div className="flex items-center gap-5">
            <Donut segments={sevSeg} centerTop={totalBugs} centerSub="total" />
            <Legend items={sevSeg.filter((s) => s.value > 0)} />
          </div>
        </Card>
      </div>

      {/* status + top types */}
      <div className="grid lg:grid-cols-3 gap-5 mb-6">
        <Card>
          <h3 className="font-semibold text-ink mb-4">Bugs by status</h3>
          <div className="flex items-center gap-5">
            <Donut segments={statusSeg} centerTop={totalBugs} centerSub="bugs" />
            <Legend items={statusSeg} />
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <h3 className="font-semibold text-ink mb-4">Top finding types</h3>
          {topTypes.rows.length === 0 ? (
            <p className="text-muted text-sm py-6">No findings yet.</p>
          ) : (
            <div className="space-y-3.5 text-sm">
              {topTypes.rows.map((r) => (
                <div key={r.cat}>
                  <div className="flex justify-between mb-1.5"><span className="text-dim">{catLabel(r.cat)}</span><span className="font-semibold text-ink">{r.count}</span></div>
                  <div className="h-2.5 rounded-full bg-bg overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(4, (r.count / topTypes.max) * 100)}%`, background: catColor(r.cat) }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* repo health */}
      <Card pad={false} className="overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h3 className="font-semibold text-ink">Repository health</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead><tr className="border-b border-line bg-surface2/50 text-muted">
              <th className="th">Repository</th>{showOrg && <th className="th">Organization</th>}<th className="th">Status</th><th className="th">Last scan</th>
              <th className="th">Findings</th><th className="th w-56">Health</th>
            </tr></thead>
            <tbody>
              {repos.length === 0 && <tr><td colSpan={showOrg ? 6 : 5} className="px-5 py-8 text-center text-muted">No repositories yet.</td></tr>}
              {repos.map((r) => {
                const score = healthScore(r), tone = healthTone(score);
                return (
                  <tr key={r._id} className="border-b border-line/60 last:border-0 hover:bg-surface2/40">
                    <td className="cell">
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 grid place-items-center rounded-lg bg-brand/10 text-brand"><Icon name="repo" className="w-4 h-4" /></span>
                        <span className="font-medium text-ink">{r.name}</span>
                      </div>
                    </td>
                    {showOrg && <td className="cell text-dim">{r.organization?.name || "—"}</td>}
                    <td className="cell"><Badge tone={r.status === "connected" ? "green" : r.status === "error" ? "red" : "slate"} dot>{r.status}</Badge></td>
                    <td className="cell text-dim">{r.lastScanAt ? new Date(r.lastScanAt).toLocaleString() : "never"}</td>
                    <td className="cell font-semibold text-ink">{r.lastFindingsCount}</td>
                    <td className="cell">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-bg overflow-hidden"><div className="h-full rounded-full" style={{ width: `${score}%`, background: C(tone) }} /></div>
                        <span className={`text-xs font-semibold text-${tone}`}>{score}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
