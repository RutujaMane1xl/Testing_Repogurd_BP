import { useState } from "react";
import { api, qs } from "../../api.js";
import { Modal, Spinner, useToast } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import { fmtN } from "./shared.jsx";

// Page Performance — "How to resolve" and the AI fix prompt.
//
//   <ResolveCell>   the one-line suggestion a page row carries (`row.resolve`,
//                   from services/pagePerf/resolve.js): what to do, why, and
//                   the AI fix prompt button.
//   useAiPrompt()   state + actions for the prompt: POST /pages/ai-prompt for
//                   one page or many, copy, download, open claude.ai.
//   <AiPromptModal> the window that shows the generated Markdown — the same
//                   layout as the Form Validation Audit's AI fix prompt.
//
// Suggestions only: nothing here edits code or changes what is measured.

/* small inline lightbulb (not in icons.jsx — the same as the form audit's) */
export function Bulb({ className = "w-4 h-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z" />
    </svg>
  );
}

// The kind of bottleneck → its glyph and colour.
const KIND = {
  ok: { glyph: "✓", cls: "bg-ok/15 text-ok" },
  errors: { glyph: "✕", cls: "bg-danger/15 text-danger" },
  db: { glyph: "▤", cls: "bg-danger/15 text-danger" },
  api: { glyph: "◆", cls: "bg-warn/15 text-warn" },
  network: { glyph: "⇅", cls: "bg-surface2 text-dim" },
  render: { glyph: "▣", cls: "bg-brand/15 text-brand" },
  tail: { glyph: "◔", cls: "bg-warn/15 text-warn" },
  lcp: { glyph: "◷", cls: "bg-brand/15 text-brand" },
  ttfb: { glyph: "⏱", cls: "bg-warn/15 text-warn" },
  baseline: { glyph: "≈", cls: "bg-surface2 text-dim" },
};
const LINK_LABEL = { apis: "See the API calls", queries: "See the database commands" };

/** The suggestion as one line of text — exports. */
export const resolveText = (r) => (r ? `${r.text}${r.why ? ` — ${r.why}` : ""}` : "");

/** Where the page view should scroll to after "See the API calls / database commands" (set by the cell, read once by the page view). */
export const detailAnchor = { id: null };

/** The "How to resolve" cell: instruction, reason and actions. */
export function ResolveCell({ row, onOpen, onPrompt }) {
  const r = row.resolve;
  if (!r) return <span className="text-muted text-xs">—</span>;
  const k = KIND[r.kind] || KIND.baseline;
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return (
    <div className="flex items-start gap-2 min-w-[300px] max-w-[460px]" title={resolveText(r)}>
      <span className={`w-[22px] h-[22px] rounded-md grid place-items-center text-[12px] shrink-0 mt-px ${k.cls}`}>{k.glyph}</span>
      <div className="min-w-0">
        <p className={`text-[12.5px] leading-snug ${r.kind === "ok" ? "text-dim font-medium" : "text-ink font-semibold"}`}>{r.text}</p>
        {r.why && <p className="text-[11px] text-muted leading-snug mt-0.5"><span className="text-dim font-semibold">Why:</span> {r.why}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px]">
          {r.kind !== "ok" && (
            <button type="button" onClick={stop(onPrompt)} title="Write the whole fix request for this page — copy it into Claude"
              className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-brand/40 text-brand font-bold hover:bg-brand/10">
              <Bulb className="w-3 h-3" /> AI fix prompt
            </button>
          )}
          <button type="button" onClick={stop(() => onOpen(null))} className="text-brand font-semibold hover:underline">Open page →</button>
          {r.link && LINK_LABEL[r.link] && <button type="button" onClick={stop(() => onOpen(r.link))} className="text-brand font-semibold hover:underline">{LINK_LABEL[r.link]}</button>}
        </div>
      </div>
    </div>
  );
}

