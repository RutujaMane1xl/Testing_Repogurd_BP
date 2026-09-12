import { useEffect, useRef, useState } from "react";
import { api, qs } from "../api.js";
import { Modal, Spinner } from "./ui.jsx";
import { Icon } from "./icons.jsx";
import { SeverityTag } from "../lib/severity.jsx";

/**
 * Everything RepoGuard knows about one finding.
 *
 * The rule definition and the reason/risk/fix guidance are fetched per pattern,
 * not per finding: a scan yields thousands of findings from a few dozen rules,
 * so the explanation belongs to the rule. That also means findings from scans
 * run before this feature existed still get explained, with no rescan.
 *
 * `organization` is passed straight through to the API. For an org member it is
 * undefined (their own tenant is resolved from the x-org-id header); for a super
 * admin reading another tenant's scan it carries that scan's organization, so
 * the rule lookup resolves in the same tenant the finding came from.
 */

// Tone classes are written out in full: Tailwind scans source for complete
// class names, so an interpolated `bg-${tone}/15` is purged from the build and
// renders as nothing.
const TONE = {
  muted: "bg-muted/15 text-muted",
  brand: "bg-brand/15 text-brand",
  danger: "bg-danger/15 text-danger",
  ok: "bg-ok/15 text-ok",
};

const S = ({ n, title, tone = "muted", children }) => (
  <div className="flex flex-col gap-2">
    <div className="flex items-center gap-2">
      <span className={`w-4 h-4 shrink-0 grid place-items-center rounded text-[9px] font-bold ${TONE[tone] || TONE.muted}`}>{n}</span>
      <span className="text-[10px] font-bold tracking-[.1em] uppercase text-muted">{title}</span>
    </div>
    {children}
  </div>
);

