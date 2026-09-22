import { useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Modal, Spinner, useToast } from "../../components/ui.jsx";
import { useAuth } from "../../auth.jsx";
import { StatusBadge, STATUS, fmtS, fmtDT } from "./shared.jsx";
import { Bulb } from "./Resolve.jsx";

// Page Performance — the Problem summary: one window that says, in plain
// words, how many pages have a problem, what exactly is wrong with each, why
// it matters and what to do — grouped by the kind of problem. Built from the
// same rows the Pages table gets (`GET /pages`, every page's `resolve`);
// nothing new is stored. Follows the period and organisation filter (not the
// status chip — it is the whole picture), and refreshes with the live tick.

const PERIOD = { today: "Today", "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", custom: "Custom range" };

// The groups in the order shown; a group with no page is hidden. `one` /
// `many` are the verdict phrases ("1 page has requests that fail").
const GROUPS = [
  { kind: "errors", title: "Requests are failing", glyph: "✕", cls: "bg-danger/15 text-danger", one: "has requests that fail", many: "have requests that fail", explain: "The page opens, but one of the things it asks the server for comes back with an error — the user sees an empty or broken part of the page." },
  { kind: "tail", title: "Slow only on some opens", glyph: "◔", cls: "bg-warn/15 text-warn", one: "is slow only on some opens", many: "are slow only on some opens", explain: "A typical open is fine, but the slowest 5 % of opens are far over the limit — usually the first opens after a backend restart, or a very wide scope." },
  { kind: "db", title: "Slow because of the database", glyph: "▤", cls: "bg-danger/15 text-danger", one: "is slow because of the database", many: "are slow because of the database", explain: "Most of the wait is the database answering the page's API calls — a missing index, or a command that reads too much." },
  { kind: "api", title: "Slow in the API", glyph: "◆", cls: "bg-warn/15 text-warn", one: "is slow in the API", many: "are slow in the API", explain: "The server itself takes the time — work in the request handler outside the database." },
  { kind: "network", title: "Big replies or a slow network path", glyph: "⇅", cls: "bg-surface2 text-dim", one: "waits on big replies or the network", many: "wait on big replies or the network", explain: "The server answers quickly, but the browser waits for the reply to arrive — large responses, or the path between them." },
  { kind: "render", title: "Slow to draw", glyph: "▣", cls: "bg-brand/15 text-brand", one: "is slow to draw", many: "are slow to draw", explain: "The data arrives, then the browser takes long to draw the page — too much rendered at once." },
  { kind: "lcp", title: "Main content appears late", glyph: "◷", cls: "bg-brand/15 text-brand", one: "shows its main content late", many: "show their main content late", explain: "On full page loads the biggest visible element shows up late, although the page as a whole is within the limit." },
  { kind: "ttfb", title: "Slow first byte", glyph: "⏱", cls: "bg-warn/15 text-warn", one: "is slow to send the first byte", many: "are slow to send the first byte", explain: "On full page loads the server is slow to start answering." },
  { kind: "baseline", title: "Slower than usual, no single cause", glyph: "≈", cls: "bg-surface2 text-dim", one: "is slower than usual with no single cause", many: "are slower than usual with no single cause", explain: "The page is over the limit but no part of the load stands out — compare it with its baseline." },
];
const n = (c, w) => `${c} ${w}${c === 1 ? "" : "s"}`;

