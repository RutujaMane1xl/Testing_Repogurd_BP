import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Spinner } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";
import LiveTicker from "../components/LiveTicker.jsx";

const KPIS = [
  { key: "projects", label: "Projects", icon: "projects", fg: "var(--brand)", bg: "rgba(109,74,255,.12)", tone: "up" },
  { key: "repositories", label: "Repositories", icon: "repo", fg: "var(--sky)", bg: "rgba(14,165,233,.12)", tone: "up" },
  { key: "scansThisMonth", label: "Scans this month", icon: "scan", fg: "var(--ok)", bg: "rgba(22,163,74,.12)", tone: "up" },
  { key: "openBugs", label: "Open findings", icon: "bug", fg: "var(--high)", bg: "rgba(249,115,22,.12)", tone: "warn" },
  { key: "criticalBugs", label: "Critical open", icon: "alert", fg: "var(--crit)", bg: "rgba(225,29,72,.12)", tone: "crit" },
];
// Open findings by severity level — the chips' levels, in their colours.
const SEV = [
  { key: "critical", label: "Critical", color: "var(--crit)", weight: 4 },
  { key: "risk", label: "Security Risk", color: "var(--high)", weight: 3 },
  { key: "major", label: "Major", color: "var(--med)", weight: 2 },
  { key: "minor", label: "Minor", color: "var(--low)", weight: 1 },
];
// The trend window: Today (default) and Recently are hourly, the rest daily.
const RANGES = [
  { key: "today", label: "Today" }, { key: "recent", label: "Recently" },
  { key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" },
];
const ST = {
  completed: { cls: "ok", icon: "check" }, running: { cls: "run", icon: "refresh", spin: true },
  queued: { cls: "run", icon: "schedule" }, failed: { cls: "fail", icon: "x" },
};
const MONO = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#e11d48"];
const monoColor = (n = "") => MONO[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % MONO.length];
const monoChar = (n = "?") => { const p = n.split(/[-_ ]/).filter(Boolean); return ((p[1] || p[0] || "?")[0] || "?").toUpperCase(); };
const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

// Build a sparkline polyline (viewBox 120×30) from a value series.
const spark = (vals = []) => {
  if (!vals.length) return "";
  const max = Math.max(1, ...vals), n = vals.length;
  return vals.map((v, i) => `${(n === 1 ? 0 : (i / (n - 1)) * 120).toFixed(1)},${(27 - (v / max) * 24).toFixed(1)}`).join(" ");
};
// Build area-chart line + fill paths (viewBox 700×200).
const areaPaths = (vals = []) => {
  if (!vals.length) return { line: "", area: "", last: null };
  const max = Math.max(1, ...vals), n = vals.length, W = 700, H = 200, P = 14;
  const X = (i) => (n === 1 ? W : (i / (n - 1)) * W);
  const Y = (v) => H - P - (v / max) * (H - 2 * P);
  const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
  return { line: "M" + pts.join(" L"), area: "M" + pts.join(" L") + ` L${W},${H} L0,${H} Z`, last: { x: X(n - 1), y: Y(vals[n - 1]) } };
};

const CSS = `
.dpx{--surface:#fff;--surface2:#f6f8fc;--line:#e8ebf2;--line2:#dbe0ea;--ink:#0d1220;--dim:#4a5263;--muted:#8b93a4;--brand:#6d4aff;--brand2:#9333ea;--sky:#0ea5e9;--crit:#e11d48;--high:#f97316;--med:#eab308;--low:#3b82f6;--info:#94a3b8;--ok:#16a34a;--glass:rgba(255,255,255,.78);--shadow:0 1px 2px rgba(16,24,40,.04),0 14px 30px -16px rgba(30,25,80,.16);--shadow-lg:0 1px 2px rgba(16,24,40,.05),0 36px 70px -28px rgba(30,25,90,.30);--rad:22px;--r2:16px}
html[data-theme="dark"] .dpx{--surface:#12141c;--surface2:#171a24;--line:#212532;--line2:#2c3140;--ink:#eef1f7;--dim:#9aa2b3;--muted:#6a7183;--brand:#8b78ff;--brand2:#c084fc;--sky:#38bdf8;--crit:#fb7185;--high:#fb923c;--med:#fde047;--low:#60a5fa;--info:#94a3b8;--ok:#3ecf8e;--glass:rgba(22,24,34,.72);--shadow:0 1px 2px rgba(0,0,0,.5),0 18px 40px -18px rgba(0,0,0,.7);--shadow-lg:0 1px 2px rgba(0,0,0,.6),0 40px 80px -28px rgba(0,0,0,.85)}
.dpx{color:var(--ink)}
@keyframes dpxUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@keyframes dpxFloat{0%,100%{transform:translate(0,0)}50%{transform:translate(16px,-18px)}}
@keyframes dpxFloat2{0%,100%{transform:translate(0,0)}50%{transform:translate(-18px,14px)}}
@keyframes dpxShim{0%{background-position:-200% 0}100%{background-position:200% 0}}
@keyframes dpxPulse{0%{box-shadow:0 0 0 0 rgba(134,239,172,.5)}70%{box-shadow:0 0 0 7px rgba(134,239,172,0)}100%{box-shadow:0 0 0 0 rgba(134,239,172,0)}}
@keyframes dpxSpin{to{transform:rotate(360deg)}}
.dpx .rv{opacity:0;animation:dpxUp .65s cubic-bezier(.2,.7,.3,1) forwards}
.dpx .h1{font-size:25px;font-weight:800;letter-spacing:-.02em;margin:0 0 2px}
.dpx .sub{color:var(--dim);font-size:13.5px;margin:0}
.dpx .top{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.dpx .tools{display:flex;align-items:center;gap:10px}
.dpx .seg{display:inline-flex;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:4px;box-shadow:var(--shadow)}
.dpx .seg button{border:0;background:transparent;color:var(--dim);font:600 12.5px/1 inherit;padding:7px 13px;border-radius:8px;cursor:pointer;transition:.18s}
.dpx .seg button.on{background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff}
.dpx .live{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;border:1px solid var(--line);background:var(--surface);box-shadow:var(--shadow);font-size:12.5px;font-weight:700;color:var(--dim);white-space:nowrap}
.dpx .live i{width:8px;height:8px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 4px rgba(22,163,74,.14)}.dpx .live i.busy{background:var(--high);box-shadow:0 0 0 4px rgba(249,115,22,.16)}
.dpx .live .t{font-variant-numeric:tabular-nums}.dpx .live .lbar{width:44px;height:4px;border-radius:2px;background:var(--line);overflow:hidden}.dpx .live .lbar i{display:block;height:100%;width:0;border-radius:0;box-shadow:none;background:var(--brand);animation:dpxBar 15s linear forwards}
@keyframes dpxBar{from{width:0}to{width:100%}}
.dpx .dpx-cu.chg{animation:dpxPop .7s ease}@keyframes dpxPop{0%{opacity:.3}100%{opacity:1}}
.dpx .hero{position:relative;overflow:hidden;border-radius:var(--rad);padding:26px 30px;margin-bottom:18px;color:#fff;background:linear-gradient(120deg,#5b34e8 0%,#7c3aed 42%,#0ea5e9 100%);box-shadow:var(--shadow-lg);display:grid;grid-template-columns:1.4fr auto;gap:24px;align-items:center}
@media(max-width:760px){.dpx .hero{grid-template-columns:1fr}}
.dpx .hero::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 20%,rgba(255,255,255,.13) 50%,transparent 80%);background-size:200% 100%;animation:dpxShim 6s linear infinite;pointer-events:none}
.dpx .orb{position:absolute;border-radius:50%;filter:blur(40px);pointer-events:none}
.dpx .orb.a{width:230px;height:230px;background:#fff;top:-90px;right:140px;opacity:.16;animation:dpxFloat 10s ease-in-out infinite}
.dpx .orb.b{width:180px;height:180px;background:#c4b5fd;bottom:-90px;left:34%;opacity:.28;animation:dpxFloat2 12s ease-in-out infinite}
.dpx .hero .l{position:relative;z-index:1}
.dpx .badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.28);border-radius:999px;padding:4px 11px;margin-bottom:11px}
.dpx .badge .dot{width:7px;height:7px;border-radius:50%;background:#86efac;animation:dpxPulse 2s infinite}
.dpx .hero h2{margin:0;font-size:23px;font-weight:800;letter-spacing:-.015em}
.dpx .hero p{margin:5px 0 0;font-size:13.5px;opacity:.92;max-width:48ch}
.dpx .hmini{display:flex;gap:26px;margin-top:18px;flex-wrap:wrap}
.dpx .hmini .n{font-size:21px;font-weight:900;letter-spacing:-.02em}
.dpx .hmini .k{font-size:11.5px;opacity:.85;margin-top:1px}
.dpx .gauge{position:relative;z-index:1;display:grid;place-items:center}
.dpx .gauge svg{transform:rotate(-90deg)}
.dpx .gauge .fg{stroke:#fff;stroke-linecap:round;transition:stroke-dashoffset 1.4s cubic-bezier(.2,.7,.2,1);filter:drop-shadow(0 0 6px rgba(255,255,255,.5))}
.dpx .gauge .ctr{position:absolute;text-align:center}
.dpx .gauge .ctr .v{font-size:36px;font-weight:900;letter-spacing:-.03em;line-height:1}
.dpx .gauge .ctr .t{font-size:10.5px;opacity:.9;margin-top:2px;letter-spacing:.05em;text-transform:uppercase}
.dpx .kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-bottom:18px}
@media(max-width:980px){.dpx .kpis{grid-template-columns:repeat(3,1fr)}}@media(max-width:560px){.dpx .kpis{grid-template-columns:repeat(2,1fr)}}
.dpx .kpi{position:relative;overflow:hidden;background:var(--glass);backdrop-filter:blur(10px);border:1px solid var(--line);border-radius:var(--r2);padding:16px;box-shadow:var(--shadow);transition:transform .25s cubic-bezier(.2,.7,.2,1),box-shadow .25s,border-color .25s}
.dpx .kpi:hover{transform:translateY(-5px);box-shadow:var(--shadow-lg);border-color:var(--line2)}
.dpx .kpi .row{display:flex;align-items:center;justify-content:space-between}
.dpx .kpi .ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center}
.dpx .kpi .ic .ico{width:20px;height:20px}
.dpx .delta{font-size:11px;font-weight:800;border-radius:999px;padding:2px 8px;display:inline-flex;align-items:center;gap:3px}
.dpx .delta.up{background:rgba(22,163,74,.12);color:var(--ok)}.dpx .delta.warn{background:rgba(249,115,22,.14);color:var(--high)}.dpx .delta.crit{background:rgba(225,29,72,.12);color:var(--crit)}
.dpx .kpi .v{font-size:27px;font-weight:900;line-height:1;letter-spacing:-.02em;margin-top:13px;font-variant-numeric:tabular-nums}
.dpx .kpi .l{font-size:12px;color:var(--muted);margin-top:3px}
.dpx .kpi .sp{margin-top:10px;height:30px;width:100%;display:block}
.dpx .grid{display:grid;grid-template-columns:1.65fr 1fr;gap:16px}
@media(max-width:920px){.dpx .grid{grid-template-columns:1fr}}
.dpx .stack{display:flex;flex-direction:column;gap:16px;min-width:0}
.dpx .card{background:var(--surface);border:1px solid var(--line);border-radius:var(--rad);box-shadow:var(--shadow);overflow:hidden;transition:box-shadow .25s}
.dpx .card:hover{box-shadow:var(--shadow-lg)}
.dpx .ch{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 20px 12px}
.dpx .ch h3{margin:0;font-size:15px;font-weight:800;letter-spacing:-.01em}
.dpx .ch p{margin:2px 0 0;font-size:12px;color:var(--muted)}
.dpx .pill{font-size:11px;font-weight:700;color:var(--brand);background:rgba(109,74,255,.1);border-radius:999px;padding:4px 10px;cursor:pointer;white-space:nowrap}
.dpx .cb{padding:4px 20px 18px}
.dpx .area{width:100%;height:200px;display:block}
.dpx .area .fg{fill:none;stroke:var(--brand);stroke-width:3;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:2200;stroke-dashoffset:2200;animation:dpxDraw 1.8s .9s cubic-bezier(.2,.7,.2,1) forwards}
@keyframes dpxDraw{to{stroke-dashoffset:0}}
.dpx .axis{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-top:4px}
.dpx .donut{display:flex;align-items:center;gap:18px;padding:6px 0 8px}
.dpx .donut svg{transform:rotate(-90deg)}.dpx .donut .seg{transition:stroke-dasharray 1.1s cubic-bezier(.2,.7,.2,1)}
.dpx .dctr{position:relative;flex:0 0 auto}.dpx .dctr .lbl{position:absolute;inset:0;display:grid;place-items:center;text-align:center}
.dpx .dctr .lbl .v{font-size:26px;font-weight:900;letter-spacing:-.02em}.dpx .dctr .lbl .t{font-size:10.5px;color:var(--muted)}
.dpx .leg{display:flex;flex-direction:column;gap:8px;flex:1}
.dpx .leg .it{display:flex;align-items:center;gap:9px;font-size:12.5px;padding:2px 4px;border-radius:7px;transition:background .2s}.dpx .leg .it:hover{background:var(--surface2)}
.dpx .leg .sw{width:10px;height:10px;border-radius:3px}.dpx .leg .nm{color:var(--dim);flex:1}.dpx .leg .ct{font-weight:800;font-variant-numeric:tabular-nums}
.dpx .repo{display:flex;align-items:center;gap:12px;padding:11px 0;border-top:1px solid var(--line)}.dpx .repo:first-child{border-top:0}
.dpx .repo .av{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:#fff;font-weight:800;font-size:12px;flex-shrink:0}
.dpx .repo .nm{font-weight:700;font-size:13px}
.dpx .repo .track{height:7px;border-radius:999px;background:var(--surface2);overflow:hidden;margin-top:5px}
.dpx .repo .track i{display:block;height:100%;border-radius:999px;width:0;transition:width 1.1s cubic-bezier(.2,.7,.2,1)}
.dpx .rk{font-size:11px;font-weight:800;border-radius:999px;padding:2px 8px;flex-shrink:0}
.dpx .scan{display:grid;grid-template-columns:1.6fr .9fr .6fr auto;align-items:center;gap:10px;padding:11px 0;border-top:1px solid var(--line);font-size:13px;cursor:pointer}.dpx .scan:first-child{border-top:0}
.dpx .scan .repo2{display:flex;align-items:center;gap:10px;min-width:0}
.dpx .scan .av2{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;color:#fff;font-weight:800;font-size:11px;flex-shrink:0}
.dpx .scan .nm{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dpx .scan .sm{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpx .st{font-size:11px;font-weight:700;border-radius:999px;padding:3px 9px;display:inline-flex;align-items:center;gap:5px;width:fit-content}
.dpx .st.ok{background:rgba(22,163,74,.12);color:var(--ok)}.dpx .st.run{background:rgba(59,130,246,.12);color:var(--low)}.dpx .st.fail{background:rgba(225,29,72,.12);color:var(--crit)}
.dpx .fnd{font-weight:800;font-variant-numeric:tabular-nums}.dpx .tm{font-size:11.5px;color:var(--muted);text-align:right;white-space:nowrap}
.dpx .ico{stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
@media(prefers-reduced-motion:reduce){.dpx .rv{animation:none;opacity:1}.dpx .gauge .fg,.dpx .donut .seg,.dpx .repo .track i{transition:none}.dpx .area .fg{animation:none;stroke-dashoffset:0}.dpx .hero::after,.dpx .orb,.dpx .kpi{animation:none}.dpx .kpi:hover{transform:none}}
`;

const LIVE_MS = 15000; // the whole page re-syncs at the strip's rhythm while the tab is visible
const EMPTY = { stats: {}, recentScans: [], bugsBySeverity: {}, topRepos: [], findingsTrend: [], sparks: {}, deltas: {} };

export default function Dashboard() {
  const { user } = useAuth();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [data, setData] = useState(null);
  const [live, setLive] = useState(null); // the strip's counters, loaded with the page
  const [range, setRange] = useState("today");
  // ONE scope control, as on Similar Bugs Groups: "" = every repository,
  // "p:<id>" = one project's repositories, "r:<id>" = one repository.
  const [scopeValue, setScopeValue] = useState("");
  const project = scopeValue.startsWith("p:") ? scopeValue.slice(2) : "";
  const repository = scopeValue.startsWith("r:") ? scopeValue.slice(2) : "";
  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const reqId = useRef(0);
  const quietRef = useRef(false); // the render after a quiet sync: no entry animation, numbers tick in place

  // Projects and repositories for the scope dropdown — the server returns only
  // the ones the caller may see. A scope chosen in another organisation means
  // nothing, so the pick resets with the organisation.
  const prevOrg = useRef(orgParam);
  useEffect(() => {
    if (prevOrg.current !== orgParam) { prevOrg.current = orgParam; setScopeValue(""); }
    api.get("/projects" + qs({ organization: orgParam })).then((r) => setProjects(r?.rows || r || [])).catch(() => setProjects([]));
    api.get("/repositories" + qs({ organization: orgParam })).then((r) => setRepos(r?.rows || r || [])).catch(() => setRepos([]));
  }, [orgParam]);
  // The grouped picker: every project as a heading with "All of <project>"
  // first and its repositories beneath; repositories without a project under
  // "Unassigned"; the reset pinned on top.
  const scopeOptions = [
    { value: "", label: "All projects & repositories" },
    ...projects.map((p) => ({ value: `p:${p._id}`, label: `All of ${p.name}`, group: p.name, first: true })),
    ...repos.map((r) => ({ value: `r:${r._id}`, label: r.name, group: r.project?.name || "Unassigned" })),
  ];
  const scopeRepo = repository ? repos.find((r) => r._id === repository) : null;
  const projectName = project ? projects.find((p) => p._id === project)?.name || "" : scopeRepo?.project?.name || "";
  const scopeLabel = scopeRepo?.name || projectName; // what the captions name
  const reportsProject = project || scopeRepo?.project?._id || ""; // Reports has no single-repository view

  // Live figures. A change of scope shows the spinner; a sync (timer, tab
  // focus) is quiet, and a late response from an older scope is dropped.
  // The strip's counters (/dashboard/live) are requested at the same time as
  // the page, not once the page has rendered — they used to start only after
  // the page's own response (0.5–1.6 s later on live data).
  const load = useCallback(async (quiet = false) => {
    const id = ++reqId.current;
    if (!quiet) { setData(null); setLive(null); } else setRefreshing(true);
    api.get("/dashboard/live" + qs({ organization: orgParam, project: project || undefined, repository: repository || undefined }))
      .then((r) => { if (id === reqId.current) setLive(r); }).catch(() => {});
    try {
      const d = await api.get("/dashboard" + qs({ organization: orgParam, range: /^\d+$/.test(range) ? undefined : range, days: /^\d+$/.test(range) ? range : undefined, project: project || undefined, repository: repository || undefined }));
      if (id !== reqId.current) return;
      quietRef.current = quiet;
      setData(d); setUpdatedAt(new Date());
    } catch {
      if (id === reqId.current && !quiet) { quietRef.current = false; setData(EMPTY); }
    } finally { if (id === reqId.current) setRefreshing(false); }
  }, [orgParam, range, project, repository]);
  useEffect(() => { load(false); }, [load]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") load(true); };
    const t = setInterval(tick, LIVE_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); };
  }, [load]);

  const stats = data?.stats || {};
  const sev = data?.bugsBySeverity || {};
  const open = stats.openBugs || 0;
  const crit = stats.criticalBugs || 0;
  const risk = open ? Math.round((SEV.reduce((a, s) => a + (sev[s.key] || 0) * s.weight, 0) / open / 4) * 100) : 0;
  const sevTotal = SEV.reduce((a, s) => a + (sev[s.key] || 0), 0);
  const topRepos = data?.topRepos || [];
  const maxRepo = Math.max(1, ...topRepos.map((r) => r.count || 0));
  const trend = data?.findingsTrend || [];
  const ar = areaPaths(trend);
  const recent = data?.recentScans || [];
  const GAUGE_C = 2 * Math.PI * 56; // gauge circumference (r=56)

  // axis labels across the trend window (hours for Today / Recently, days otherwise)
  const axis = (() => {
    const out = []; const n = 5;
    const w = data?.trend;
    const from = w ? new Date(w.from).getTime() : Date.now(), to = w ? new Date(w.to).getTime() : Date.now();
    for (let i = 0; i < n; i++) {
      const d = new Date(from + ((to - from) * i) / (n - 1));
      if (w?.unit === "hour") out.push(i === n - 1 ? "Now" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: w.timezone }));
      else out.push(i === n - 1 ? "Today" : d.toLocaleDateString([], { day: "numeric", month: "short", timeZone: w?.timezone }));
    }
    return out;
  })();

  // animations once data renders — and, after a quiet sync, a changed number
  // ticks from the value on screen to the new one (with a brief pulse) instead
  // of counting up from zero again; rings and bars move straight to their new
  // values.
  useEffect(() => {
    if (!data || !rootRef.current) return;
    const root = rootRef.current;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sync = quietRef.current;
    root.querySelectorAll(".dpx-cu").forEach((el) => {
      const to = +el.dataset.to || 0;
      const from = sync ? Number(String(el.textContent).replace(/[^0-9.-]/g, "")) || 0 : 0;
      if (from === to && sync) return;
      if (sync) { el.classList.remove("chg"); void el.offsetWidth; el.classList.add("chg"); }
      if (reduce || (!to && !from)) { el.textContent = to.toLocaleString(); return; }
      const dur = sync ? 600 : 1100, start = performance.now();
      const tick = (now) => { const p = Math.min(1, (now - start) / dur); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))).toLocaleString(); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const run = () => {
      const ring = root.querySelector("[data-gauge]");
      if (ring) ring.style.strokeDashoffset = GAUGE_C * (1 - risk / 100);
      let off = 0;
      root.querySelectorAll(".donut .seg").forEach((s, i) => {
        const len = sevTotal ? ((sev[SEV[i].key] || 0) / sevTotal) * 100 : 0;
        const o = off; off += len;
        setTimeout(() => { s.setAttribute("stroke-dasharray", `${len} ${100 - len}`); s.setAttribute("stroke-dashoffset", -o); }, reduce || sync ? 0 : 300 + i * 110);
      });
      root.querySelectorAll(".repo .track i").forEach((b, i) => setTimeout(() => { b.style.width = b.dataset.w + "%"; }, reduce || sync ? 0 : 400 + i * 110));
    };
    const id = requestAnimationFrame(() => setTimeout(run, sync ? 0 : 80));
    return () => cancelAnimationFrame(id);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const firstName = (user?.name || "there").split(" ")[0];
  const scopeName = isSuper && org !== "all" ? organizations.find((o) => String(o._id) === String(org))?.name : null;

  return (
    <div className="dpx" ref={rootRef}>
      <style>{CSS}</style>

      <div className="top">
        <div className="rv" style={{ animationDelay: ".02s" }}>
          <h1 className="h1">{greet()}, {firstName} 👋</h1>
          <p className="sub">{scopeRepo ? `${scopeRepo.name} · ${projectName || "Unassigned"} · security overview` : projectName ? `${projectName} · security overview` : isSuper && org === "all" ? "Security posture across all organizations" : scopeName ? `${scopeName} · security overview` : "Your security overview"} · {new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        </div>
        <div className="tools rv" style={{ animationDelay: ".05s", position: "relative", zIndex: 50, flexWrap: "wrap" }}>
          {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
          {/* every section below follows the scope: strip, hero, cards, charts, lists */}
          <FilterSelect icon="projects" value={scopeValue} onChange={setScopeValue} options={scopeOptions} width="w-72" />
          <div className="seg">
            {RANGES.map((r) => <button key={r.key} className={range === r.key ? "on" : ""} onClick={() => setRange(r.key)}>{r.label}</button>)}
          </div>
          <span className="live" title="Every number on this page re-syncs every 15 seconds while the tab is open, and when you return to it.">
            <i className={refreshing ? "busy" : ""} />Live{updatedAt ? <> · updated <span className="t">{updatedAt.toLocaleTimeString()}</span></> : null}
            {updatedAt && <span className="lbar"><i key={updatedAt.getTime()} /></span>}
          </span>
        </div>
      </div>

      {/* LIVE ticker — org- and project-scoped, auto-scrolling, synced with the page every 15s */}
      <LiveTicker data={live} />

      {/* HERO */}
      <div className="hero rv" style={{ animationDelay: ".08s" }}>
        <span className="orb a" /><span className="orb b" />
        <div className="l">
          <span className="badge"><span className="dot" /> Live monitoring{scopeLabel ? ` · ${scopeLabel}` : ""}</span>
          <h2>{crit > 0 ? `${crit} critical finding${crit === 1 ? "" : "s"} need attention` : open > 0 ? "Security posture is healthy" : "All clear — no open findings"}</h2>
          <p>{open.toLocaleString()} open findings {scopeRepo ? `in ${scopeRepo.name}` : `across ${stats.repositories ?? 0} repositories`}{crit > 0 ? " — review the critical issues below." : " — keep your scans scheduled to stay protected."}</p>
          <div className="hmini">
            <div><div className="n"><span className="dpx-cu" data-to={open}>0</span></div><div className="k">Open findings</div></div>
            <div><div className="n"><span className="dpx-cu" data-to={stats.repositories ?? 0}>0</span></div><div className="k">Repositories</div></div>
            <div><div className="n"><span className="dpx-cu" data-to={crit}>0</span></div><div className="k">Critical open</div></div>
            <div><div className="n"><span className="dpx-cu" data-to={stats.scansThisMonth ?? 0}>0</span></div><div className="k">Scans this month</div></div>
          </div>
        </div>
        <div className="gauge">
          <svg width="150" height="150" viewBox="0 0 150 150">
            <circle cx="75" cy="75" r="56" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="13" />
            <circle data-gauge className="fg" cx="75" cy="75" r="56" fill="none" strokeWidth="13" strokeDasharray={GAUGE_C} strokeDashoffset={GAUGE_C} />
          </svg>
          <div className="ctr"><div className="v"><span className="dpx-cu" data-to={risk}>0</span></div><div className="t">Risk score</div></div>
        </div>
      </div>

      {/* KPIs */}
      <div className="kpis">
        {KPIS.map((c, i) => {
          const d = data.deltas?.[c.key] || 0;
          return (
            <div key={c.key} className="kpi rv" style={{ animationDelay: `${.12 + i * .04}s` }}>
              <div className="row">
                <div className="ic" style={{ background: c.bg, color: c.fg }}><Icon name={c.icon} className="ico" /></div>
                <span className={`delta ${c.tone}`}>{d > 0 ? <>+{d}</> : "0"} new</span>
              </div>
              <div className="v"><span className="dpx-cu" data-to={stats[c.key] ?? 0}>0</span></div>
              <div className="l">{c.label}</div>
              <svg className="sp" viewBox="0 0 120 30" preserveAspectRatio="none"><polyline fill="none" stroke={c.fg} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={spark(data.sparks?.[c.key])} /></svg>
            </div>
          );
        })}
      </div>

      {/* MAIN GRID */}
      <div className="grid">
        <div className="stack">
          {/* findings area */}
          <div className="card rv" style={{ animationDelay: ".12s" }}>
            <div className="ch"><div><h3>Findings over time</h3><p>New findings detected · {data.trend?.label || "today"}{scopeLabel ? ` · ${scopeLabel}` : ""}</p></div><span className="pill" onClick={() => navigate("/reports" + qs({ project: reportsProject || undefined }))}>Reports →</span></div>
            <div className="cb">
              <svg className="area" viewBox="0 0 700 200" preserveAspectRatio="none">
                <defs><linearGradient id="dpxAg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--brand)" stopOpacity=".28" /><stop offset="1" stopColor="var(--brand)" stopOpacity="0" /></linearGradient></defs>
                <line x1="0" y1="50" x2="700" y2="50" stroke="var(--line)" strokeDasharray="3 5" /><line x1="0" y1="100" x2="700" y2="100" stroke="var(--line)" strokeDasharray="3 5" /><line x1="0" y1="150" x2="700" y2="150" stroke="var(--line)" strokeDasharray="3 5" />
                {ar.area && <path d={ar.area} fill="url(#dpxAg)" />}
                {ar.line && <path className="fg" d={ar.line} />}
                {ar.last && <circle cx={ar.last.x} cy={ar.last.y} r="4.5" fill="var(--brand)" />}
              </svg>
              <div className="axis">{axis.map((a, i) => <span key={i}>{a}</span>)}</div>
            </div>
          </div>
          {/* recent scans */}
          <div className="card rv" style={{ animationDelay: ".16s" }}>
            <div className="ch"><div><h3>Recent scans</h3><p>Latest activity across your repositories</p></div><span className="pill" onClick={() => navigate("/scans")}>View all →</span></div>
            <div className="cb" style={{ paddingTop: 0 }}>
              {recent.length ? recent.slice(0, 5).map((s) => {
                const name = s.repository?.name || "—";
                const st = ST[s.status] || ST.queued;
                const f = s.findingsCount;
                return (
                  <div key={s._id} className="scan" onClick={() => navigate(`/scans/${s._id}`)}>
                    <div className="repo2"><span className="av2" style={{ background: monoColor(name) }}>{monoChar(name)}</span>
                      <div style={{ minWidth: 0 }}><div className="nm">{name}</div><div className="sm">{s.project?.name || "—"}{showOrg && s.organization?.name ? ` · ${s.organization.name}` : ""}</div></div>
                    </div>
                    <span className={`st ${st.cls}`}><Icon name={st.icon} className={`ico ${st.spin ? "animate-spin" : ""}`} style={{ width: 11, height: 11 }} />{s.status}</span>
                    <span className="fnd" style={{ color: f == null ? "var(--muted)" : f === 0 ? "var(--ok)" : f >= 10 ? "var(--crit)" : "var(--high)" }}>{f == null ? "—" : f}</span>
                    <span className="tm">{relativeTime(s.createdAt)}</span>
                  </div>
                );
              }) : <p style={{ textAlign: "center", color: "var(--muted)", fontSize: 13, padding: "22px 0" }}>No scans yet.</p>}
            </div>
          </div>
        </div>

        <div className="stack">
          {/* donut */}
          <div className="card rv" style={{ animationDelay: ".2s" }}>
            <div className="ch"><div><h3>Open findings by severity</h3><p>{open.toLocaleString()} open findings{scopeLabel ? ` · ${scopeLabel}` : ""}</p></div></div>
            <div className="cb">
              <div className="donut">
                <div className="dctr">
                  <svg width="140" height="140" viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--surface2)" strokeWidth="4" />
                    {SEV.map((s) => <circle key={s.key} className="seg" cx="18" cy="18" r="15.9" fill="none" stroke={s.color} strokeWidth="4" strokeDasharray="0 100" transform="rotate(-90 18 18)" />)}
                  </svg>
                  <div className="lbl"><div><div className="v"><span className="dpx-cu" data-to={open}>0</span></div><div className="t">open</div></div></div>
                </div>
                <div className="leg">
                  {SEV.map((s) => <div key={s.key} className="it"><span className="sw" style={{ background: s.color }} /><span className="nm">{s.label}</span><span className="ct">{(sev[s.key] || 0).toLocaleString()}</span></div>)}
                </div>
              </div>
            </div>
          </div>
          {/* top repos */}
          <div className="card rv" style={{ animationDelay: ".24s" }}>
            <div className="ch"><div><h3>Top repositories at risk</h3><p>Ranked by open findings</p></div></div>
            <div className="cb">
              {topRepos.length ? topRepos.map((r) => {
                const c = r.count || 0;
                const tone = c >= 10 ? "var(--crit)" : c >= 5 ? "var(--high)" : c >= 2 ? "var(--med)" : "var(--low)";
                const bg = c >= 10 ? "rgba(225,29,72,.12)" : c >= 5 ? "rgba(249,115,22,.14)" : c >= 2 ? "rgba(234,179,8,.16)" : "rgba(59,130,246,.12)";
                return (
                  <div key={r.name} className="repo">
                    <span className="av" style={{ background: monoColor(r.name) }}>{monoChar(r.name)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}><div className="nm">{r.name}</div><div className="track"><i data-w={(c / maxRepo) * 100} style={{ background: tone }} /></div></div>
                    <span className="rk" style={{ background: bg, color: tone }}>{c}</span>
                  </div>
                );
              }) : <p style={{ textAlign: "center", color: "var(--muted)", fontSize: 13, padding: "18px 0" }}>No open bugs 🎉</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
