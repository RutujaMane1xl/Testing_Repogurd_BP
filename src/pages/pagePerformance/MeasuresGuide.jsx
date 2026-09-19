import { useEffect, useRef, useState } from "react";
import { api } from "../../api.js";
import { Modal } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";

// "How Page Performance measures things" — the guide modal opened from the
// page's How-it-works panel, the Thresholds & Rules card and the Page Detail
// tiles: how the module works end to end, then every figure with its full
// form, what it means, how RepoGuard records it, its limits and where it
// shows. The limits and rule figures are the live global settings.
const DEFAULT_T = { pageLoad: { warning: 2, slow: 3, critical: 4 }, ttfb: { warning: 0.8, slow: 1.2, critical: 1.5 }, lcp: { warning: 2.5, slow: 3.2, critical: 4 }, api: { warning: 1, slow: 2, critical: 3 }, db: { warning: 0.5, slow: 1, critical: 2 }, errorRate: { warning: 2, slow: 3.5, critical: 5 }, degradation: { warning: 50, slow: 100, critical: 150 } };
const DEFAULT_R = { windowMinutes: 5, consecutiveMinutes: 5, warningMinutes: 10, minLoads: 5, resolveMinutes: 15, cooldownMinutes: 30, escalationMinutes: 60, recoveryEmail: true };

const TOC = [
  ["How it works", [["how", "⚙", "End to end"], ["load", "P95", "Page load time"], ["pct", "AVG", "Average and percentiles"], ["loads", "#", "Page loads and users"]]],
  ["What the browser measured", [["ttfb", "TTFB", "Time To First Byte"], ["fcp", "FCP", "First Contentful Paint"], ["lcp", "LCP", "Largest Contentful Paint"], ["cls", "CLS", "Cumulative Layout Shift"], ["inp", "INP", "Interaction to Next Paint"]]],
  ["Behind the page", [["api", "API", "API response time"], ["size", "KB", "API response size"], ["db", "DB", "Database query time"], ["parts", "%", "Where the time goes"], ["err", "ERR", "Error rate"], ["base", "Δ", "Degradation from baseline"]]],
  ["Rules", [["status", "●", "Status colours"], ["rules", "⏱", "How detection works"]]],
];