/** key/value grid used by the "full record" section */
const Meta = ({ rows }) => (
  <div className="grid sm:grid-cols-2 gap-px bg-line border border-line rounded-lg overflow-hidden">
    {rows.filter(Boolean).map(([k, v, wide]) => (
      <div key={k} className={`bg-surface px-3 py-2 min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
        <p className="text-[9.5px] font-bold tracking-[.08em] uppercase text-muted">{k}</p>
        <p className="text-[12.5px] text-ink break-words">{v}</p>
      </div>
    ))}
  </div>
);

const Mono = ({ children }) => <span className="font-mono text-[11.5px] break-all">{children}</span>;
const Dim = ({ children }) => <span className="text-muted">{children}</span>;

/** Wrap the matched substring inside a snippet line. */
function markMatch(text, match) {
  if (!match || !text) return text;
  const i = text.indexOf(match);
  if (i === -1) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-danger/20 text-ink rounded-sm px-0.5">{match}</mark>
      {text.slice(i + match.length)}
    </>
  );
}

export default function FindingModal({
  finding, scan, organization, supStatus, occurrences = 1,
  index = 0, total = 1, onPrev, onNext, onStatus, onClose,
  // Read-only: every control that would CHANGE the finding is left out —
  // Resolved / Ignored / Reopen in the footer, and "Mark Ignored" in the
  // false-positive box. Opt-in, so existing callers are unaffected. The buttons
  // are removed rather than disabled: a disabled button still says "you could
  // do this here", which on Bug History is not true.
  readOnly = false,
  // Bugs page: replaces the default Finding/Rule/Scan/Status grids with the
  // bug's own record, and appends its stored suggestedFix under the rule's
  // fix steps. Everything else — chrome, sections, footer — is shared.
  recordSections, extraFix,
}) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const cache = useRef({});

  const patternId = finding?.patternId;

  useEffect(() => {
    if (!patternId) return;
    if (cache.current[patternId]) { setInfo(cache.current[patternId]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    api.get(`/patterns/${encodeURIComponent(patternId)}/explain` + qs({ organization }))
      .then((d) => { if (!alive) return; cache.current[patternId] = d; setInfo(d); })
      // A rule deleted since the scan ran, or one this tenant cannot see, simply
      // has no explanation — the finding itself still renders in full.
      .catch(() => { if (alive) setInfo(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [patternId, organization]);

  // Arrow keys walk the findings list without leaving the modal.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); onNext?.(); }
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); onPrev?.(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext]);

  if (!finding) return null;

  const ex = info?.explanation || null;
  // A custom rule's own description IS its explanation — no separate entry.
  const customDesc = info?.source === "custom" ? info.description : "";
  const snippet = Array.isArray(finding.snippet) && finding.snippet.length ? finding.snippet : null;
  // A repository-level row (a Common Feature) has line 0; its evidence is the
  // line the marker was found on, and the marker is what to highlight there.
  const hitLine = finding.foundLine || finding.line;
  const hitText = finding.marker || finding.match;

  const repoUrl = scan?.repository?.url || "";
  const branch = scan?.repository?.branch || "main";
  const ghLink =
    /github\.com/i.test(repoUrl) && finding.file && finding.file !== "(repository)"
      ? `${repoUrl.replace(/\.git$/, "")}/blob/${branch}/${finding.file}#L${finding.line}`
      : null;

  const title = (
    <span className="flex flex-col gap-1.5 min-w-0">
      <span className="flex items-center gap-1.5 flex-wrap">
        <SeverityTag finding={finding} />
        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full border border-line2 bg-surface2 text-dim">{finding.category}</span>
        {info && (
          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full border border-line2 bg-surface2 text-dim">
            {info.source === "custom" ? (info.scope === "global" ? "built-in rule pack" : "your rule") : "built-in"}
          </span>
        )}
        <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full border border-line2 bg-surface2 text-dim">
          {finding.file}:{finding.line}{finding.column ? `:${finding.column}` : ""}
        </span>
      </span>
      <span className="text-[17px] font-semibold text-ink leading-tight">{finding.patternName}</span>
    </span>
  );

  const btn = "px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5";

  // Section numbers are counted as sections are actually rendered, so a rule
  // with no structured risk or fix reads 1, 2, 3 rather than skipping to 5.
  // Safe with `&&` guards: JSX short-circuits before step() is reached.
  let n = 0;
  const step = () => String(++n);

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={title}
      footer={
        <>
          <span className="mr-auto flex items-center gap-2 text-[11px] text-muted">
            <button onClick={onPrev} disabled={index <= 0}
              className="w-6 h-6 grid place-items-center rounded border border-line text-dim disabled:opacity-30">‹</button>
            <span className="tabular-nums">{index + 1} / {total}</span>
            <button onClick={onNext} disabled={index >= total - 1}
              className="w-6 h-6 grid place-items-center rounded border border-line text-dim disabled:opacity-30">›</button>
          </span>
          {ghLink && (
            <a href={ghLink} target="_blank" rel="noreferrer noopener"
              className={`${btn} border-line bg-surface2 text-dim`}>Open on GitHub ↗</a>
          )}
          {!readOnly && (
            <>
              <button onClick={() => onStatus?.("resolved")} className={`${btn} border-ok/40 bg-ok/10 text-ok`}>
                <Icon name="check" className="w-3.5 h-3.5" /> Resolved
              </button>
              <button onClick={() => onStatus?.("ignored")} className={`${btn} border-line bg-surface2 text-dim`}>
                <Icon name="x" className="w-3.5 h-3.5" /> Ignored
              </button>
              {supStatus && (
                <button onClick={() => onStatus?.("open")} className={`${btn} border-line bg-surface2 text-dim`}>Reopen</button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">

        {/* 1 — evidence */}
        <S n={step()} title="Evidence" tone="muted">
          <pre className="m-0 p-3 rounded-lg bg-bg border border-line font-mono text-[11.5px] leading-[1.75] text-ink overflow-x-auto">
            {snippet
              ? snippet.map((l) => (
                  <div key={l.n} className={l.n === hitLine ? "bg-danger/10 -mx-3 px-3" : ""}>
                    <span className="text-muted select-none">{String(l.n).padStart(4, " ")} </span>
                    {l.n === hitLine ? markMatch(l.t, hitText) : l.t}
                  </div>
                ))
              : (
                  <div>
                    <span className="text-muted select-none">{String(finding.line).padStart(4, " ")} </span>
                    {markMatch(finding.context || finding.match || "", finding.match)}
                  </div>
                )}
          </pre>
          {!snippet && (
            <p className="text-[11px] text-muted">
              Only the matched line was stored for this scan. Surrounding context appears on scans run from now on.
            </p>
          )}
        </S>

        {loading && <div className="flex items-center gap-2 text-xs text-muted"><Spinner /> Loading rule details…</div>}

        {/* 2 — why */}
        {(ex?.why || customDesc || info?.description) && (
          <S n={step()} title="Why this fired" tone="brand">
            <p className="text-[13.5px] text-dim leading-relaxed">{ex?.why || customDesc || info?.description}</p>
            {info?.pattern && (
              <pre className="m-0 p-2.5 rounded-lg bg-bg border border-line font-mono text-[11px] text-ink whitespace-pre-wrap break-all">{info.pattern}</pre>
            )}
          </S>
        )}

        {/* 3 — risk */}
        {ex?.risk && (
          <S n={step()} title="Risk" tone="danger">
            <p className="text-[13.5px] text-dim leading-relaxed">{ex.risk}</p>
          </S>
        )}

        {/* 4 — false positives. Deliberately before the fix: a finding that is
            wrong should be dismissed, not "fixed". */}
        {/* bg-warn/10, not /8 — Tailwind's opacity scale steps by 5, so an /8
            modifier generates no class and the box would render untinted. */}
        {ex?.falsePositives?.length > 0 && (
          <div className="rounded-lg border border-dashed border-warn/50 bg-warn/10 px-3.5 py-3 flex flex-col gap-2">
            <span className="text-[10px] font-bold tracking-[.1em] uppercase text-warn">When this is a false positive</span>
            <ul className="m-0 pl-4 flex flex-col gap-1.5">
              {ex.falsePositives.map((f, i) => <li key={i} className="text-[13px] text-dim leading-relaxed">{f}</li>)}
            </ul>
            {!readOnly && (
              <button onClick={() => onStatus?.("ignored")}
                className="self-start px-3 py-1.5 rounded-lg text-xs font-semibold border border-ok/40 bg-ok/10 text-ok">
                Mark Ignored
              </button>
            )}
          </div>
        )}

        {/* 5 — fix */}
        {(ex?.fix?.length > 0 || ex?.example || extraFix) && (
          <S n={step()} title="How to fix it" tone="ok">
            {ex?.fix?.length > 0 && (
              <ol className="m-0 pl-4 flex flex-col gap-1.5">
                {ex.fix.map((f, i) => <li key={i} className="text-[13.5px] text-dim leading-relaxed">{f}</li>)}
              </ol>
            )}
            {ex?.example && (
              <div className="grid sm:grid-cols-2 gap-2.5 mt-1">
                <div className="flex flex-col gap-1">
                  <span className="text-[9.5px] font-bold tracking-[.08em] uppercase text-danger">Instead of</span>
                  <pre className="m-0 p-2.5 rounded-lg bg-bg border border-line border-l-[3px] border-l-danger font-mono text-[11px] text-ink whitespace-pre-wrap break-all">{ex.example.bad}</pre>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[9.5px] font-bold tracking-[.08em] uppercase text-ok">Do this</span>
                  <pre className="m-0 p-2.5 rounded-lg bg-bg border border-line border-l-[3px] border-l-ok font-mono text-[11px] text-ink whitespace-pre-wrap break-all">{ex.example.good}</pre>
                </div>
              </div>
            )}
            {/* The bug's own suggestedFix, written at scan time. Shown under the
                rule's steps rather than instead of them. */}
            {extraFix && <p className="text-[13px] text-muted leading-relaxed">{extraFix}</p>}
          </S>
        )}

        {/* 6 — the full record. The Bugs page supplies its own grids; the
            default below is the scan-finding record. */}
        <S n={step()} title="Full record" tone="brand">
          {recordSections ? (
            recordSections.map((sec) => (
              <div key={sec.title} className="flex flex-col gap-2">
                <p className="text-[10px] font-bold tracking-[.06em] uppercase text-muted">{sec.title}</p>
                <Meta rows={sec.rows} />
              </div>
            ))
          ) : (
          <>
          <p className="text-[10px] font-bold tracking-[.06em] uppercase text-muted">Finding</p>
          <Meta rows={[
            ["Pattern id", <Mono>{finding.patternId}</Mono>],
            ["Category", finding.category],
            ["Severity bucket", <>{finding.severity}{finding.level ? <> <Dim>· level {finding.level}</Dim></> : null}</>],
            ["Line : column", <Mono>{finding.line}{finding.column ? ` : ${finding.column}` : ""}</Mono>],
            ["File", <Mono>{finding.file}</Mono>, true],
            ["Match", <Mono>{finding.match}</Mono>, true],
            finding.context ? ["Stored context line", <Mono>{finding.context}</Mono>, true] : null,
          ]} />

          {info && (
            <>
              <p className="text-[10px] font-bold tracking-[.06em] uppercase text-muted mt-1">Rule</p>
              <Meta rows={[
                ["Source", info.source === "custom" ? <>Custom rule <Dim>· {info.scope}</Dim></> : "Built-in pattern"],
                ["Match type", info.matchType === "regex" ? "Regular expression" : "Keyword"],
                ["Match scope", info.multiline ? "Multi-line" : "Single line"],
                ["Case sensitive", info.caseSensitive ? "on" : <Dim>off</Dim>],
                ["Auto-create bug", info.autoCreateBug ? "on" : <Dim>off</Dim>],
                ["Notify on match", info.notifyOnMatch ? "on" : <Dim>off</Dim>],
                info.flagIfMissing ? ["Flag if missing", "on"] : null,
                ["Pattern", <Mono>{info.pattern}</Mono>, true],
                ["Exclusions", info.exclusions?.length ? <Mono>{info.exclusions.join(" · ")}</Mono> : <Dim>none</Dim>, true],
              ]} />
            </>
          )}

          <p className="text-[10px] font-bold tracking-[.06em] uppercase text-muted mt-1">Scan</p>
          <Meta rows={[
            ["Repository", <>{scan?.repository?.name || "—"} <Dim>· {scan?.repository?.provider || ""} {scan?.repository?.visibility || ""}</Dim></>],
            ["Branch", <Mono>{branch}</Mono>],
            ["Project", scan?.project?.name || "—"],
            ["Trigger", <span className="capitalize">{scan?.trigger || "—"}</span>],
            ["Scanned", scan?.createdAt ? new Date(scan.createdAt).toLocaleString() : "—"],
            ["Duration", scan?.durationMs != null ? `${(scan.durationMs / 1000).toFixed(1)}s` : "—"],
            ["Files scanned", scan?.filesScanned?.toLocaleString?.() || "—"],
            ["Triggered by", scan?.triggeredBy?.name || "—"],
          ]} />

          <p className="text-[10px] font-bold tracking-[.06em] uppercase text-muted mt-1">Status</p>
          <Meta rows={[
            ["Current status", supStatus ? <span className="capitalize">{supStatus} <Dim>· suppressed on future scans</Dim></span> : "Open"],
            ["Occurrences of this rule", `${occurrences} in this scan`],
            ["Suppression fingerprint", <Mono>{`${finding.category || ""}|${finding.file || ""}|${finding.match || ""}`}</Mono>, true],
          ]} />
          </>
          )}
        </S>

      </div>
    </Modal>
  );
}