/** The AI fix prompt: state and actions (generate for one page or many, copy, download). */
export function useAiPrompt({ orgParam, period, compare }) {
  const toast = useToast();
  const [ai, setAi] = useState(null); // { loading, title } | { markdown, refined, filename, title, pages, period } | { error, title }
  const generate = async (pages) => {
    const routes = pages.map((p) => (typeof p === "string" ? p : p.route));
    const title = pages.length === 1 ? (typeof pages[0] === "string" ? pages[0] : `${pages[0].name} · ${pages[0].route}`) : `${pages.length} pages`;
    setAi({ loading: true, title });
    try {
      const res = await api.post("/page-performance/pages/ai-prompt" + qs({ period, compare, organization: orgParam }), { routes });
      setAi({ loading: false, title: res.pages?.length === 1 ? `${res.pages[0].name} · ${res.pages[0].route}` : title, markdown: res.markdown || "", refined: !!res.refined, filename: res.filename || "page-speed-fixes.md", pages: res.pages || [], period: res.period });
    } catch (e) { setAi({ loading: false, title, error: e.message }); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(ai.markdown); toast.success("Prompt copied to clipboard."); }
    catch { toast.error("Copy failed", "Select the text and copy it manually."); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([ai.markdown], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = ai.filename || "page-speed-fixes.md"; a.click(); URL.revokeObjectURL(url);
    toast.success(`Downloaded ${ai.filename}.`);
  };
  return { ai, generate, copy, download, close: () => setAi(null) };
}

const PERIOD = { today: "Today", "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", custom: "Custom range" };

/** The prompt window — copy the text into claude.ai (or Claude Code) and send it. */
export function AiPromptModal({ prompt }) {
  const { ai, copy, download, close } = prompt;
  const loads = ai?.pages?.reduce((s, p) => s + (p.loads || 0), 0);
  return (
    <Modal open={!!ai} onClose={close} size="xl" title="AI fix prompt"
      footer={ai && !ai.loading && !ai.error ? (
        <>
          <span className="mr-auto text-[11.5px] text-muted self-center">{ai.pages?.length > 1 ? "One document: the rules once at the top, then one section per page." : "Suggestion only — nothing is sent anywhere until you paste it."}</span>
          <button onClick={copy} className="btn-ghost inline-flex items-center gap-2">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 012-2h8" /></svg>
            Copy prompt
          </button>
          <button onClick={download} className="btn-ghost inline-flex items-center gap-2"><Icon name="download" className="w-4 h-4" /> Download .md</button>
          <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex items-center gap-2" title="Opens claude.ai in a new tab — paste the copied prompt there"><Icon name="link" className="w-4 h-4" /> Open claude.ai</a>
        </>
      ) : null}>
      {ai && (ai.loading ? (
        <div className="py-10 flex flex-col items-center gap-3 text-muted"><Spinner /><span className="text-sm">Generating the fix prompt for {ai.title}…</span></div>
      ) : ai.error ? (
        <p className="text-sm text-danger py-4">Could not generate the prompt: {ai.error}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-brand/10 text-brand font-semibold"><Bulb className="w-3.5 h-3.5" /> {ai.title}</span>
            <span className="text-muted">{ai.refined ? "Refined by AI" : "Generated locally — AI not applied"}</span>
            {ai.period && <span className="text-muted">· Period: {PERIOD[ai.period.key] || ai.period.key}{loads != null ? ` · ${fmtN(loads)} page load${loads === 1 ? "" : "s"}` : ""}</span>}
          </div>
          <div className="flex items-start gap-2 text-[12px] text-muted rounded-lg bg-surface2 border border-line px-3 py-2">
            <Icon name="shield" className="w-3.5 h-3.5 mt-0.5 text-ok shrink-0" />
            Suggestion only — this prompt does not change your code, and its rules forbid altering business logic. It contains the page's figures, API calls and database commands from RepoGuard; no source code is included.
          </div>
          <div className="grid sm:grid-cols-3 gap-2 text-[12px]">
            {[["1 · Copy prompt", "The whole text below goes to your clipboard."], ["2 · Open Claude", "claude.ai — or Claude Code in the project folder, which can then read the files itself."], ["3 · Paste and send", "Add “here is the code” and attach or open the files named under Tasks."]].map(([h, d]) => (
              <div key={h} className="rounded-lg border border-line bg-bg px-3 py-2 text-dim"><p className="text-ink font-semibold text-[12.5px] mb-0.5">{h}</p>{d}</div>
            ))}
          </div>
          <pre className="max-h-[48vh] overflow-auto rounded-xl border border-line bg-bg p-4 text-[12px] font-mono text-ink whitespace-pre-wrap break-words">{ai.markdown}</pre>
        </div>
      ))}
    </Modal>
  );
}
