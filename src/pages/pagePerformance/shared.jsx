import { useEffect, useRef, useState } from "react";
import { Badge } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";

// Page Performance — shared formatting, status colours and the two small
// charts the tabs draw (an SVG line chart and contribution bars).

export const STATUS = {
  healthy: { label: "Healthy", tone: "green", color: "rgb(var(--c-ok))" },
  warning: { label: "Warning", tone: "yellow", color: "rgb(var(--c-warn))" },
  slow: { label: "Slow", tone: "orange", color: "#ea580c" },
  critical: { label: "Critical", tone: "red", color: "rgb(var(--c-danger))" },
};
export const SEVERITY_LABEL = { warning: "Warning", slow: "Slow", critical: "Critical" };

// What the figures mean — shown as hover tooltips on column headers and tiles.
export const METRIC_HELP = {
  avg: "Average loading time of all page loads in the period — the typical experience.",
  p50: "Half of the page loads were faster than this (the median).",
  p75: "75 % of the page loads were faster than this.",
  p95: "95 % of the page loads were faster than this; only the slowest 5 % were slower — the slow experience one user in twenty gets. Status and alerts use P95.",
  p99: "99 % of the page loads were faster than this; only the slowest 1 % were slower — the very worst case.",
  loads: "How many times pages were opened in the period (full loads and in-app navigations).",
  users: "Distinct users, hashed per day — never identified.",
  errorRate: "Share of page loads in which at least one API request failed.",
};
/** A column header with a hover definition. */
export const Help = ({ text, children }) => <span title={text} className="cursor-help underline decoration-dotted decoration-muted underline-offset-2">{children}</span>;
export const INCIDENT_STATUS = { open: ["Open", "red"], investigating: ["Investigating", "yellow"], resolved: ["Resolved", "green"], closed: ["Closed", "slate"], false_positive: ["False Positive", "slate"] };
export const ALERT_TYPE = { critical: ["Critical", "red"], slow: ["Slow", "orange"], warning: ["Warning", "yellow"], escalation: ["Escalation", "red"], recovery: ["Recovery", "green"], suppressed: ["Suppressed", "slate"] };

export function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.healthy;
  if (s.tone === "orange") return <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold" style={{ background: "rgba(234, 88, 12, .14)", color: "#ea580c" }}>{s.label}</span>;
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function ToneBadge({ pair }) {
  const [label, tone] = pair || ["—", "slate"];
  if (tone === "orange") return <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold" style={{ background: "rgba(234, 88, 12, .14)", color: "#ea580c" }}>{label}</span>;
  return <Badge tone={tone}>{label}</Badge>;
}