/** The summary's figures and groups from the page rows. */
function summarise(data) {
  const rows = (data?.rows || []).filter((r) => r.resolve);
  const groups = GROUPS.map((g) => ({ ...g, pages: rows.filter((r) => r.resolve.kind === g.kind) })).filter((g) => g.pages.length);
  const problem = groups.flatMap((g) => g.pages);
  const fine = rows.filter((r) => r.resolve.kind === "ok");
  const measured = data?.counts?.measured ?? rows.length;
  const notOpened = Math.max(0, (data?.total || 0) - measured);
  const c = data?.counts || {};
  const phrases = groups.map((g) => `${g.pages.length} ${g.pages.length === 1 ? g.one : g.many}`);
  // headline + detail: "8 of 21 pages need attention" · "6 pages have requests that fail, 2 pages are slow only on some opens. 13 pages are fine."
  const headline = !measured ? "Nothing to summarise yet" : !problem.length ? `All ${n(measured, "page")} are fine` : `${problem.length} of ${n(measured, "page")} need attention`;
  const detail = !measured ? "No page was opened in this period." : !problem.length ? "Every measured page is within every limit." : `${phrases.map((p) => p.replace(/^(\d+) /, (m, c) => `${c} page${c === "1" ? "" : "s"} `)).join(", ")}. ${n(fine.length, "page")} ${fine.length === 1 ? "is" : "are"} fine.`;
  const verdict = `${headline}${measured ? ":" : " —"} ${detail}`;
  const extra = notOpened ? `${n(notOpened, "page")} ${notOpened === 1 ? "was" : "were"} not opened in this period, so there is nothing to say about ${notOpened === 1 ? "it" : "them"} yet.` : "";
  // the failing-requests group: a backend restart is called out once
  const err = groups.find((g) => g.kind === "errors");
  let restartNote = "";
  if (err) {
    const atRestart = err.pages.filter((p) => p.resolve.restartAt && p.resolve.noReply);
    const real = err.pages.filter((p) => !p.resolve.noReply);
    if (atRestart.length) {
      restartNote = `${atRestart.length} of ${n(err.pages.length, "page")} failed at the backend restart on ${fmtDT(atRestart[0].resolve.restartAt)} (the request got no reply). Failures at a restart clear themselves — if they do not repeat without one, no change is needed.`;
      if (real.length) restartNote += ` ${real.map((p) => p.name).join(", ")} ${real.length === 1 ? "is" : "are"} different: ${real.length === 1 ? "its request" : "their requests"} returned a real error.`;
    }
  }
  return { rows, groups, problem, fine, measured, notOpened, counts: { critical: c.critical || 0, slow: c.slow || 0, warning: c.warning || 0, healthy: c.healthy || 0 }, headline, detail, verdict, extra, restartNote };
}

/** The summary as plain text for the clipboard. `only` (a Set of routes) limits it to the picked pages. */
function summaryText(s, { title, only }) {
  const md = false; // the window has no file download — the fix prompt writes the file
  const L = [];
  const h = (t) => (md ? `## ${t}` : t.toUpperCase());
  const groups = only ? s.groups.map((g) => ({ ...g, pages: g.pages.filter((p) => only.has(p.route)) })).filter((g) => g.pages.length) : s.groups;
  L.push(md ? `# ${title}` : title, "", only ? `${n(groups.reduce((a, g) => a + g.pages.length, 0), "picked page")} of the ${n(s.problem.length, "page")} that need attention.` : s.verdict + (s.extra ? ` ${s.extra}` : ""), "");
  for (const g of groups) {
    L.push(h(`${g.title} (${g.pages.length})`));
    if (g.kind === "errors" && s.restartNote) L.push(md ? `> ${s.restartNote}` : s.restartNote);
    for (const p of g.pages) {
      L.push(`- ${md ? `**${p.name}**` : p.name} (${p.route}) · ${STATUS[p.status]?.label || p.status} — ${p.resolve.problem}`);
      L.push(`  Do: ${p.resolve.action}`);
    }
    L.push("");
  }
  if (!only && s.fine.length) { L.push(h(`Fine (${s.fine.length})`)); L.push(md ? s.fine.map((p) => `- ${p.name} · P95 ${fmtS(p.p95)}`).join("\n") : s.fine.map((p) => `${p.name} · P95 ${fmtS(p.p95)}`).join(", ")); L.push(""); }
  return L.join("\n");
}

