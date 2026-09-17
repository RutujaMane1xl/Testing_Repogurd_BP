import { useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { Icon } from "./icons.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// Colours map to the dashboard's (.dpx) CSS variables so the ticker matches the
// surrounding theme in light + dark mode.
const TONE = { ok: "var(--ok)", warn: "var(--high)", crit: "var(--crit)", brand: "var(--brand)" };

const buildItems = (d) => [
  { icon: "scan", label: "Total scans", value: (d.totalScans ?? 0).toLocaleString() },
  { icon: "check", label: "Success rate", value: `${d.successRate ?? 0}%`, tone: "ok" },
  { icon: "x", label: "Failed", value: (d.failed ?? 0).toLocaleString(), tone: "warn" },
  { icon: "bug", label: "Open findings", value: (d.openBugs ?? 0).toLocaleString() },
  { icon: "alert", label: "Critical open", value: (d.criticalOpen ?? 0).toLocaleString(), tone: "crit" },
  { icon: "repo", label: "Repositories", value: (d.repositories ?? 0).toLocaleString() },
  { icon: "refresh", label: "Active scans", value: (d.activeScans ?? 0).toLocaleString(), tone: "brand" },
  { icon: "calendar", label: "Last scan", value: d.lastScanAt ? relativeTime(d.lastScanAt) : "—" },
];

const CSS = `
.lvtk{display:flex;align-items:stretch;background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-bottom:16px;box-shadow:var(--shadow)}
.lvtk-live{display:flex;align-items:center;gap:7px;padding:0 14px;background:rgba(225,29,72,.10);border-right:1px solid var(--line);font:700 12px/1 inherit;letter-spacing:.04em;color:var(--crit);flex-shrink:0}
.lvtk-dot{width:8px;height:8px;border-radius:50%;background:var(--crit);animation:lvtkPulse 1.4s ease-in-out infinite}
.lvtk-wrap{overflow:hidden;flex:1}
.lvtk-track{display:inline-flex;align-items:center;white-space:nowrap;animation:lvtkScroll 34s linear infinite}
.lvtk:hover .lvtk-track{animation-play-state:paused}
.lvtk-chip{display:inline-flex;align-items:center;gap:7px;padding:0 18px;height:44px}
.lvtk-lbl{font-size:12.5px;color:var(--dim)}
.lvtk-val{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}
.lvtk-sep{width:4px;height:4px;border-radius:50%;background:var(--line2);margin-left:14px}
.lvtk-meta{display:flex;align-items:center;gap:6px;padding:0 12px;border-left:1px solid var(--line);color:var(--muted);font-size:11.5px;flex-shrink:0}
@keyframes lvtkScroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes lvtkPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.7)}}
@media(prefers-reduced-motion:reduce){.lvtk-track{animation:none}}
`;

// Auto-scrolling live-update ticker for the organization dashboard. Polls the
// lightweight /dashboard/live counters (org-scoped, and narrowed to the
// dashboard's selected project) every 15s.
export default function LiveTicker({ orgParam, project = "", repository = "" }) {
  const [d, setD] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => api.get("/dashboard/live" + qs({ organization: orgParam, project: project || undefined, repository: repository || undefined })).then((r) => { if (alive) setD(r); }).catch(() => {});
    load();
    const id = setInterval(load, 15000);
    return () => { alive = false; clearInterval(id); };
  }, [orgParam, project, repository]);

  if (!d) return null;
  const items = buildItems(d);
  const chips = (prefix) => items.map((it, i) => (
    <span className="lvtk-chip" key={prefix + i}>
      <span style={{ display: "inline-flex", color: TONE[it.tone] || "var(--dim)" }}><Icon name={it.icon} className="w-4 h-4" /></span>
      <span className="lvtk-lbl">{it.label}</span>
      <span className="lvtk-val" style={{ color: TONE[it.tone] || "var(--ink)" }}>{it.value}</span>
      <span className="lvtk-sep" aria-hidden="true" />
    </span>
  ));

  return (
    <div className="lvtk rv" style={{ animationDelay: ".04s" }} aria-label="Live organization metrics">
      <style>{CSS}</style>
      <div className="lvtk-live"><span className="lvtk-dot" /> LIVE</div>
      <div className="lvtk-wrap"><div className="lvtk-track">{chips("a")}{chips("b")}</div></div>
      <div className="lvtk-meta"><Icon name="refresh" className="w-3.5 h-3.5" /> 15s</div>
    </div>
  );
}