/** milliseconds → "1.6 s" / "820 ms" */
export const fmtS = (ms) => (ms == null || !Number.isFinite(Number(ms)) ? "—" : Number(ms) >= 1000 ? `${(Number(ms) / 1000).toFixed(1)} s` : `${Math.round(Number(ms))} ms`);
/** seconds → "4.0 s" */
export const fmtSec = (s) => (s == null || !Number.isFinite(Number(s)) ? "—" : `${Number(s).toFixed(1)} s`);
export const fmtN = (n) => (n == null ? "—" : Number(n).toLocaleString("en-GB"));
export const fmtPct = (n) => (n == null ? "—" : `${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 1 })} %`);
/** DD/MM/YYYY hh:mm AM/PM */
export const fmtDT = (d) => {
  if (!d) return "—";
  const x = new Date(d);
  const date = x.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  const time = x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();
  return `${date} ${time}`;
};
export const fmtTime = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();
export const fmtDuration = (ms) => { const m = Math.max(0, Math.round((ms || 0) / 60000)); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
export const incNo = (n) => `INC-${String(n || 0).padStart(4, "0")}`;
/** "just now" / "12 min ago" / "3 h ago" / "2 d ago" */
export const ago = (d) => {
  if (!d) return "—";
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

/** A change against the compare period, coloured by whether up is good. */
export function Delta({ now, before, goodWhenDown = true, unit = "ms" }) {
  if (now == null || before == null || !before) return <span className="text-[11px] text-muted">no earlier data</span>;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return <span className="text-[11px] text-muted">unchanged</span>;
  const good = goodWhenDown ? pct < 0 : pct > 0;
  return <span className={`text-[11px] font-semibold ${good ? "text-ok" : "text-danger"}`}>{pct > 0 ? "▲" : "▼"} {Math.abs(pct)} % <span className="font-normal text-muted">vs {unit === "ms" ? fmtS(before) : fmtN(before)}</span></span>;
}

/**
 * Big-number tile: an icon in a tinted square, the label, the figure and a
 * sub-line (a delta, a threshold, a count). `tone` colours the icon and the
 * figure by status; clickable when `onClick` is given.
 */
const TONE_BG = { healthy: "bg-ok/15 text-ok", warning: "bg-warn/15 text-warn", slow: "text-[#ea580c]", critical: "bg-danger/15 text-danger", brand: "bg-brand/15 text-brand", slate: "bg-surface2 text-dim" };
export function Tile({ label, value, sub, tone, onClick, title, icon }) {
  const color = tone && STATUS[tone] ? STATUS[tone].color : undefined;
  const iconCls = TONE_BG[tone] || TONE_BG.brand;
  return (
    <div onClick={onClick} title={title} className={`card card-pad relative overflow-hidden ${onClick ? "card-hover cursor-pointer" : ""}`}>
      {color && <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: color, opacity: .8 }} />}
      <div className="flex items-center gap-2.5">
        <span className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 ${iconCls}`} style={tone === "slow" ? { background: "rgba(234,88,12,.15)" } : undefined}><Icon name={icon || "activity"} className="w-4 h-4" /></span>
        <p className="text-xs text-dim leading-tight">{label}</p>
      </div>
      <p className="text-[26px] font-bold leading-none mt-3 font-display tabular-nums tracking-tight" style={color ? { color } : undefined}>{value}</p>
      {sub && <div className="text-[11px] text-muted mt-2 leading-snug">{sub}</div>}
    </div>
  );
}

/**
 * Line chart: `series` = [{ key, label, color, values: [{ at, v }] }], optional
 * bars ([{ at, v }]) on a secondary axis, horizontal threshold lines, vertical
 * markers (backend restarts) and a highlighted band. Values in ms, drawn in
 * seconds. Drawn at the container's real pixel width (a ResizeObserver), so
 * text stays 10–11 px on any screen; hovering shows the nearest bucket.
 */
export function LineChart({ series = [], bars = [], lines = [], markers = [], band = null, bucket = "hour", height = 240, timezone }) {
  const ref = useRef(null);
  const [W, setW] = useState(720);
  const [hover, setHover] = useState(null); // index into xs
  useEffect(() => {
    const el = ref.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => { const w = Math.floor(entries[0].contentRect.width); if (w > 0) setW(Math.max(320, w)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height, L = 48, R = 14, T = 16, B = 30;
  const all = series.flatMap((s) => s.values.map((p) => p.v)).filter((v) => v != null).concat(lines.map((l) => l.v * 1000));
  const maxV = Math.max(1000, ...all) * 1.15;
  const xs = [...new Set(series.flatMap((s) => s.values.map((p) => +new Date(p.at))).concat(bars.map((b) => +new Date(b.at))))].sort((a, b) => a - b);
  if (!xs.length) return <div ref={ref} className="h-40 grid place-items-center text-sm text-muted">No page loads in this period yet.</div>;
  const minX = xs[0], maxX = xs[xs.length - 1] === xs[0] ? xs[0] + 1 : xs[xs.length - 1];
  const x = (t) => L + ((t - minX) / (maxX - minX)) * (W - L - R);
  const y = (v) => T + (1 - v / maxV) * (H - T - B);
  const maxBar = Math.max(1, ...bars.map((b) => b.v));
  const slot = xs.length > 1 ? Math.max(6, Math.min(28, ((W - L - R) / (xs.length - 1)) * 0.6)) : 24;
  const ticks = 4;
  const fmtX = (t) => bucket === "hour" ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: timezone }).toUpperCase() : new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: timezone });
  const every = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor((W - L - R) / 90))));
  const labelXs = xs.filter((_, i) => i % every === 0);
  const path = (vals) => vals.filter((p) => p.v != null).map((p, i) => `${i ? "L" : "M"}${x(+new Date(p.at)).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const area = (vals) => { const pts = vals.filter((p) => p.v != null); if (pts.length < 2) return ""; return `M${x(+new Date(pts[0].at)).toFixed(1)} ${y(0)} ` + pts.map((p) => `L${x(+new Date(p.at)).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ") + ` L${x(+new Date(pts[pts.length - 1].at)).toFixed(1)} ${y(0)} Z`; };
  // restarts closer than 10 minutes are one marker; labels only when they have room
  const marks = [...markers].map((m) => +new Date(m.at)).sort((a, b) => a - b).filter((t, i, arr) => i === 0 || t - arr[i - 1] > 10 * 60000).filter((t) => t >= minX && t <= maxX);
  const first = series[0];
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0, bd = Infinity;
    xs.forEach((t, i) => { const d = Math.abs(x(t) - px); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };
  const hx = hover != null ? xs[hover] : null;
  const valueAt = (s, t) => { const p = s.values.find((q) => +new Date(q.at) === t); return p ? p.v : null; };
  const barAt = (t) => { const b = bars.find((q) => +new Date(q.at) === t); return b ? b.v : null; };
  return (
    <div ref={ref} className="relative w-full select-none">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <defs><linearGradient id="ppArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={first?.color || "rgb(var(--c-accent))"} stopOpacity=".22" /><stop offset="1" stopColor={first?.color || "rgb(var(--c-accent))"} stopOpacity="0" /></linearGradient></defs>
        {band && <rect x={x(Math.max(minX, +new Date(band.from)))} y={T} width={Math.max(2, x(Math.min(maxX, +new Date(band.to))) - x(Math.max(minX, +new Date(band.from))))} height={H - T - B} fill="rgb(var(--c-danger))" opacity=".07" />}
        {[...Array(ticks + 1)].map((_, i) => { const v = (maxV / ticks) * i; return (
          <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="rgb(var(--c-line))" /><text x={L - 8} y={y(v) + 3.5} fontSize="10.5" textAnchor="end" fill="rgb(var(--c-muted))">{(v / 1000).toFixed(v >= 10000 ? 0 : 1)} s</text></g>
        ); })}
        {bars.map((b, i) => <rect key={i} x={x(+new Date(b.at)) - slot / 2} y={H - B - (b.v / maxBar) * (H - T - B) * 0.5} width={slot} height={(b.v / maxBar) * (H - T - B) * 0.5} rx="2" fill="rgb(var(--c-accent))" opacity=".14" />)}
        {lines.map((l) => <g key={l.label}><line x1={L} x2={W - R} y1={y(l.v * 1000)} y2={y(l.v * 1000)} stroke={l.color} strokeDasharray="5 4" strokeWidth="1" /><text x={W - R} y={y(l.v * 1000) - 4} fontSize="10.5" fontWeight="600" textAnchor="end" fill={l.color}>{l.label}</text></g>)}
        {marks.map((t, i) => <g key={i}><line x1={x(t)} x2={x(t)} y1={T} y2={H - B} stroke="rgb(var(--c-muted))" strokeDasharray="2 3" opacity=".7" /><polygon points={`${x(t) - 4},${T} ${x(t) + 4},${T} ${x(t)},${T + 6}`} fill="rgb(var(--c-muted))" />{marks.length <= 4 && <text x={x(t) + 5} y={T + 12} fontSize="10" fill="rgb(var(--c-muted))">restart {fmtX(t)}</text>}</g>)}
        {first && <path d={area(first.values)} fill="url(#ppArea)" />}
        {series.map((s) => <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.key === "p95" ? 2.4 : 1.8} strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map((s) => s.values.filter((p) => p.v != null).map((p, i) => <circle key={s.key + i} cx={x(+new Date(p.at))} cy={y(p.v)} r={hx === +new Date(p.at) ? 4 : 2.4} fill={s.color} stroke="rgb(var(--c-surface))" strokeWidth="1.5" />))}
        {hx != null && <line x1={x(hx)} x2={x(hx)} y1={T} y2={H - B} stroke="rgb(var(--c-ink))" opacity=".25" />}
        {labelXs.map((t) => <text key={t} x={x(t)} y={H - 9} fontSize="10.5" textAnchor="middle" fill="rgb(var(--c-muted))">{fmtX(t)}</text>)}
      </svg>
      {hx != null && (
        <div className="pointer-events-none absolute top-2 rounded-lg border border-line bg-surface/95 backdrop-blur px-3 py-2 text-[11.5px] shadow-pop" style={{ left: `min(max(${x(hx)}px, 8px), calc(100% - 180px))` }}>
          <p className="font-semibold text-ink mb-1">{fmtX(hx)}</p>
          {series.map((s) => <p key={s.key} className="flex justify-between gap-4"><span className="text-dim"><i className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: s.color }} />{s.label}</span><span className="tabular-nums text-ink">{fmtS(valueAt(s, hx))}</span></p>)}
          {bars.length > 0 && <p className="flex justify-between gap-4"><span className="text-dim">Page loads</span><span className="tabular-nums text-ink">{fmtN(barAt(hx))}</span></p>}
        </div>
      )}
    </div>
  );
}

export function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-2 mt-3">
      {items.map((it) => <span key={it.label} className="inline-flex items-center gap-1.5 text-[11px] text-dim bg-surface2 border border-line rounded-full px-2.5 py-0.5"><i className="inline-block w-3 rounded-sm" style={{ background: it.color, opacity: it.opacity || 1, height: it.bar ? 8 : 3 }} />{it.label}</span>)}
    </div>
  );
}

/** Horizontal bars: rows = [{ label, value (ms or count), share, color, right }] */
export function Bars({ rows, fmt = fmtS }) {
  const max = Math.max(1, ...rows.map((r) => r.value || 0));
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => (
        <div key={i} className="grid items-center gap-3 text-[12.5px]" style={{ gridTemplateColumns: "minmax(0,140px) 1fr 64px 44px" }}>
          <span className="truncate text-dim" title={r.label}>{r.label}</span>
          <div className="h-2 rounded-full bg-surface2 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.round(((r.value || 0) / max) * 100)}%`, background: r.color || "rgb(var(--c-accent))" }} /></div>
          <span className="text-ink text-right tabular-nums">{fmt(r.value)}</span>
          <span className="text-muted text-right tabular-nums">{r.share != null ? `${r.share} %` : ""}</span>
        </div>
      ))}
      {!rows.length && <p className="text-sm text-muted">No data yet.</p>}
    </div>
  );
}

