import { useEffect, useMemo, useState } from "react";
import { Modal } from "./ui.jsx";
import { Icon } from "./icons.jsx";

// Progress for a repository scan — shared by Form Validation Audit and Database
// Advisor, which report the same status shape from their own endpoints.
//
// Every figure here is the server's: `repos` counts the repositories it has
// finished and `message` names the one it is reading. The closing totals differ
// per page (forms/fields, suggestions/findings), so the page supplies them via
// `metrics` — and only ever after the scan ends, because that is when either
// scanner counts them. The repository total is the number the user picked,
// which only the page knows.
//
// Closing NEVER cancels a scan: the page keeps polling and still raises its
// completion toast, exactly as it did before this modal existed. Mirrors
// ScanModal's wording ("you can keep working while this runs") so the two scans
// read as one product.

const RADAR = 132; // px — the radar's box, and the geometry the blips sit on
const R = 44; // blip orbit radius

/**
 * "Scanning 1xl-HRMS-app…" / "Analysing backupops_api…" -> the repository name.
 *
 * The two scanners word their progress differently, so the verb is matched
 * loosely — but a name is only taken when one actually follows it, which is why
 * "Starting…" and "Completed." yield nothing rather than a bogus repository.
 */
function currentRepoName(message) {
  const m = /^[a-z]+(?:ing|ed)\s+(.+?)…?$/i.exec(String(message || "").trim());
  return m ? m[1] : "";
}

