import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { Spinner } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const KPIS = [
  { key: "projects", label: "Projects", icon: "projects", fg: "var(--brand)", bg: "rgba(22,163,74,.12)" },
  { key: "repositories", label: "Repositories", icon: "repo", fg: "var(--teal)", bg: "rgba(13,148,136,.12)" },
  { key: "activeSchedules", label: "Active Schedules", icon: "schedule", fg: "var(--indigo)", bg: "rgba(99,102,241,.12)" },
  { key: "runningScans", label: "Running Scans", icon: "scan", fg: "var(--med)", bg: "rgba(234,179,8,.14)" },
  { key: "openBugs", label: "Open Bugs", icon: "bug", fg: "var(--high)", bg: "rgba(249,115,22,.14)", delta: "openBugs" },
  { key: "criticalBugs", label: "Critical Bugs", icon: "alert", fg: "var(--crit)", bg: "rgba(225,29,72,.12)", delta: "criticalBugs" },
];
const SEV = [
  { key: "critical", label: "Critical", color: "var(--crit)" },
  { key: "high", label: "High", color: "var(--high)" },
  { key: "medium", label: "Medium", color: "var(--med)" },
  { key: "low", label: "Low", color: "var(--low)" },
];
const MONO = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#e11d48"];
const monoColor = (n = "") => MONO[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % MONO.length];
const monoChar = (n = "?") => { const p = n.split(/[-_ ]/).filter(Boolean); return ((p[1] || p[0] || "?")[0] || "?").toUpperCase(); };
const findTone = (f) => (f === 0 ? "var(--brand)" : f >= 10 ? "var(--crit)" : "var(--med)");