export function SectionTitle({ title, sub, right }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-3">
      <div><h3 className="font-semibold text-ink text-sm">{title}</h3>{sub && <p className="text-[11.5px] text-muted mt-0.5">{sub}</p>}</div>
      {right}
    </div>
  );
}

export const thresholdLines = (t) => t ? [
  { label: `critical ${fmtSec(t.pageLoad.critical)}`, v: t.pageLoad.critical, color: "rgb(var(--c-danger))" },
  { label: `warning ${fmtSec(t.pageLoad.warning)}`, v: t.pageLoad.warning, color: "rgb(var(--c-warn))" },
] : [];

/** A tiny P95 sparkline (SVG, 88×24) for table rows. */
export function Spark({ points, color, bucket }) {
  const pts = (points || []).filter((p) => p.p95 != null);
  // one slot of the line is an hour (Today / 24 h) or a day (longer periods); the line needs opens in at least two
  const slot = bucket === "day" ? "day" : bucket === "hour" ? "hour" : "slot", on = bucket === "day" ? "on" : "in";
  if (!pts.length) return <span className="text-[11px] text-muted">No opens in this period</span>;
  if (pts.length === 1) return (
    <span className="inline-flex items-center gap-2" title={`The trend line needs opens in at least two ${slot}s of the period; this page was opened ${on} one ${slot} only.`}>
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color, boxShadow: `0 0 0 3px ${color}30` }} />
      <span className="text-[11px] leading-tight text-dim">No trend yet<span className="block text-[10.5px] text-muted">opened {on} 1 {slot} only — the line needs 2+</span></span>
    </span>
  );
  const W = 88, H = 24, max = Math.max(1, ...pts.map((p) => p.p95));
  const x = (i) => (i / (pts.length - 1)) * (W - 2) + 1, y = (v) => H - 2 - (v / max) * (H - 4);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.p95).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" aria-hidden="true">
      <title>{`Slowest 5 of 100 (P95) per ${slot} over the period — ${pts.length} ${slot}s with opens`}</title>
      <path d={`${d} L${x(pts.length - 1).toFixed(1)} ${H - 1} L1 ${H - 1} Z`} fill={color} opacity=".12" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(pts.length - 1)} cy={y(last.p95)} r="2.2" fill={color} />
    </svg>
  );
}