/** The Problem summary window. `prompt` is the Pages tab's useAiPrompt() — the fix prompt opens on top. */
export function ProblemSummaryModal({ open, onClose, ctx, prompt }) {
  const { orgParam, org, period, live, openPage, isAll } = ctx;
  const { organizations } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(() => new Set()); // routes ticked in the window; empty = every problem page
  const orgLabel = isAll || org === "all" ? "All organizations" : (organizations || []).find((o) => String(o._id) === String(org))?.name || "Selected organization";
  const title = `Problem summary · ${PERIOD[period] || period} · ${orgLabel}`;

  // every measured page of the scope for the period (the registry has ~40 rows) — refetched on the live tick while open
  useEffect(() => {
    if (!open) { setData(null); setError(""); return; }
    let alive = true;
    api.get("/page-performance/pages" + qs({ page: 1, pageSize: 100, sort: "p95", dir: "desc", period, organization: orgParam, measured: "1" }))
      .then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [open, period, orgParam, live]);
  // a page that is no longer a problem (the live refetch) drops out of the picked set
  useEffect(() => { if (data) setPicked((prev) => { const live = new Set((data.rows || []).filter((r) => r.resolve && r.resolve.kind !== "ok").map((r) => r.route)); const next = new Set([...prev].filter((r) => live.has(r))); return next.size === prev.size ? prev : next; }); }, [data]);
  useEffect(() => { if (!open) setPicked(new Set()); }, [open]);

  const s = data ? summarise(data) : null;
  // nothing ticked = every problem page (the behaviour before the tick boxes)
  const chosen = s ? (picked.size ? s.problem.filter((p) => picked.has(p.route)) : s.problem) : [];
  const only = picked.size ? picked : null;
  const count = picked.size ? ` (${picked.size})` : "";
  const toggle = (route) => setPicked((prev) => { const nx = new Set(prev); nx.has(route) ? nx.delete(route) : nx.add(route); return nx; });
  const toggleGroup = (g) => setPicked((prev) => { const nx = new Set(prev); const all = g.pages.every((p) => prev.has(p.route)); g.pages.forEach((p) => (all ? nx.delete(p.route) : nx.add(p.route))); return nx; });
  const copy = async () => {
    try { await navigator.clipboard.writeText(summaryText(s, { title: `Page Performance — ${title} · ${fmtDT(new Date())}`, only })); toast.success(`Summary copied to clipboard${picked.size ? ` (${n(picked.size, "page")})` : ""}.`); }
    catch { toast.error("Copy failed", "Select the text and copy it manually."); }
  };
  const promptAll = () => {
    const pages = chosen.slice(0, 20);
    if (chosen.length > 20) toast.info("First 20 pages", "The prompt covers the first 20 pages.");
    prompt.generate(pages);
  };
  const go = (route) => { onClose(); openPage(route); };
  const Check = ({ on, some, onClick, title: t }) => (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} title={t} aria-pressed={on}
      className={`w-[15px] h-[15px] rounded border shrink-0 grid place-items-center text-[10px] font-extrabold leading-none ${on || some ? "bg-brand border-brand text-white" : "bg-bg border-line2 hover:border-brand/60"}`}>{on ? "✓" : some ? "–" : ""}</button>
  );

  return (
    <Modal open={open} onClose={onClose} size="xl" title={title}
      footer={s ? (
        <>
          <span className="mr-auto text-[11.5px] text-muted self-center">Built from the same figures as the table — nothing new is stored. Updates live like the table.</span>
          <button onClick={copy} className="btn-ghost inline-flex items-center gap-2">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 012-2h8" /></svg>
            Copy summary{count}
          </button>
          {chosen.length > 0 && <button onClick={promptAll} className="btn-primary inline-flex items-center gap-2"><Bulb className="w-4 h-4" /> Fix prompt for the {picked.size ? `${n(picked.size, "picked page")}` : n(chosen.length, "page")}</button>}
        </>
      ) : null}>
      {error ? <p className="text-sm text-danger py-4">{error}</p> : !s ? (
        <div className="py-10 flex flex-col items-center gap-3 text-muted"><Spinner /><span className="text-sm">Reading the pages…</span></div>
      ) : (
        <div className="space-y-3.5">
          {/* the verdict */}
          <div className="flex items-start gap-3 rounded-xl border border-line2 bg-surface2 px-3.5 py-3">
            <span className={`w-11 h-11 rounded-xl grid place-items-center text-xl font-bold shrink-0 ${s.problem.length ? "bg-danger/15 text-danger" : "bg-ok/15 text-ok"}`}>{s.problem.length ? "!" : "✓"}</span>
            <div>
              <p className="text-[15px] font-bold text-ink">{s.headline}</p>
              <p className="text-[12.5px] text-dim leading-relaxed mt-0.5">{s.detail}{s.extra ? ` ${s.extra}` : ""}</p>
            </div>
          </div>
          {/* pick pages, then act on them — nothing picked means every problem page */}
          {s.problem.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-brand/35 bg-brand/8 px-3 py-2">
              <Check on={picked.size === s.problem.length} some={picked.size > 0} onClick={() => setPicked(picked.size === s.problem.length ? new Set() : new Set(s.problem.map((p) => p.route)))} title="Pick every page that needs attention" />
              <span className="text-[12.5px] font-bold text-ink">{picked.size ? `${picked.size} of ${n(s.problem.length, "page")} picked` : `${n(s.problem.length, "page")} need attention`}</span>
              {picked.size > 0 && <span className="text-[12px] text-muted">· {s.problem.filter((p) => picked.has(p.route)).slice(0, 3).map((p) => p.name).join(", ")}{picked.size > 3 ? ` and ${picked.size - 3} more` : ""}</span>}
              {picked.size < s.problem.length && <button type="button" onClick={() => setPicked(new Set(s.problem.map((p) => p.route)))} className="text-[11.5px] font-semibold text-brand hover:underline">Pick all {s.problem.length}</button>}
              {picked.size > 0 && <button type="button" onClick={() => setPicked(new Set())} className="text-[11.5px] font-semibold text-brand hover:underline">Clear</button>}
              <span className="flex-1" />
              <button type="button" onClick={promptAll} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-brand/45 bg-surface text-brand text-[11.5px] font-bold hover:bg-brand/10"><Bulb className="w-3.5 h-3.5" /> Fix prompt{count}</button>
              <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-line bg-surface2 text-dim text-[11.5px] font-bold hover:text-ink">⧉ Copy{count}</button>
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[["critical", "Critical — act now", "text-danger"], ["slow", "Slow — over the limit", "text-[#ea580c]"], ["warning", "Warning — watch", "text-warn"], ["healthy", "Healthy — nothing to do", "text-ok"]].map(([k, label, cls]) => (
              <div key={k} className="rounded-lg border border-line bg-bg px-2.5 py-2"><p className={`text-lg font-extrabold leading-tight ${cls}`}>{s.counts[k]}</p><p className="text-[11px] text-muted">{label}</p></div>
            ))}
            <div className="rounded-lg border border-line bg-bg px-2.5 py-2"><p className="text-lg font-extrabold leading-tight text-ink">{s.notOpened}</p><p className="text-[11px] text-muted">Not opened this period</p></div>
          </div>

          {/* one group per kind of problem */}
          {s.groups.map((g) => (
            <div key={g.kind} className="rounded-xl border border-line overflow-hidden">
              <div className="flex items-center gap-2.5 px-3 py-2.5 bg-surface2 border-b border-line">
                <Check on={g.pages.every((p) => picked.has(p.route))} some={g.pages.some((p) => picked.has(p.route))} onClick={() => toggleGroup(g)} title={`Pick every page in "${g.title}"`} />
                <span className={`w-[26px] h-[26px] rounded-lg grid place-items-center text-[13px] shrink-0 ${g.cls}`}>{g.glyph}</span>
                <span className="text-[13.5px] font-bold text-ink">{g.title}</span>
                <span className="text-[11px] text-muted">{n(g.pages.length, "page")}</span>
                <span className="ml-auto text-right text-[12px] text-dim max-w-[52%] hidden md:block">{g.explain}</span>
              </div>
              {g.kind === "errors" && s.restartNote && <p className="mx-3 my-2.5 border-l-[3px] border-warn bg-warn/10 rounded-r-lg px-3 py-2 text-[12px] text-ink">{s.restartNote}</p>}
              {g.pages.map((p) => (
                <div key={p.route} className={`grid sm:grid-cols-[16px_190px_1fr_auto] gap-3 px-3 py-2.5 border-b border-line last:border-b-0 items-start ${picked.has(p.route) ? "bg-brand/5" : ""}`}>
                  <Check on={picked.has(p.route)} onClick={() => toggle(p.route)} title="Pick this page" />
                  <div className="min-w-0"><span className="font-semibold text-ink">{p.name}</span> <StatusBadge status={p.status} /><span className="block text-[11px] font-mono text-muted truncate">{p.route}</span></div>
                  <div className="min-w-0">
                    <p className="text-[12.5px] text-ink leading-snug">{p.resolve.problem}</p>
                    <p className="text-[12px] text-dim leading-snug mt-1"><span className="text-ok font-bold">Do:</span> {p.resolve.action}</p>
                  </div>
                  <div className="flex gap-1.5 flex-wrap sm:justify-end">
                    <button type="button" onClick={() => prompt.generate([p])} className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-brand/40 text-brand text-[11px] font-bold hover:bg-brand/10"><Bulb className="w-3 h-3" /> Fix prompt</button>
                    <button type="button" onClick={() => go(p.route)} className="inline-flex items-center h-6 px-2 rounded-md border border-line text-dim text-[11px] font-semibold hover:text-ink">Open page →</button>
                  </div>
                </div>
              ))}
            </div>
          ))}

          {/* the fine ones */}
          {s.fine.length > 0 && (
            <div className="rounded-xl border border-line overflow-hidden">
              <div className="flex items-center gap-2.5 px-3 py-2.5 bg-surface2 border-b border-line">
                <span className="w-[26px] h-[26px] rounded-lg grid place-items-center text-[13px] shrink-0 bg-ok/15 text-ok">✓</span>
                <span className="text-[13.5px] font-bold text-ink">Fine — nothing to do</span>
                <span className="text-[11px] text-muted">{n(s.fine.length, "page")}</span>
                <span className="ml-auto text-[12px] text-dim hidden md:block">Within every limit for the period · no tick boxes — there is nothing to fix</span>
              </div>
              <div className="px-3 py-2.5 text-[12px] leading-relaxed">
                {s.fine.map((p) => <button key={p.route} type="button" onClick={() => go(p.route)} className="inline-block rounded-md border border-line bg-bg px-2 py-0.5 mr-1.5 mb-1.5 text-ink hover:border-brand/40" title="Open the page view">{p.name} <span className="text-muted">· {fmtS(p.p95)}</span></button>)}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