function mmss(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The radar. Decoration around a real number: the sweep turns on its own clock,
 * while each blip lights only when that repository is genuinely done.
 *
 * Held to `prefers-reduced-motion` — someone who has asked their system for less
 * motion still gets the count and the lit blips, just no spinning.
 */
function Radar({ done, total, tone, running = true, errored = false }) {
  const blips = Array.from({ length: Math.max(total, 1) }, (_, k) => {
    const a = (k / Math.max(total, 1)) * Math.PI * 2 - Math.PI / 2;
    return { k, x: RADAR / 2 + Math.cos(a) * R, y: RADAR / 2 + Math.sin(a) * R };
  });

  return (
    <div className={`relative shrink-0 rounded-full overflow-hidden border fa-radar-ring ${
      running ? "border-line2" : errored ? "border-danger/50" : "border-ok/55 shadow-[0_0_0_1px_rgb(var(--c-ok)/.18),0_0_22px_-4px_rgb(var(--c-ok)/.45)]"}`}
      style={{
        width: RADAR, height: RADAR,
        background: `radial-gradient(circle, rgb(var(--c-${errored && !running ? "danger" : "ok"}) / .07), transparent 70%)`,
      }}>
      <span className={`absolute inset-[14px] rounded-full border ${errored && !running ? "border-danger/15" : "border-ok/15"}`} />
      <span className={`absolute inset-[34px] rounded-full border ${errored && !running ? "border-danger/15" : "border-ok/15"}`} />
      {/* The sweep — the only part that is purely decorative, and the only one
          that has to be told when to stop. */}
      <span className={`absolute inset-0 rounded-full fa-radar-sweep ${running ? "" : "is-done"}`}
        style={{ background: "conic-gradient(from 0deg, rgb(var(--c-ok) / .34), transparent 70deg)" }} />
      {blips.map(({ k, x, y }) => (
        <span key={k}
          className={`absolute w-[7px] h-[7px] rounded-full transition-all duration-500 ${
            k >= done ? "bg-line2"
              : errored && !running ? "bg-danger shadow-[0_0_8px_2px_rgb(var(--c-danger)/.6)]"
              : "bg-ok shadow-[0_0_8px_2px_rgb(var(--c-ok)/.6)]"}`}
          style={{ left: x - 3.5, top: y - 3.5 }} />
      ))}
      <div className="absolute inset-0 grid place-items-center">
        <span className={`text-[20px] font-extrabold tabular-nums ${tone}`}>{done}/{total}</span>
      </div>
    </div>
  );
}

/**
 * @param {string}   verb      what this scan calls itself while running
 * @param {Function} metrics   (status) => [{ label, value }] shown once it ends
 */
export default function RepoScanProgressModal({
  open, status, repositories = [], startedAt, onClose, onRetry,
  verb = "Scanning", metrics,
}) {
  const [now, setNow] = useState(Date.now());

  // One timer, only while the modal is open and a scan is running.
  useEffect(() => {
    if (!open || !status?.running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open, status?.running]);

  const total = repositories.length || status?.repos || 0;
  const running = !!status?.running;
  const failed = status?.failed || [];
  const errored = !!status?.error;
  const finished = !!status && !running;

  // While running the server's count is authoritative; once it ends, every
  // repository has been attempted, so the bar reads full rather than stopping
  // at the last count it happened to report.
  const done = running ? Math.min(Number(status?.repos || 0), total) : total;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const current = currentRepoName(status?.message);
  const scannedOk = useMemo(() => new Set((status?.scanned || []).map(String)), [status]);
  const failedNames = useMemo(() => new Set(failed.map((f) => String(f?.name ?? f))), [failed]);

  const title = errored ? "Scan failed"
    : running ? `${verb} repositories`
    : failed.length ? "Scan finished with problems"
    : finished ? "Scan complete"
    : `${verb} repositories`;

  // Only ever read once the scan has ended — neither scanner counts these while
  // it runs, so showing them earlier would be inventing numbers.
  const shown = !running && status ? (metrics?.(status) || []).filter((m) => m && m.value != null) : [];

  const tone = errored || failed.length ? "text-warn" : "text-ok";

  const footer = running ? (
    <>
      <span className="text-xs text-muted mr-auto inline-flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-ok animate-ping" /> Scanning… you can keep working while this runs.
      </span>
      <button className="btn-ghost" onClick={onClose}>Run in background</button>
    </>
  ) : (
    <>
      <span className="text-xs text-muted mr-auto">
        {errored || failed.length ? "Your existing data was kept." : "The report below has been refreshed."}
      </span>
      <button className="btn-ghost" onClick={onClose}>Close</button>
      {(errored || failed.length > 0) && onRetry && (
        <button className="btn-primary" onClick={onRetry}><Icon name="refresh" className="w-4 h-4" /> Retry</button>
      )}
    </>
  );

  return (
    <Modal open={open} onClose={onClose} title={title} footer={footer}>
      {/* Scoped here rather than in index.css: this is the only place either
          animation is used, and both stop for prefers-reduced-motion. */}
      <style>{`
        @keyframes fa-radar-spin { to { transform: rotate(360deg) } }
        /* The sweep turns only while a scan is running. It used to spin for ever,
           so a finished scan still looked like a working one. It fades rather
           than stopping dead: a wedge frozen mid-turn reads as a stall, which is
           the same wrong message in a different form. */
        .fa-radar-sweep { animation: fa-radar-spin 2.4s linear infinite; transition: opacity .45s ease }
        .fa-radar-sweep.is-done { animation: none; opacity: 0 }
        .fa-radar-ring { transition: box-shadow .5s ease, border-color .5s ease }
        @keyframes fa-stripes { to { transform: translateX(-20px) } }
        .fa-bar-fill::before {
          content: ""; position: absolute; inset: 0;
          background: repeating-linear-gradient(115deg, rgba(255,255,255,.16) 0 9px, transparent 9px 20px);
          animation: fa-stripes 1.1s linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .fa-radar-sweep, .fa-bar-fill::before { animation: none }
        }
      `}</style>

      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-5">
          <Radar done={done} total={total} tone={tone} running={running} errored={errored || !!failed.length} />

          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-ink">
              {errored ? "Could not complete" : running ? verb : `${total} repositor${total === 1 ? "y" : "ies"} scanned`}
            </div>
            {running && current && (
              <div className="font-mono text-[12.5px] text-ok mt-0.5 truncate" title={current}>{current}</div>
            )}
            {shown.length > 0 && (
              <div className="text-[12.5px] text-dim mt-0.5">
                {shown.map((m, i) => (
                  <span key={m.label}>
                    {i > 0 && " · "}
                    <b className="text-ink font-semibold tabular-nums">{Number(m.value).toLocaleString()}</b> {m.label}
                  </span>
                ))}
              </div>
            )}
            <p className="text-[11.5px] text-muted mt-2.5 leading-relaxed">
              {errored ? status.error
                : running ? "Each blip is a repository; it lights as that one finishes."
                : failed.length ? `${failed.length} repositor${failed.length === 1 ? "y" : "ies"} could not be scanned.`
                : "Every selected repository was read."}
            </p>
            {startedAt && (
              <div className="text-[11.5px] text-muted mt-1.5 tabular-nums">
                <b className="text-dim">{mmss((running ? now : new Date(status?.finishedAt || now).getTime()) - startedAt)}</b>
                {running ? " elapsed" : " taken"}
              </div>
            )}
          </div>
        </div>

        {/* The bar is the honest one: repositories finished ÷ selected. It steps
            as each completes rather than gliding, because a large repository
            takes longer than a small one. */}
        <div>
          <div className="h-3.5 rounded-full bg-surface2 border border-line overflow-hidden">
            <div className={`relative h-full rounded-full overflow-hidden transition-[width] duration-500 ${running ? "fa-bar-fill" : ""}`}
              style={{
                width: `${Math.max(pct, 4)}%`,
                background: errored || failed.length
                  ? "rgb(var(--c-warn))"
                  : "linear-gradient(90deg, rgb(var(--c-ok) / .75), rgb(var(--c-ok)))",
                boxShadow: "0 0 14px rgb(var(--c-ok) / .35)",
              }} />
          </div>
          <div className="flex justify-between mt-2 text-[11px] text-muted">
            <span>Repositories: <b className="text-dim tabular-nums">{done} of {total} done</b></span>
            <span className="tabular-nums">{pct}%</span>
          </div>
        </div>

        {repositories.length > 0 && (
          <div className="rounded-xl border border-line overflow-hidden max-h-[190px] overflow-y-auto">
            {repositories.map((r, i) => {
              const isCurrent = running && current && r.name === current;
              const isFailed = failedNames.has(r.name);
              // Once finished, anything not named as failed was read. While
              // running, `scanned` is not published yet, so position stands in.
              const isDone = isFailed ? false : finished ? true : scannedOk.has(r.name) || i < done;
              return (
                <div key={r._id || r.name}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] border-t border-line first:border-t-0 transition-colors ${
                    isCurrent ? "bg-ok/[.07]" : ""}`}>
                  {isFailed ? (
                    <span className="w-4 h-4 rounded-full grid place-items-center text-[9px] bg-danger/10 text-danger border border-danger/35">!</span>
                  ) : isCurrent ? (
                    <span className="w-4 h-4 rounded-full border-2 border-ok/25 border-t-ok animate-spin shrink-0" />
                  ) : isDone ? (
                    <span className="w-4 h-4 rounded-full grid place-items-center text-[9px] bg-ok/10 text-ok border border-ok/35">✓</span>
                  ) : (
                    <span className="w-4 h-4 rounded-full border border-dashed border-line2 shrink-0" />
                  )}
                  <span className={isFailed ? "text-danger" : isCurrent || isDone ? "text-ink" : "text-muted"}>{r.name}</span>
                  <span className="ml-auto text-[11px] text-muted">
                    {isFailed ? "failed" : r.project?.name || ""}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