/** P95 against the critical threshold as a small meter under the figure. */
export function Meter({ value, critical, status }) {
  const pct = value == null ? 0 : Math.min(100, Math.round((value / 1000 / Math.max(0.1, critical)) * 100));
  return (
    <span className="block">
      <span className="font-semibold text-ink tabular-nums">{fmtS(value)}</span>
      <span className="block h-1 w-16 rounded-full bg-surface2 mt-1 overflow-hidden ml-auto"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: STATUS[status]?.color || "rgb(var(--c-ok))" }} /></span>
    </span>
  );
}

/** Status chips with counts — click to filter, click again to clear. */
export function StatusChips({ counts, value, onChange, allLabel = "All", allCount }) {
  const chip = (active) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${active ? "border-brand bg-brand/10 text-brand" : "border-line bg-surface text-dim hover:text-ink"}`;
  return (
    <>
      <button type="button" onClick={() => onChange("")} className={chip(!value)}>{allLabel} <span className="tabular-nums font-semibold">{allCount ?? (counts ? Object.values(counts).reduce((a, b) => a + b, 0) : "…")}</span></button>
      {[["healthy", "Healthy"], ["warning", "Warning"], ["slow", "Slow"], ["critical", "Critical"]].map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(value === k ? "" : k)} className={chip(value === k)}>
          <i className="inline-block w-2 h-2 rounded-full" style={{ background: STATUS[k].color }} />{l} <span className="tabular-nums font-semibold">{counts ? counts[k] : "…"}</span>
        </button>
      ))}
    </>
  );
}

/** A coloured initial, like the app's organization column. */
const hueOf = (s) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
export function OrgAvatar({ name }) {
  const n = (name || "?").trim();
  return <span className="w-8 h-8 rounded-lg grid place-items-center text-[11px] font-bold text-white shrink-0" style={{ background: `hsl(${hueOf(n)} 45% 45%)` }}>{n[0]?.toUpperCase() || "?"}</span>;
}

/** On/off switch, the app's style (see AiSettings). `onChange(next)`. */
export function Switch({ on, onChange, title, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={title} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative w-9 h-5 rounded-full transition shrink-0 ${on ? "bg-brand" : "bg-line"} ${disabled ? "opacity-50" : ""}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

/**
 * Several Email IDs as chips. Comma, semicolon, space, Tab or Enter adds the
 * typed one; a pasted comma-separated list adds them all; Backspace on an
 * empty box removes the last; invalid entries are shown in red so they can be
 * fixed before saving. `value` is an array of lower-cased strings (duplicates
 * dropped); `onChange(next)`.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function EmailChips({ value = [], onChange, placeholder = "Enter Email ID, then comma or Enter", max = 50, disabled }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  const add = (raw) => {
    const next = [...value];
    for (const part of String(raw).split(/[\s,;]+/)) { const v = part.trim().toLowerCase(); if (v && !next.includes(v) && next.length < max) next.push(v); }
    onChange(next);
    setText("");
  };
  const remove = (i) => onChange(value.filter((_, j) => j !== i));
  const onKeyDown = (e) => {
    if ([",", ";", " ", "Enter", "Tab"].includes(e.key) && text.trim()) { e.preventDefault(); add(text); }
    else if (e.key === "Backspace" && !text && value.length) { e.preventDefault(); remove(value.length - 1); }
  };
  const onPaste = (e) => { const t = e.clipboardData.getData("text"); if (/[\s,;]/.test(t)) { e.preventDefault(); add(`${text} ${t}`); } };
  return (
    <div onClick={() => inputRef.current?.focus()}
      className={`flex flex-wrap items-center gap-1.5 min-h-[46px] px-2 py-1.5 rounded-lg border border-line bg-surface cursor-text transition focus-within:border-brand/60 ${disabled ? "opacity-60" : ""}`}>
      {value.map((e, i) => {
        const ok = EMAIL_RE.test(e);
        return (
          <span key={e} title={ok ? e : "Invalid Email ID"} className={`inline-flex items-center gap-1.5 h-7 pl-1 pr-1.5 rounded-full border text-xs max-w-full ${ok ? "border-line bg-surface2 text-ink" : "border-danger/50 bg-danger/10 text-danger"}`}>
            <span className="w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold text-white shrink-0" style={{ background: ok ? `hsl(${hueOf(e)} 45% 45%)` : "rgb(var(--c-danger))" }}>{e[0].toUpperCase()}</span>
            <span className="truncate">{e}</span>
            {!disabled && <button type="button" aria-label={`Remove ${e}`} onClick={(ev) => { ev.stopPropagation(); remove(i); }} className="w-4 h-4 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-line"><Icon name="x" className="w-3 h-3" /></button>}
          </span>
        );
      })}
      <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} onBlur={() => text.trim() && add(text)} disabled={disabled}
        placeholder={value.length ? "Add another Email ID…" : placeholder} maxLength={120} aria-label="Add Email ID"
        className="flex-1 min-w-[160px] h-7 bg-transparent text-sm text-ink placeholder:text-muted outline-none px-1" />
    </div>
  );
}