const CSS = `
.dpx{--surface:#fff;--surface2:#f6f8fb;--line:#e9ecf2;--line2:#dde1ea;--ink:#0e1320;--dim:#48505f;--muted:#8b93a3;--brand:#16a34a;--brand2:#0ea5e9;--crit:#e11d48;--high:#f97316;--med:#eab308;--low:#3b82f6;--indigo:#6366f1;--teal:#0d9488;--glass:rgba(255,255,255,.72);--shadow:0 1px 2px rgba(16,24,40,.04),0 12px 28px -14px rgba(20,30,60,.18);--shadow-lg:0 1px 2px rgba(16,24,40,.05),0 30px 60px -24px rgba(20,30,60,.28);--rad:20px}
html[data-theme="dark"] .dpx{--surface:#121419;--surface2:#171a21;--line:#20242c;--line2:#2a2f39;--ink:#eef1f6;--dim:#9aa2b1;--muted:#697080;--brand:#3ecf8e;--crit:#fb7185;--high:#fb923c;--med:#fde047;--low:#60a5fa;--indigo:#818cf8;--teal:#2dd4bf;--glass:rgba(22,25,32,.7);--shadow:0 1px 2px rgba(0,0,0,.5),0 16px 36px -16px rgba(0,0,0,.7);--shadow-lg:0 1px 2px rgba(0,0,0,.6),0 36px 70px -24px rgba(0,0,0,.8)}
.dpx{color:var(--ink)}
@keyframes dpxUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes dpxFloat{0%,100%{transform:translate(0,0)}50%{transform:translate(14px,-18px)}}
@keyframes dpxFloat2{0%,100%{transform:translate(0,0)}50%{transform:translate(-20px,12px)}}
@keyframes dpxShim{0%{background-position:-200% 0}100%{background-position:200% 0}}
.dpx .rv{opacity:0;animation:dpxUp .6s cubic-bezier(.21,.7,.3,1) forwards}
.dpx .h1{font-size:24px;font-weight:800;letter-spacing:-.02em;margin:0 0 2px}
.dpx .sub{color:var(--dim);font-size:13.5px;margin:0 0 20px}
.dpx .hero{position:relative;overflow:hidden;border-radius:var(--rad);padding:24px 28px;margin-bottom:18px;color:#fff;background:linear-gradient(115deg,#15a34a 0%,#0ea5e9 100%);box-shadow:var(--shadow-lg);display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap}
.dpx .hero::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 20%,rgba(255,255,255,.14) 50%,transparent 80%);background-size:200% 100%;animation:dpxShim 6s linear infinite;pointer-events:none}
.dpx .orb{position:absolute;border-radius:50%;filter:blur(34px);pointer-events:none}
.dpx .orb.a{width:200px;height:200px;background:#fff;top:-70px;right:120px;opacity:.18;animation:dpxFloat 9s ease-in-out infinite}
.dpx .orb.b{width:160px;height:160px;background:#a7f3d0;bottom:-80px;left:30%;opacity:.25;animation:dpxFloat2 11s ease-in-out infinite}
.dpx .hero .l{position:relative;z-index:1}
.dpx .hero .l .badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;background:rgba(255,255,255,.2);border:1px solid rgba(255,255,255,.3);border-radius:999px;padding:3px 10px;margin-bottom:8px}
.dpx .hero .l h2{margin:0;font-size:19px;font-weight:800;letter-spacing:-.01em}
.dpx .hero .l p{margin:3px 0 0;font-size:13px;opacity:.92}
.dpx .hero .score{position:relative;z-index:1;display:flex;align-items:center;gap:16px}
.dpx .ring{width:78px;height:78px;transform:rotate(-90deg)}
.dpx .ring .bg{stroke:rgba(255,255,255,.25)}.dpx .ring .fg{stroke:#fff;stroke-linecap:round;transition:stroke-dasharray 1.4s cubic-bezier(.2,.7,.2,1)}
.dpx .score .v{font-size:30px;font-weight:900;line-height:1;letter-spacing:-.02em}.dpx .score .t{font-size:12px;opacity:.9}
.dpx .kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:14px;margin-bottom:18px}
@media(max-width:920px){.dpx .kpis{grid-template-columns:repeat(3,1fr)}}@media(max-width:560px){.dpx .kpis{grid-template-columns:repeat(2,1fr)}}
.dpx .kpi{position:relative;overflow:hidden;background:var(--glass);backdrop-filter:blur(8px);border:1px solid var(--line);border-radius:16px;padding:15px;box-shadow:var(--shadow);transition:transform .25s cubic-bezier(.2,.7,.2,1),box-shadow .25s,border-color .25s}
.dpx .kpi:hover{transform:translateY(-4px);box-shadow:var(--shadow-lg);border-color:var(--line2)}
.dpx .kpi::before{content:"";position:absolute;left:0;top:0;height:100%;width:3px;background:var(--accent,var(--brand));opacity:0;transition:opacity .25s}
.dpx .kpi:hover::before{opacity:1}
.dpx .kpi .ic{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;margin-bottom:11px;transition:transform .25s}
.dpx .kpi:hover .ic{transform:scale(1.08) rotate(-4deg)}
.dpx .kpi .v{font-size:26px;font-weight:900;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.dpx .kpi .l{font-size:11.5px;color:var(--muted);margin-top:4px}
.dpx .kpi .d{position:absolute;top:14px;right:14px;font-size:10.5px;font-weight:800;border-radius:999px;padding:1px 7px;background:rgba(225,29,72,.12);color:var(--crit)}
.dpx .ico{width:19px;height:19px}
.dpx .grid2{display:grid;grid-template-columns:1.55fr 1fr;gap:16px;margin-bottom:16px;align-items:start}
.dpx .grid2b{display:grid;grid-template-columns:1fr 1.55fr;gap:16px;align-items:start}
@media(max-width:880px){.dpx .grid2,.dpx .grid2b{grid-template-columns:1fr}}
.dpx .panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--rad);padding:18px 20px;box-shadow:var(--shadow);transition:box-shadow .25s}
.dpx .panel:hover{box-shadow:var(--shadow-lg)}
.dpx .panel h3{margin:0 0 2px;font-size:14.5px;font-weight:800;letter-spacing:-.01em}
.dpx .panel .ph{font-size:12px;color:var(--muted);margin:0 0 16px}
.dpx .bars{display:flex;align-items:flex-end;gap:11px;height:150px;padding-top:22px}
.dpx .bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:7px;height:100%;justify-content:flex-end}
.dpx .bar .col{width:100%;max-width:36px;border-radius:8px 8px 3px 3px;background:linear-gradient(var(--brand),#0d8a3f);position:relative;height:0;transition:height 1s cubic-bezier(.2,.7,.2,1);box-shadow:0 6px 14px -6px rgba(22,163,74,.5)}
.dpx .bar:hover .col{filter:brightness(1.08)}
.dpx .bar .col span{position:absolute;top:-19px;left:50%;transform:translateX(-50%);font-size:10.5px;font-weight:800;color:var(--dim);opacity:0;transition:opacity .4s .6s}
.dpx .bars.go .bar .col span{opacity:1}
.dpx .bar .lb{font-size:10px;color:var(--muted)}
.dpx .donut-wrap{display:flex;align-items:center;gap:22px}
.dpx .donut{position:relative;width:158px;height:158px;flex:0 0 auto}
.dpx .donut .seg{transition:stroke-dasharray 1.1s cubic-bezier(.2,.7,.2,1)}
.dpx .donut .ctr{position:absolute;inset:0;display:grid;place-items:center;text-align:center}
.dpx .donut .ctr .n{font-size:30px;font-weight:900;letter-spacing:-.02em}.dpx .donut .ctr .t{font-size:11px;color:var(--muted)}
.dpx .legend{flex:1;display:flex;flex-direction:column;gap:11px}
.dpx .lg{display:flex;align-items:center;gap:10px;font-size:13px;padding:3px 6px;border-radius:8px;transition:background .2s}
.dpx .lg:hover{background:var(--surface2)}
.dpx .lg .sw{width:11px;height:11px;border-radius:4px}.dpx .lg .nm{flex:1;color:var(--dim)}.dpx .lg .ct{font-weight:800;font-variant-numeric:tabular-nums}
.dpx .repo{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
.dpx .repo:last-child{border-bottom:0}
.dpx .repo .mono{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;color:#fff;font-weight:800;font-size:12px;flex:0 0 auto;box-shadow:0 4px 10px -4px rgba(0,0,0,.3)}
.dpx .repo .bd{flex:1;min-width:0}.dpx .repo .nm{font-weight:700;font-size:13px}
.dpx .repo .track{height:7px;border-radius:5px;background:var(--surface2);margin-top:5px;overflow:hidden}
.dpx .repo .track i{display:block;height:100%;border-radius:5px;width:0;transition:width 1.1s cubic-bezier(.2,.7,.2,1)}
.dpx .repo .ct{font-weight:800;font-size:13px;font-variant-numeric:tabular-nums}
.dpx table{width:100%;border-collapse:collapse}
.dpx thead th{text-align:left;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);font-weight:700;padding:11px 14px;border-bottom:1px solid var(--line)}
.dpx tbody td{padding:11px 14px;border-bottom:1px solid var(--line);font-size:13px}.dpx tbody tr:last-child td{border-bottom:0}
.dpx tbody tr{transition:background .15s;cursor:pointer}.dpx tbody tr:hover{background:var(--surface2)}
.dpx .rmono{width:27px;height:27px;border-radius:8px;display:inline-grid;place-items:center;color:#fff;font-weight:800;font-size:10px;margin-right:9px;vertical-align:middle}
.dpx .chip{display:inline-flex;align-items:center;font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 10px;border:1px solid var(--line2);color:var(--dim)}
.dpx .chip.all{background:rgba(22,163,74,.12);color:var(--brand);border-color:transparent}
.dpx .stt{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--brand)}.dpx .stt .d{width:6px;height:6px;border-radius:50%;background:var(--brand);box-shadow:0 0 0 3px rgba(22,163,74,.18)}
.dpx .find{font-weight:800;font-variant-numeric:tabular-nums}.dpx .when{color:var(--muted);font-size:12px}
@media(prefers-reduced-motion:reduce){.dpx .rv{animation:none;opacity:1}.dpx .ring .fg,.dpx .bar .col,.dpx .donut .seg,.dpx .repo .track i{transition:none}.dpx .hero::after,.dpx .orb,.dpx .kpi,.dpx .kpi .ic{animation:none}.dpx .kpi:hover{transform:none}}
`;