const s = (v) => `${Number(v).toFixed(1)} s`;
const Levels = ({ t, unit = "s", healthy }) => {
  const f = (v) => (unit === "s" ? s(v) : `${v} ${unit}`);
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <Lv tone="ok">{healthy || `Healthy ≤ ${f(t.warning)}`}</Lv><Lv tone="warn">Warning &gt; {f(t.warning)}</Lv><Lv tone="slow">Slow &gt; {f(t.slow)}</Lv><Lv tone="danger">Critical &gt; {f(t.critical)}</Lv>
    </span>
  );
};
const LV = { ok: "bg-ok/15 text-ok", warn: "bg-warn/15 text-warn", slow: "text-[#ea580c]", danger: "bg-danger/15 text-danger" };
const Lv = ({ tone, children }) => <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${LV[tone]}`} style={tone === "slow" ? { background: "rgba(234,88,12,.15)" } : undefined}>{children}</span>;
const Code = ({ children }) => <code className="font-mono text-[11.5px] bg-surface2 border border-line rounded px-1 text-ink">{children}</code>;
const FF = ({ children }) => <span className="inline-block rounded-full bg-brand/15 text-brand text-[11px] font-semibold px-2.5 py-0.5">{children}</span>;
const Tag = ({ children, alert }) => <span className={`inline-block rounded-full border text-[10px] font-bold uppercase tracking-wider px-2 py-px ${alert ? "border-transparent bg-danger/15 text-danger" : "border-line bg-surface2 text-muted"}`}>{children}</span>;
const Row = ({ label, children }) => <><dt className="text-[11px] font-semibold uppercase tracking-wider text-muted pt-0.5">{label}</dt><dd className="m-0 text-[12.5px] text-dim leading-relaxed">{children}</dd></>;
const Rows = ({ children }) => <dl className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-x-4 gap-y-2 mt-3">{children}</dl>;
const Note = ({ children }) => <div className="mt-3 border-l-[3px] border-brand bg-brand/10 rounded-r-lg px-3 py-2 text-[12.5px] text-ink leading-relaxed">{children}</div>;

function Section({ id, title, ff, tags, children }) {
  return (
    <section id={`guide-${id}`} data-guide={id} className="py-4 border-b border-line last:border-b-0 scroll-mt-16">
      <h3 className="m-0 text-[15px] font-bold text-ink flex items-center gap-2 flex-wrap">{title}{ff && <FF>{ff}</FF>}{tags}</h3>
      {children}
    </section>
  );
}

export default function MeasuresGuide({ open, onClose, initial }) {
  const [settings, setSettings] = useState(null);
  const [active, setActive] = useState("how");
  const bodyRef = useRef(null);
  useEffect(() => { if (open && !settings) api.get("/page-performance/settings").then(setSettings).catch(() => {}); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => go(initial || "how", "auto"), 30);
    return () => clearTimeout(t);
  }, [open, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  // the term list follows the section in view
  useEffect(() => {
    if (!open || !bodyRef.current) return;
    const obs = new IntersectionObserver((entries) => { const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (top) setActive(top.target.dataset.guide); }, { rootMargin: "-10% 0px -70% 0px" });
    bodyRef.current.querySelectorAll("section[data-guide]").forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [open, settings]);
  const go = (id, behavior = "smooth") => { document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior, block: "start" }); setActive(id); };
  if (!open) return null;
  const t = settings?.global?.thresholds || DEFAULT_T, R = settings?.global?.rules || DEFAULT_R, retention = settings?.global?.retentionDays || 30;

  return (
    <Modal open={open} onClose={onClose} size="xl" title={<span className="flex items-center gap-2.5"><span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand"><Icon name="info" className="w-4 h-4" /></span><span><span className="block">How Page Performance measures things</span><span className="block text-[11.5px] font-normal text-muted">Every figure with its full form, what it means, how RepoGuard records it and where you see it — click a term on the left.</span></span></span>}
      footer={<><span className="text-[11.5px] text-muted mr-auto">Limits and rule figures shown are the current global settings (Thresholds &amp; Rules).</span><button className="btn-ghost" onClick={onClose}>Close</button></>}>
      <div className="grid md:grid-cols-[220px_1fr] gap-5 -m-5">
        <nav className="md:sticky md:top-[65px] md:self-start md:max-h-[calc(90vh-140px)] overflow-auto bg-surface2/60 border-r border-line p-2 md:p-3 flex md:block gap-1 overflow-x-auto">
          {TOC.map(([group, items]) => (
            <div key={group} className="flex md:block gap-1 shrink-0">
              <p className="hidden md:block text-[10.5px] font-bold uppercase tracking-wider text-muted mt-2 mb-1 px-2">{group}</p>
              {items.map(([id, code, label]) => (
                <button key={id} type="button" onClick={() => go(id)} className={`flex items-center gap-2 w-auto md:w-full text-left rounded-lg px-2.5 py-1.5 text-[12.5px] whitespace-nowrap transition ${active === id ? "bg-brand/15 text-brand font-semibold" : "text-dim hover:text-ink hover:bg-surface"}`}>
                  <span className={`font-mono text-[10.5px] font-bold min-w-[34px] ${active === id ? "text-brand" : "text-muted"}`}>{code}</span>{label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div ref={bodyRef} className="min-w-0 px-5 md:pl-0 md:pr-6 pb-4">

          <Section id="how" title="How it works, end to end" ff="nothing to install">
            <ol className="mt-3 grid sm:grid-cols-2 xl:grid-cols-3 gap-2 list-none p-0 m-0">
              {[
                ["1 · Measured in the browser", "Every page a signed-in user opens is timed by RepoGuard's own frontend: when it was opened, when its API calls finished, when it settled and what the browser painted."],
                ["2 · Sent in the background", `Reports are batched and posted to POST /api/page-performance/track after the page has rendered — a page is never slowed down, and a failed report changes nothing for the user.`],
                ["3 · Stored per organization", "Every load is saved with the organization the user was working in. Reads are scoped by the same tenant plugin as scans and bugs — one organization's figures never include another's."],
                [`4 · Shown in the tabs`, `Overview, Organizations, Pages and Page Detail read those loads: raw loads for ${retention} days, a daily history for 13 months after that.`],
                ["5 · Checked every minute", `The monitor compares each organization × page's P95 over the last ${R.windowMinutes} minutes with its limits; a run of minutes over a limit opens an incident (see How detection works).`],
                ["6 · Emailed", `An incident emails the alert recipients (Settings & Recipients): the alert, an escalation if it stays open, a recovery email when the page is back to normal.`],
              ].map(([h, txt]) => <li key={h} className="rounded-lg border border-line bg-surface2/60 px-3 py-2.5"><b className="block text-[12.5px] text-ink mb-0.5">{h}</b><span className="text-[12px] text-dim leading-relaxed">{txt}</span></li>)}
            </ol>
          </Section>

          <Section id="load" title="Page load time" ff="the alert figure" tags={<Tag alert>status &amp; alerts</Tag>}>
            <Rows>
              <Row label="What it is">How long a page took to open: from the moment the user navigated until the page <b className="text-ink">settled</b> — every API call it made has finished, nothing new started for 500 ms, and the next frame was painted. A full load (first open, F5) starts at the browser's navigation start; an in-app navigation starts at the route change.</Row>
              <Row label="How it is measured">By RepoGuard's own frontend (<Code>utils/pagePerfTracker.js</Code>): it watches the route and wraps <Code>fetch</Code> to know when the page's <Code>/api</Code> calls start and finish. A page is reported at the latest after 20 s.</Row>
              <Row label="Figure used"><b className="text-ink">P95</b> over a rolling {R.windowMinutes}-minute window, per organization × page — see <button type="button" className="text-brand font-semibold" onClick={() => go("pct")}>percentiles</button>.</Row>
              <Row label="Limits"><Levels t={t.pageLoad} /></Row>
              <Row label="Where you see it">Overview tiles and chart · Pages table (Avg, P50, P95, P99) · Page Detail tiles · every incident and alert email.</Row>
            </Rows>
          </Section>

          <Section id="pct" title="Average and percentiles" ff="Avg · P50 · P75 · P95 · P99">
            <p className="mt-2 text-[12.5px] text-dim">Take every open of a page in the period and sort them from fastest to slowest. A percentile is the time at a given position in that line:</p>
            <div className="flex items-end gap-[3px] h-14 mt-2.5">
              {[20, 24, 26, 28, 30, 32, 33, 35, 36, 38, 40, 42, 44, 47, 50, 54, 58, 64, 78, 100].map((h, i) => <span key={i} className="flex-1 rounded-t" style={{ height: `${h}%`, background: i === 18 ? "rgb(var(--c-danger))" : "rgb(var(--c-accent))", opacity: i === 19 ? .45 : i === 18 ? 1 : i === 9 || i === 14 ? .75 : .35 }} />)}
            </div>
            <div className="flex justify-between text-[11px] text-muted mt-1"><span>fastest open</span><span>P50 — half were faster</span><span>P75</span><span className="text-danger font-semibold">P95 — 19 of 20 were faster</span><span>slowest</span></div>
            <Rows>
              <Row label="Average">All the times added up and divided by their number — the typical experience, but one very slow open can pull it up.</Row>
              <Row label="P50 (median)">Half of the opens were faster than this.</Row>
              <Row label="P75">Three of every four opens were faster. Used for LCP and INP, as the web-vitals standard does.</Row>
              <Row label="P95"><b className="text-ink">19 of every 20 opens were faster; only the slowest 1 in 20 took longer.</b> Status and alerts use it: it shows the slow experience real users get without being thrown off by one freak open.</Row>
              <Row label="P99">99 of 100 were faster — the very worst case.</Row>
            </Rows>
          </Section>

          <Section id="loads" title="Page loads and users" ff="what is counted">
            <Rows>
              <Row label="Page load">Every time a page is opened — a full browser load or an in-app navigation. Switching tabs inside one page (the URL's <Code>?tab=</Code>) is not a new load; a page is keyed by its path only.</Row>
              <Row label="Full load vs in-app"><b className="text-ink">Full loads</b> (first open, refresh) also carry the browser figures below — TTFB, FCP, LCP. <b className="text-ink">In-app navigations</b> carry the load time and the API calls.</Row>
              <Row label="Users">Distinct people who opened pages — the user is <b className="text-ink">hashed per day</b> on the server (id + day + a secret), so nobody is identified and the same person counts once per day.</Row>
              <Row label="Never recorded">Query strings, form values, passwords, tokens, file contents, findings, or the visitor's email address.</Row>
            </Rows>
          </Section>

          <Section id="ttfb" title="TTFB" ff="Time To First Byte" tags={<><Tag>full loads only</Tag><Tag alert>threshold</Tag></>}>
            <Rows>
              <Row label="What it is">The time between the browser asking for the page's HTML and receiving its <b className="text-ink">first byte</b> of reply — the network round trip plus the server's time to start answering. A slow TTFB means the server or the network is slow before anything can even be drawn.</Row>
              <Row label="How it is measured">Navigation Timing API: <Code>responseStart − requestStart</Code>. Only on full loads (an in-app navigation makes no document request).</Row>
              <Row label="Limits"><Levels t={t.ttfb} /> — P95 of full loads.</Row>
              <Row label="Where you see it">Pages table (TTFB) · Page Detail tile "TTFB (full loads)" · it feeds the page's status.</Row>
            </Rows>
          </Section>

          <Section id="fcp" title="FCP" ff="First Contentful Paint" tags={<><Tag>full loads only</Tag><Tag>informational</Tag></>}>
            <Rows>
              <Row label="What it is">When the browser painted the <b className="text-ink">first piece of content</b> — any text or image — the first sign of life the user sees after a blank screen.</Row>
              <Row label="How it is measured">Paint Timing API, the <Code>first-contentful-paint</Code> entry, in RepoGuard's frontend.</Row>
              <Row label="Good to know">Google's guide: good ≤ 1.8 s, poor &gt; 3 s. No limit in RepoGuard — shown for context.</Row>
              <Row label="Where you see it">Page Detail tile "FCP (full loads)".</Row>
            </Rows>
          </Section>

          <Section id="lcp" title="LCP" ff="Largest Contentful Paint" tags={<><Tag>full loads only</Tag><Tag alert>threshold</Tag></>}>
            <Rows>
              <Row label="What it is">When the <b className="text-ink">largest visible element</b> — the main content, usually the biggest table, chart or heading — finished painting. This is the moment the page "looks loaded" to a person.</Row>
              <Row label="How it is measured">Largest Contentful Paint API (<Code>largest-contentful-paint</Code> entries; the last one before the page settled counts).</Row>
              <Row label="Figure used"><b className="text-ink">P75</b> of full loads, as the web-vitals standard does.</Row>
              <Row label="Limits"><Levels t={t.lcp} /> — Google's "good" is ≤ 2.5 s, "poor" &gt; 4 s.</Row>
              <Row label="Where you see it">Pages table (LCP) · Page Detail tile "LCP P75 (full loads)" · it feeds the page's status.</Row>
            </Rows>
          </Section>

          <Section id="cls" title="CLS" ff="Cumulative Layout Shift" tags={<Tag>informational</Tag>}>
            <Rows>
              <Row label="What it is">How much the visible content <b className="text-ink">jumped around</b> while the page loaded — for example a table that pushes everything down when its data arrives, or a button that moves just as you click it. A score, not a time: 0 means nothing moved.</Row>
              <Row label="How it is measured">Layout Instability API: the sum of every unexpected shift (<Code>layout-shift</Code> entries; shifts right after the user's own input are ignored). One value per page session.</Row>
              <Row label="Good to know"><span className="inline-flex flex-wrap gap-1.5"><Lv tone="ok">good ≤ 0.1</Lv><Lv tone="warn">needs improvement ≤ 0.25</Lv><Lv tone="danger">poor &gt; 0.25</Lv></span></Row>
              <Row label="Where you see it">Page Detail tile "CLS".</Row>
            </Rows>
          </Section>

          <Section id="inp" title="INP" ff="Interaction to Next Paint" tags={<Tag>informational</Tag>}>
            <Rows>
              <Row label="What it is">How quickly the page <b className="text-ink">reacts</b> to a click, tap or key press: from the interaction until the next frame is drawn. A high INP is a page that feels "stuck" after you click.</Row>
              <Row label="How it is measured">Event Timing API (<Code>event</Code> entries): the slowest interaction of the page session; the Page Detail shows the P75 across loads.</Row>
              <Row label="Good to know"><span className="inline-flex flex-wrap gap-1.5"><Lv tone="ok">good ≤ 200 ms</Lv><Lv tone="warn">needs improvement ≤ 500 ms</Lv><Lv tone="danger">poor &gt; 500 ms</Lv></span></Row>
              <Row label="Where you see it">Page Detail tile "INP P75".</Row>
            </Rows>
          </Section>

          <Section id="api" title="API response time" ff='also "API request time"' tags={<Tag alert>threshold</Tag>}>
            <Rows>
              <Row label="What it is">How long <b className="text-ink">one API call</b> took as the browser sees it — from sending the request to receiving the last byte of the reply. It includes the network both ways and the server's work.</Row>
              <Row label="How it is measured">The frontend's <Code>fetch</Code> wrapper times every <Code>/api</Code> call the page makes (up to 40 per load). The backend adds three headers to every reply — <Code>X-RG-Server-Ms</Code> (its own time), <Code>X-RG-DB-Ms</Code> (time waiting for MongoDB) and <Code>X-RG-DB-Ops</Code> / <Code>X-RG-DB-Top</Code> (the commands, collection.command:ms only) — so each call can be split up.</Row>
              <Row label="The columns"><b className="text-ink">Avg</b> — average of one call · <b className="text-ink">P95</b> — 19 of 20 calls were faster · <b className="text-ink">First byte</b> — wait until the reply started (Resource Timing <Code>responseStart − requestStart</Code>) · <b className="text-ink">API time</b> — the server's own time, from the header · <b className="text-ink">Database</b> — the part of that spent in MongoDB · <b className="text-ink">Per load</b> — how many times the page calls it per open · <b className="text-ink">Errors</b> — calls with HTTP 4xx/5xx or no reply.</Row>
              <Row label="Limits"><Levels t={t.api} /> — P95 per endpoint.</Row>
              <Row label="Where you see it">Page Detail → "API calls on this page" · the alert email's "Slowest API calls".</Row>
            </Rows>
          </Section>

          <Section id="size" title="API response size" ff="Size" tags={<Tag>informational</Tag>}>
            <Rows>
              <Row label="What it is">How many bytes the API sent back for one call (the reply body, compressed as it travelled).</Row>
              <Row label="How it is measured">Resource Timing API: <Code>encodedBodySize</Code> (or <Code>transferSize</Code>) of the call.</Row>
              <Row label="Why it matters">Big replies take longer on slow connections and longer to render. A list reply of hundreds of KB is a candidate for paging or for returning fewer fields.</Row>
              <Row label="Where you see it">Page Detail → "API calls on this page" → Size.</Row>
            </Rows>
          </Section>

          <Section id="db" title="Database query time" ff="Database" tags={<Tag alert>threshold</Tag>}>
            <Rows>
              <Row label="What it is">The time an API call spent <b className="text-ink">waiting for MongoDB</b> — the sum of its commands (find, aggregate, count, update…).</Row>
              <Row label="How it is measured">On the server: the MongoDB driver's command monitoring reports every command's start and end; RepoGuard attributes them to the request that ran them and writes the total into the <Code>X-RG-DB-Ms</Code> header. "Slow database commands" lists them as <Code>collection.command</Code> with average, max and how often — <b className="text-ink">never the query's values</b>.</Row>
              <Row label="Limits"><Levels t={t.db} /> — P95 per API call.</Row>
              <Row label="Where you see it">Page Detail → "Slow database commands" and the Database column of the API calls · the alert email's "Slowest database commands" and "Where the time goes".</Row>
            </Rows>
          </Section>

          <Section id="parts" title="Where the time goes" ff="database · API work · network · render">
            <div className="flex h-3 rounded-full overflow-hidden mt-3"><span style={{ width: "60%", background: "rgb(var(--c-danger))" }} /><span style={{ width: "19%", background: "rgb(var(--c-warn))" }} /><span style={{ width: "6%", background: "rgb(var(--c-muted))" }} /><span style={{ width: "15%", background: "rgb(var(--c-accent))" }} /></div>
            <div className="flex flex-wrap gap-3.5 text-[11.5px] text-dim mt-1.5">{[["rgb(var(--c-danger))", "Database 3.8 s · 60 %"], ["rgb(var(--c-warn))", "API work 1.2 s · 19 %"], ["rgb(var(--c-muted))", "Network 0.4 s · 6 %"], ["rgb(var(--c-accent))", "Render 1.0 s · 15 %"]].map(([c, l]) => <span key={l} className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}</div>
            <Rows>
              <Row label="Database">The API calls' <Code>X-RG-DB-Ms</Code> added up — time waiting for MongoDB.</Row>
              <Row label="API work">The server's own time minus the database — the backend's processing.</Row>
              <Row label="Network">The call's duration minus the server's time — travel between browser and server.</Row>
              <Row label="Render">The page's load time minus the time its API calls were in flight — the browser drawing the page.</Row>
            </Rows>
            <Note>Averages per load for the period. The biggest part is the bottleneck — that is what the alert email names.</Note>
          </Section>

          <Section id="err" title="Error rate" ff="loads with a failed request" tags={<Tag alert>threshold</Tag>}>
            <Rows>
              <Row label="What it is">The share of page loads in which <b className="text-ink">at least one API call failed</b> — HTTP 4xx/5xx or no reply at all.</Row>
              <Row label="Limits"><Levels t={t.errorRate} unit="%" healthy={`Healthy ≤ ${t.errorRate.warning} %`} /></Row>
              <Row label="Where you see it">Pages and Organizations tables (Errors) · Page Detail tile · it feeds the page's status.</Row>
            </Rows>
          </Section>

          <Section id="base" title="Degradation from baseline" ff="slower than usual" tags={<Tag alert>threshold</Tag>}>
            <Rows>
              <Row label="What it is">How much slower the page's <b className="text-ink">average</b> is now than its own average over the <b className="text-ink">last 7 days</b> for the same organization. 100 % means twice as slow as usual.</Row>
              <Row label="Needs">At least 20 loads of history; before that the email says "not enough history yet".</Row>
              <Row label="Limits"><Levels t={t.degradation} unit="%" healthy={`Healthy ≤ ${t.degradation.warning} %`} /></Row>
              <Row label="Where you see it">Incident details (Baseline) · the alert email's "Normally opens in" and "▲ 200 %".</Row>
            </Rows>
          </Section>

          <Section id="status" title="Status colours" ff="Healthy · Warning · Slow · Critical">
            <Rows>
              <Row label="How a page gets its colour">The <b className="text-ink">worst</b> of: page load time P95, TTFB P95, LCP P75 and the error rate, each against its limits. An organization's colour is its worst page; the Overview's health bar counts pages by colour.</Row>
              <Row label="Overrides">An organization (Settings &amp; Recipients → edit) or a page (Pages → edit) may override any single limit; everything else inherits the global value on the Thresholds &amp; Rules tab.</Row>
            </Rows>
          </Section>

          <Section id="rules" title="How detection works" ff="the rules on the Thresholds & Rules tab">
            <ol className="mt-3 grid sm:grid-cols-2 xl:grid-cols-3 gap-2 list-none p-0 m-0">
              {[
                ["1 · Every minute", `for each organization × page with loads in the last ${R.windowMinutes} min`, "Evaluation window"],
                ["2 · Enough loads?", `fewer than ${R.minLoads} loads in the window → ignored`, "Minimum page loads"],
                ["3 · Over a limit?", `P95 over Critical / Slow for ${R.consecutiveMinutes} minutes in a row (Warning: ${R.warningMinutes})`, "Consecutive minutes"],
                ["4 · Incident + email", "opened with the level reached; the alert recipients are emailed", `no repeat for ${R.cooldownMinutes} min`],
                ["5 · Still open?", `after ${R.escalationMinutes} min the recipients are emailed again`, "Escalation"],
                ["6 · Recovery", `under Warning for ${R.resolveMinutes} min in a row → resolved${R.recoveryEmail !== false ? ", recovery email" : ""}`, "Minutes back under"],
              ].map(([h, txt, rule]) => <li key={h} className="rounded-lg border border-line bg-surface2/60 px-3 py-2.5"><b className="block text-[12.5px] text-ink mb-0.5">{h}</b><span className="text-[12px] text-dim leading-relaxed">{txt}</span><span className="block text-[11px] font-semibold text-brand mt-1">{rule}</span></li>)}
            </ol>
            <Note>A worse level reached while an incident is open (Slow → Critical) sends one more email even inside the cooldown. Minutes with no loads at all count as "under" for recovery.</Note>
          </Section>
        </div>
      </div>
    </Modal>
  );
}
