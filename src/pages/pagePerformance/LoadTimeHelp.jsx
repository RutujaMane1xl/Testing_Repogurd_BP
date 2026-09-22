import { Modal } from "../../components/ui.jsx";
import { fmtS, fmtN } from "./shared.jsx";

// Page Performance — "How this is worked out": the load-time figures of one
// page in plain words. A picture of the page's opens sorted from fastest to
// slowest with the typical open (P50), the slowest 5 of 100 (P95) and the
// slowest 1 of 100 (P99) marked, one sentence each, and the time users waited
// in total. Drawn from the row's own figures (opens, typical, P95, P99,
// average) — an illustration of where the three figures sit, not the real
// stopwatch times (the Page Detail view has the real chart). Display only.

const PERIOD = { today: "Today", "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", custom: "Custom range" };
const n = (c, w) => `${c} ${w}${c === 1 ? "" : "s"}`;

/** Total time users waited on a page: the average open × the opens (ms). */
export const waitedMs = (r) => (r?.loads && r.avg != null ? r.avg * r.loads : null);
/** "9.0 s" · "2 min 17 s" · "1 h 05 min" — a total, in the largest sensible unit. */
export const fmtWaited = (ms) => { if (ms == null) return "—"; const s = Math.round(ms / 1000); if (s < 60) return fmtS(ms); if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`; return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} min`; };

/** N bar heights (0–1) that pass through the typical open at 50 %, P95 at 95 % and P99 at 100 %. */
function bars(count, p50, p95, p99) {
  const max = Math.max(p99 || 0, p95 || 0, p50 || 0, 1);
  const lo = (p50 || 0) * 0.45; // the fastest open — an assumption for the picture
  const at = (f) => (f <= 0.5 ? lo + (p50 - lo) * (f / 0.5) : f <= 0.95 ? p50 + (p95 - p50) * ((f - 0.5) / 0.45) : p95 + (p99 - p95) * ((f - 0.95) / 0.05));
  return Array.from({ length: count }, (_, i) => { const f = count === 1 ? 1 : i / (count - 1); return { f, h: Math.max(0.06, at(f) / max) }; });
}

/** The ⓘ button that opens the window. */
export function LoadTimeInfo({ onClick }) {
  return <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} title="How this is worked out" className="inline-grid place-items-center w-[15px] h-[15px] rounded-full bg-brand/15 text-brand text-[9.5px] font-extrabold align-middle ml-1 hover:bg-brand/25">i</button>;
}

/** The window. `row` is a Pages-table row (name, route, loads, users, avg, p50, p95, p99); `period` the period key. */
export function LoadTimeHelpModal({ row, period, onClose }) {
  if (!row) return null;
  const r = row, total = waitedMs(r), perUser = total && r.users ? total / r.users : null;
  const count = Math.min(Math.max(r.loads || 0, 1), 24);
  const pic = bars(count, r.p50 || 0, r.p95 || 0, r.p99 || r.p95 || 0);
  const mid = Math.round((count - 1) * 0.5), i95 = Math.min(count - 1, Math.round((count - 1) * 0.95));
  const mark = (i) => (i === count - 1 ? "p99" : i === i95 ? "p95" : i === mid ? "mid" : "");
  const COLOUR = { mid: "rgb(var(--c-ok))", p95: "#ea580c", p99: "rgb(var(--c-danger))", "": "rgb(var(--c-accent))" };
  const LABEL = { mid: `typical ${fmtS(r.p50)}`, p95: fmtS(r.p95), p99: fmtS(r.p99) };
  const rows = [
    ["rgb(var(--c-ok))", "Typical open (P50)", <><b className="text-ink">{fmtS(r.p50)}</b> — the open in the middle: half of the {fmtN(r.loads)} opens were faster than this, half slower. What most users feel.</>],
    ["#ea580c", "Slowest 5 of 100 (P95)", <><b className="text-ink">{fmtS(r.p95)}</b> — 95 of every 100 opens finish within this; only the slowest 5 take longer. <b className="text-ink">Alerts and the status colour use this figure</b>, so one very slow open by one user can change the colour of the row.</>],
    ["rgb(var(--c-danger))", "Slowest 1 of 100 (P99)", <><b className="text-ink">{fmtS(r.p99)}</b> — 99 of 100 finish within this; the worst experience anyone had.</>],
    ["rgb(var(--c-accent))", "Average open", <><b className="text-ink">{fmtS(r.avg)}</b> — all {fmtN(r.loads)} times added up and divided by {fmtN(r.loads)}.{r.avg != null && r.p50 != null && r.avg > r.p50 * 1.3 ? " Pulled up by the slow opens; that is why it is higher than the typical open." : ""}</>],
  ];
  return (
    <Modal open={!!row} onClose={onClose} wide title={`${r.name || r.route} — how the load times are worked out`}>
      <p className="text-[11.5px] text-muted mb-3">{PERIOD[period] || period} · {n(r.loads || 0, "open")} by {n(r.users || 0, "user")} · each open has its own stopwatch time (click → page on screen and usable)</p>
      {/* the picture: the opens sorted from fastest to slowest */}
      <div className="flex items-end gap-[3px] h-20 mt-5 mb-1">
        {pic.map((b, i) => { const k = mark(i); return (
          <div key={i} className="relative flex-1 rounded-t-[3px]" style={{ height: `${Math.round(b.h * 100)}%`, background: COLOUR[k], opacity: k ? 1 : 0.6 }}>
            {k && <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] text-dim whitespace-nowrap">{LABEL[k]}</span>}
          </div>); })}
      </div>
      <div className="flex justify-between text-[10.5px] text-muted mb-3"><span>fastest open</span><span>the {fmtN(r.loads)} opens, sorted from fastest to slowest{(r.loads || 0) > 24 ? " (shown as 24 bars)" : ""}</span><span>slowest open</span></div>
      <div className="space-y-1.5 text-[12.5px]">
        {rows.map(([c, t, d]) => (
          <div key={t} className="grid grid-cols-[14px_170px_1fr] gap-2 items-start">
            <i className="w-3.5 h-3.5 rounded-[3px] mt-0.5" style={{ background: c }} /><b className="text-ink">{t}</b><span className="text-dim">{d}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 pt-2.5 border-t border-line text-[12.5px] text-dim">⏱ <b className="text-ink">Time waited in total: {fmtWaited(total)}</b> — the {fmtN(r.loads)} opens added together (average {fmtS(r.avg)} × {fmtN(r.loads)}).{perUser ? ` With ${n(r.users, "user")}, about ${fmtS(perUser)} of waiting per person.` : ""}</p>
      <p className="mt-2 text-[11px] text-muted">The bars are an illustration drawn from these figures — the Page Detail view has the real timeline.</p>
    </Modal>
  );
}