export default function Dashboard() {
  const [data, setData] = useState(null);
  const navigate = useNavigate();
  const rootRef = useRef(null);

  useEffect(() => {
    api.get("/dashboard").then(setData).catch(() => setData({ stats: {}, recentScans: [], bugsBySeverity: {}, topRepos: [], deltas: {} }));
  }, []);

  const stats = data?.stats || {};
  const sev = data?.bugsBySeverity || {};
  const open = stats.openBugs || 0;
  const risk = open ? Math.round((((sev.critical || 0) * 4 + (sev.high || 0) * 3 + (sev.medium || 0) * 2 + (sev.low || 0) * 1) / open / 4) * 100) : 0;
  const barScans = (data?.recentScans || []).slice().reverse();
  const maxF = Math.max(1, ...barScans.map((s) => s.findingsCount || 0));
  const topRepos = data?.topRepos || [];
  const maxRepo = Math.max(1, ...topRepos.map((r) => r.count || 0));
  const sevTotal = SEV.reduce((a, s) => a + (sev[s.key] || 0), 0);

  // Drive all the motion once data has rendered.
  useEffect(() => {
    if (!data || !rootRef.current) return;
    const root = rootRef.current;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    root.querySelectorAll(".dpx-cu").forEach((el) => {
      const to = +el.dataset.to || 0;
      if (reduce || !to) { el.textContent = to.toLocaleString(); return; }
      const dur = 1100, start = performance.now();
      const tick = (now) => { const p = Math.min(1, (now - start) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString(); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });

    const run = () => {
      const ring = root.querySelector("[data-ring]");
      if (ring) ring.setAttribute("stroke-dasharray", `${risk} 100`);
      root.querySelector(".bars")?.classList.add("go");
      root.querySelectorAll(".bar .col").forEach((c, i) => setTimeout(() => { c.style.height = c.dataset.h + "%"; }, reduce ? 0 : i * 70));
      let off = 0;
      root.querySelectorAll(".donut .seg").forEach((s, i) => {
        const len = sevTotal ? ((sev[SEV[i].key] || 0) / sevTotal) * 100 : 0;
        const o = off; off += len;
        setTimeout(() => { s.setAttribute("stroke-dasharray", `${len} ${100 - len}`); s.setAttribute("stroke-dashoffset", -o); }, reduce ? 0 : 300 + i * 120);
      });
      root.querySelectorAll(".repo .track i").forEach((b, i) => setTimeout(() => { b.style.width = b.dataset.w + "%"; }, reduce ? 0 : 400 + i * 120));
    };
    const id = requestAnimationFrame(() => setTimeout(run, 80));
    return () => cancelAnimationFrame(id);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const scope = (s) => (Array.isArray(s.categories) && s.categories.length ? `${s.categories.length} categories` : "All categories");

  return (
    <div className="dpx" ref={rootRef}>
      <style>{CSS}</style>

      <h1 className="h1 rv" style={{ animationDelay: ".02s" }}>Dashboard</h1>
      <p className="sub rv" style={{ animationDelay: ".05s" }}>Platform overview and recent activity.</p>

      {/* hero */}
      <div className="hero rv" style={{ animationDelay: ".08s" }}>
        <span className="orb a" /><span className="orb b" />
        <div className="l">
          <span className="badge">● Live</span>
          <h2>Security posture</h2>
          <p>{open.toLocaleString()} open findings across {stats.repositories ?? 0} repositories · {sev.critical || 0} critical need attention</p>
        </div>
        <div className="score">
          <svg className="ring" viewBox="0 0 36 36">
            <circle className="bg" cx="18" cy="18" r="15.9" fill="none" strokeWidth="3.2" />
            <circle className="fg" data-ring cx="18" cy="18" r="15.9" fill="none" strokeWidth="3.2" strokeDasharray="0 100" />
          </svg>
          <div><div className="t">Risk score</div><div className="v"><span className="dpx-cu" data-to={risk}>0</span><span style={{ fontSize: 14, opacity: .8 }}>/100</span></div></div>
        </div>
      </div>

      {/* KPI cards */}
      <div className="kpis">
        {KPIS.map((c, i) => {
          const d = c.delta ? data.deltas?.[c.delta] : 0;
          return (
            <div key={c.key} className="kpi rv" style={{ animationDelay: `${.12 + i * .05}s`, "--accent": c.fg }}>
              {d > 0 && <span className="d">+{d}</span>}
              <div className="ic" style={{ background: c.bg, color: c.fg }}><Icon name={c.icon} className="ico" /></div>
              <div className="v"><span className="dpx-cu" data-to={stats[c.key] ?? 0}>0</span></div>
              <div className="l">{c.label}</div>
            </div>
          );
        })}
      </div>

      {/* findings + donut */}
      <div className="grid2">
        <div className="panel rv" style={{ animationDelay: ".3s" }}>
          <h3>Recent scan findings</h3>
          <p className="ph">Findings produced by the last {barScans.length || 8} scans</p>
          {barScans.length ? (
            <div className="bars">
              {barScans.map((s) => (
                <div key={s._id} className="bar" title={`${s.repository?.name || ""} · ${s.findingsCount || 0} findings`}>
                  <div className="col" data-h={Math.max(4, ((s.findingsCount || 0) / maxF) * 100)}><span>{s.findingsCount || 0}</span></div>
                  <div className="lb">{new Date(s.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted py-8 text-center">No scans yet.</p>}
        </div>

        <div className="panel rv" style={{ animationDelay: ".36s" }}>
          <h3>Open bugs by severity</h3>
          <p className="ph">{open.toLocaleString()} open findings</p>
          <div className="donut-wrap">
            <div className="donut">
              <svg viewBox="0 0 36 36" style={{ width: "100%", height: "100%" }}>
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(148,163,184,.2)" strokeWidth="4" />
                {SEV.map((s) => <circle key={s.key} className="seg" cx="18" cy="18" r="15.9" fill="none" stroke={s.color} strokeWidth="4" strokeDasharray="0 100" transform="rotate(-90 18 18)" />)}
              </svg>
              <div className="ctr"><div><div className="n"><span className="dpx-cu" data-to={open}>0</span></div><div className="t">open</div></div></div>
            </div>
            <div className="legend">
              {SEV.map((s) => (
                <div key={s.key} className="lg"><span className="sw" style={{ background: s.color }} /><span className="nm">{s.label}</span><span className="ct">{(sev[s.key] || 0).toLocaleString()}</span></div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* top repos + recent scans */}
      <div className="grid2b">
        <div className="panel rv" style={{ animationDelay: ".42s" }}>
          <h3>Top repositories by open bugs</h3>
          <p className="ph">Where to focus first</p>
          {topRepos.length ? topRepos.map((r) => (
            <div key={r.name} className="repo">
              <span className="mono" style={{ background: monoColor(r.name) }}>{monoChar(r.name)}</span>
              <div className="bd"><div className="nm">{r.name}</div><div className="track"><i data-w={(r.count / maxRepo) * 100} style={{ background: monoColor(r.name) }} /></div></div>
              <span className="ct">{r.count}</span>
            </div>
          )) : <p className="text-sm text-muted py-6 text-center">No open bugs 🎉</p>}
        </div>

        <div className="panel rv" style={{ animationDelay: ".48s", padding: "18px 0 6px" }}>
          <div style={{ padding: "0 20px" }}>
            <h3>Recent scans</h3>
            <p className="ph">Latest manual &amp; scheduled runs</p>
          </div>
          {barScans.length ? (
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead><tr><th>Repository</th><th>Scope</th><th>Findings</th><th>Status</th><th>When</th></tr></thead>
                <tbody>
                  {(data.recentScans || []).slice(0, 6).map((s) => {
                    const name = s.repository?.name || "—";
                    const f = s.findingsCount || 0;
                    const all = !(Array.isArray(s.categories) && s.categories.length);
                    return (
                      <tr key={s._id} onClick={() => navigate("/scans")}>
                        <td><span className="rmono" style={{ background: monoColor(name) }}>{monoChar(name)}</span><b>{name}</b></td>
                        <td><span className={`chip ${all ? "all" : ""}`}>{scope(s)}</span></td>
                        <td><span className="find" style={{ color: findTone(f) }}>{f.toLocaleString()}</span></td>
                        <td><span className="stt"><span className="d" />{s.status}</span></td>
                        <td><span className="when" title={new Date(s.createdAt).toLocaleString()}>{relativeTime(s.createdAt)}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted py-8 text-center">No scans yet.</p>}
        </div>
      </div>
    </div>
  );
}
