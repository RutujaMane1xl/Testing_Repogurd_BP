import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Card, Spinner, Field, Badge, useToast } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import { SectionTitle, fmtDT } from "./shared.jsx";

export const METRICS = [
  ["pageLoad", "Page load time", "s", "P95 of the window"],
  ["ttfb", "Time to first byte (TTFB)", "s", "P95 · full loads"],
  ["lcp", "Largest contentful paint (LCP)", "s", "P75 · full loads"],
  ["api", "API response", "s", "P95 per endpoint"],
  ["db", "Database query", "s", "P95 per API call"],
  ["errorRate", "Error rate", "%", "loads with a failed request"],
  ["degradation", "Degradation from baseline", "%", "vs the 7-day average"],
];
const LEVELS = ["warning", "slow", "critical"];
const GUIDE_ID = { pageLoad: "load", ttfb: "ttfb", lcp: "lcp", api: "api", db: "db", errorRate: "err", degradation: "base" }; // metric → guide section
const RULES = [
  ["windowMinutes", "Evaluation window (minutes)", "The P95 is computed over this rolling window, every minute, per organization × page."],
  ["consecutiveMinutes", "Consecutive minutes over Critical / Slow", "Minutes the P95 must stay over the level before an incident opens."],
  ["warningMinutes", "Consecutive minutes over Warning", ""],
  ["minLoads", "Minimum page loads in the window", "Below this the window is ignored (RepoGuard is a low-traffic admin app)."],
  ["resolveMinutes", "Minutes back under Warning to resolve", "Minutes with no loads count as under."],
  ["cooldownMinutes", "Notification cooldown (minutes)", "No repeat email for the same incident inside this."],
  ["escalationMinutes", "Escalation after (minutes)", "Still open after this → every System Admin is copied once."],
];

// Plain-language notes shown on the page — a line under every metric, the
// "Applies to" column in everyday words (the technical figure in brackets),
// and a "Means:" example under every rule that follows the values as they
// are typed. Text only: the ⓘ buttons still open the full guide.
const B = ({ children }) => <b className="text-ink font-semibold">{children}</b>;
const METRIC_NOTE = {
  pageLoad: <>From the click until the page is on screen and usable. <B>This is the one that sends emails.</B> 2 s is fine; over 4 s users start to give up.</>,
  ttfb: <>How long the server takes to <B>start</B> answering when someone refreshes the browser. Slow here = the server, not the page.</>,
  lcp: <>When the <B>biggest thing on the screen</B> appears after a refresh — what a user feels as "the page is there".</>,
  api: <>How long <B>one request</B> to the server takes, from asking to the full answer. Colours the "API calls on this page" table.</>,
  db: <>The part of a request spent <B>waiting for the database</B>. Slow here usually means a missing index.</>,
  errorRate: <>Opens where <B>at least one request failed</B> (error 500, no reply…). 5 % = 5 of every 100 opens. Colours the status; does not send an email.</>,
  degradation: <>How much slower than <B>this page's own usual speed</B> (its last 7 days). 100 % = twice as slow as usual. Used in the diagnosis.</>,
};
const APPLIES_PLAIN = (f) => ({
  pageLoad: ["The slowest 5 of 100 opens", `in the last ${f.rules.windowMinutes || "?"} minutes`],
  ttfb: ["Full reloads only", "the slowest 5 of 100"],
  lcp: ["Full reloads only", "3 of 4 opens faster"],
  api: ["Each request separately", ""],
  db: ["Inside each request", ""],
  errorRate: ["Share of opens", "with a failed request"],
  degradation: ["Against the 7-day average", ""],
});
const RULE_MEANS = {
  windowMinutes: (f) => `each minute-check looks at the opens of the last ${f.rules.windowMinutes || "?"} minutes.`,
  consecutiveMinutes: (f) => `${f.rules.consecutiveMinutes || "?"} minute-checks in a row must find the page over ${f.thresholds.pageLoad.slow || "?"} s (Slow) or ${f.thresholds.pageLoad.critical || "?"} s (Critical). It is minutes, not a count of slow opens or errors.`,
  warningMinutes: (f) => `Warning is less urgent, so it needs ${f.rules.warningMinutes || "?"} minutes in a row over ${f.thresholds.pageLoad.warning || "?"} s.`,
  minLoads: (f) => `fewer than ${f.rules.minLoads || "?"} opens in ${f.rules.windowMinutes || "?"} minutes is not a pattern — one person's slow open never alerts by itself.`,
  resolveMinutes: (f) => `after ${f.rules.resolveMinutes || "?"} calm minutes (under ${f.thresholds.pageLoad.warning || "?"} s, or nobody opened the page) the incident closes and the recovery email goes out.`,
  cooldownMinutes: (f) => `if the page gets worse again within ${f.rules.cooldownMinutes || "?"} minutes you are not emailed twice — it is recorded as "suppressed" in the Alerts tab.`,
  escalationMinutes: (f) => `an incident nobody fixed for ${f.rules.escalationMinutes || "?"} minutes is emailed once more, to every alert recipient.`,
};
const LEVEL_LEGEND = [["Healthy — under every limit", "bg-ok"], ["Warning — keep an eye on it", "bg-warn"], ["Slow — look into it soon", "bg-[#ea580c]"], ["Critical — act now", "bg-danger"]];

// Units, spelled out: a suffix inside every box, a badge next to the metric
// name, and an "over 2 seconds" line under each threshold that follows what
// is typed. Display only — the values are the same numbers as before.
const UNIT_BADGE = { s: "seconds", "%": "% of opens" };
const METRIC_BADGE = { degradation: "% slower" };
const LEVEL_HEAD = [["warning", "Warning", "amber when over this", "text-warn"], ["slow", "Slow", "orange when over this", "text-[#ea580c]"], ["critical", "Critical", "red when over this", "text-danger"]];
const RULE_UNIT = { windowMinutes: "min", consecutiveMinutes: "min in a row", warningMinutes: "min in a row", minLoads: "opens", resolveMinutes: "min in a row", cooldownMinutes: "min", escalationMinutes: "min" };
/** "over 2 seconds" · "over 0.8 s = 800 ms" · "over 5 of 100 opens" · "2× as slow as usual" — or nothing while the box is empty / not a number. */
function overLine(metric, unit, raw) {
  const v = Number(raw);
  if (raw === "" || !Number.isFinite(v)) return "";
  if (metric === "degradation") return `${(Math.round((1 + v / 100) * 10) / 10)}× as slow as usual`;
  if (unit === "%") return `over ${v} of 100 opens`;
  if (v > 0 && v < 1) return `over ${v} s = ${Math.round(v * 1000)} ms`;
  return `over ${v} second${v === 1 ? "" : "s"}`;
}
/** A number box with its unit inside it (the same .input styling, the unit as a suffix). */
function UnitInput({ value, onChange, unit, width = "w-20", inputMode = "decimal", maxLength = 8 }) {
  return (
    <span className="inline-flex items-stretch rounded-lg border border-line bg-bg focus-within:border-brand/60 focus-within:ring-2 focus-within:ring-brand/20 transition overflow-hidden">
      <input className={`input ${width} rounded-none border-0 bg-transparent text-right focus:ring-0 focus:border-0`} value={value} onChange={onChange} inputMode={inputMode} maxLength={maxLength} />
      <span className="inline-flex items-center px-2.5 border-l border-line bg-surface2 text-[12px] font-semibold text-dim whitespace-nowrap select-none">{unit}</span>
    </span>
  );
}

// Global thresholds and detection rules — what every organization and page
// inherits — plus the change log. Organization and page overrides live on
// their own rows (Settings tab / Edit page).
export default function ThresholdsTab({ ctx }) {
  const { openGuide } = ctx;
  const toast = useToast();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api.get("/page-performance/settings").then((s) => {
      if (!alive) return;
      setData(s);
      const th = {}; for (const [m] of METRICS) th[m] = { warning: String(s.global.thresholds[m].warning), slow: String(s.global.thresholds[m].slow), critical: String(s.global.thresholds[m].critical) };
      const rules = {}; for (const [k] of RULES) rules[k] = String(s.global.rules[k]);
      setForm({ thresholds: th, rules: { ...rules, recoveryEmail: !!s.global.rules.recoveryEmail } });
      setErrors({});
    }).catch((e) => alive && toast.error("Could not load settings", e.message));
    return () => { alive = false; };
  }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data || !form) return <div className="py-16 grid place-items-center"><Spinner className="w-6 h-6" /></div>;
  const setTh = (m, l, v) => setForm((f) => ({ ...f, thresholds: { ...f.thresholds, [m]: { ...f.thresholds[m], [l]: v } } }));
  const setRule = (k, v) => setForm((f) => ({ ...f, rules: { ...f.rules, [k]: v } }));
  const validate = () => {
    const e = {};
    for (const [m, label] of METRICS) {
      const v = LEVELS.map((l) => Number(form.thresholds[m][l]));
      if (v.some((x) => !Number.isFinite(x) || x < 0) || form.thresholds[m].warning === "") e[m] = `${label} needs three positive numbers.`;
      else if (!(v[0] <= v[1] && v[1] <= v[2])) e[m] = `${label}: Warning ≤ Slow ≤ Critical.`;
    }
    for (const [k, label] of RULES) { const x = Number(form.rules[k]); if (form.rules[k] === "" || !Number.isFinite(x) || x < 1) e[k] = `${label} must be a whole number of at least 1.`; }
    setErrors(e);
    return !Object.keys(e).length;
  };
  const save = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      await api.put("/page-performance/settings", { thresholds: form.thresholds, rules: form.rules });
      toast.success("Thresholds updated successfully.");
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Update failed", e.message); }
    finally { setSaving(false); }
  };
  const reset = () => {
    const th = {}; for (const [m] of METRICS) th[m] = { warning: String(data.defaults.thresholds[m].warning), slow: String(data.defaults.thresholds[m].slow), critical: String(data.defaults.thresholds[m].critical) };
    const rules = {}; for (const [k] of RULES) rules[k] = String(data.defaults.rules[k]);
    setForm({ thresholds: th, rules: { ...rules, recoveryEmail: true } });
  };

  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-5 gap-3 sm:gap-4">
        <Card className="lg:col-span-3" pad={false}>
          <div className="px-5 pt-4"><SectionTitle title="Thresholds — global defaults" sub='Every level starts above its value ("greater than"). Time rows are in seconds, the last two in percent. An organization (Settings tab) or a page (Edit page) may override any single value.'
            right={<button type="button" className="btn-ghost text-xs whitespace-nowrap" onClick={() => openGuide("load")} title="What every metric means and how it is measured"><Icon name="info" className="w-3.5 h-3.5 text-brand" /> How these are measured</button>} /></div>
          {/* how this page works — three steps, the one sentence that matters, the colour legend */}
          <div className="mx-5 mb-3 p-3.5 rounded-xl border border-brand/30 bg-brand/5">
            <p className="text-[12.5px] font-bold text-ink mb-2">💡 How this page works</p>
            <div className="grid sm:grid-cols-3 gap-3 text-[12px] text-dim">
              {[["Limits — how slow is \"slow\"", "Each row below is one thing that is measured. Three levels: over Warning → amber, over Slow → orange, over Critical → red."],
                ["Rules — how long before anyone is told", "The card on the right: a page must stay over a limit for some minutes in a row before an incident opens and an email goes out."],
                ["Who is told", `The alert recipients in Settings & Recipients. Today: ${data.global.adminRecipients?.length ? data.global.adminRecipients.join(", ") : "nobody set"}.`]].map(([t, d], i) => (
                <div key={t} className="flex gap-2 items-start"><span className="w-5 h-5 rounded-full bg-brand text-white grid place-items-center text-[11px] font-extrabold shrink-0">{i + 1}</span><span><b className="block text-ink font-semibold">{t}</b>{d}</span></div>
              ))}
            </div>
            <p className="text-[12px] text-dim mt-2.5"><B>Only the first row — Page load time — opens incidents and sends emails.</B> The other rows colour the status of pages and API calls and feed the reports and "How to resolve"; they never send an email on their own.</p>
            <div className="flex flex-wrap gap-1.5 mt-2 text-[11.5px] text-dim">
              {LEVEL_LEGEND.map(([t, c]) => <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5"><i className={`w-2 h-2 rounded-full ${c}`} />{t}</span>)}
            </div>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className="th">Metric</th>{LEVEL_HEAD.map(([k, l, sub, c]) => <th key={k} className={`th ${c}`}>{l}<span className="block normal-case tracking-normal font-medium text-[10.5px] text-muted">{sub}</span></th>)}<th className="th">Applies to</th></tr></thead>
            <tbody>
              {METRICS.map(([m, label, unit, applies]) => (
                <tr key={m} className="border-t border-line align-top">
                  <td className="cell text-dim">{label} <span className="inline-flex items-center px-1.5 py-px rounded bg-brand/15 text-brand text-[10.5px] font-bold align-[1px]">{METRIC_BADGE[m] || UNIT_BADGE[unit] || unit}</span> <button type="button" onClick={() => openGuide(GUIDE_ID[m])} title={`What "${label}" means and how it is measured`} className="inline-grid place-items-center w-4 h-4 rounded-full bg-brand/15 text-brand text-[9.5px] font-extrabold align-[1px] hover:bg-brand/25">i</button>
                    {METRIC_NOTE[m] && <p className="text-[11.5px] text-muted leading-snug mt-1 max-w-[380px]">{METRIC_NOTE[m]}</p>}
                    {errors[m] && <p className="text-danger text-[11px] mt-1">{errors[m]}</p>}</td>
                  {LEVELS.map((l) => <td key={l} className="cell"><UnitInput value={form.thresholds[m][l]} onChange={(e) => setTh(m, l, e.target.value)} unit={unit} />
                    <span className={`block text-[11px] mt-1 ${l === "warning" ? "text-warn" : l === "slow" ? "text-[#ea580c]" : "text-danger"}`}>{overLine(m, unit, form.thresholds[m][l])}</span></td>)}
                  <td className="cell text-muted text-xs leading-snug"><b className="block text-dim font-semibold">{APPLIES_PLAIN(form)[m][0]}</b>{APPLIES_PLAIN(form)[m][1]}{["pageLoad", "ttfb", "lcp", "api", "db"].includes(m) && <span className="block">({applies})</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
        <Card className="lg:col-span-2">
          <SectionTitle title="Detection and alert rules" sub="How a slow moment becomes an incident" />
          <p className="mb-3 p-3 rounded-xl border border-brand/30 bg-brand/5 text-[12px] text-dim leading-relaxed"><B>Read it as a clock:</B> once a minute RepoGuard looks at the last few minutes of each page (per organization) and asks "is it over a limit?". Only when the answer is <B>yes several minutes in a row</B> does it open an incident and email. A single bad minute is ignored; smaller numbers here = quicker but noisier, larger = calmer but later.</p>
          <div className="space-y-3">
            {RULES.map(([k, label, hint]) => <Field key={k} label={label} error={errors[k]}
              hint={<>{hint}<span className="block text-dim mt-0.5"><B>Means:</B> {RULE_MEANS[k](form)}</span></>}>
              <span className="inline-flex items-center gap-2"><UnitInput value={form.rules[k]} onChange={(e) => setRule(k, e.target.value)} unit={RULE_UNIT[k] || ""} inputMode="numeric" maxLength={5} />
                {k === "escalationMinutes" && Number(form.rules[k]) >= 60 && Number(form.rules[k]) % 60 === 0 && <span className="text-[11.5px] text-muted">= {Number(form.rules[k]) / 60} hour{Number(form.rules[k]) === 60 ? "" : "s"}</span>}</span></Field>)}
            <label className="flex items-center gap-2 text-sm text-dim flex-wrap"><input type="checkbox" checked={!!form.rules.recoveryEmail} onChange={(e) => setRule("recoveryEmail", e.target.checked)} /> Send a recovery notification when the page returns below the threshold <span className="text-[11px] text-muted">— the "fast again" email; untick for alerts only</span></label>
          </div>
          <div className="mt-4 p-3 rounded-lg border border-line font-mono text-[12px] text-dim whitespace-pre-wrap">IF P95 page load &gt; {form.thresholds.pageLoad.critical || "?"} s FOR {form.rules.consecutiveMinutes || "?"} min AND loads ≥ {form.rules.minLoads || "?"}   (one organization × page)
THEN create Critical incident AND email the alert recipients</div>
          {/* the same rule as a story, from the values as typed */}
          <div className="mt-3 p-3 rounded-lg border border-brand/30 bg-brand/5 text-[12.5px] leading-relaxed text-dim">
            <p className="font-semibold text-ink mb-1">📖 The rule, as a story <span className="text-muted font-normal text-[11.5px]">(updates as you type)</span></p>
            When a page takes more than <B>{form.thresholds.pageLoad.critical || "?"} s</B> to open (for the slowest 5 of 100 opens) for <B>{form.rules.consecutiveMinutes || "?"} minutes in a row</B>, with at least <B>{form.rules.minLoads || "?"} opens</B> in those minutes, RepoGuard opens a <B>Critical</B> incident and emails the alert recipients straight away.
            Over <B>{form.thresholds.pageLoad.slow || "?"} s</B> for {form.rules.consecutiveMinutes || "?"} minutes → a Slow incident; over <B>{form.thresholds.pageLoad.warning || "?"} s</B> for <B>{form.rules.warningMinutes || "?"} minutes</B> → a Warning.
            If it is still open after <B>{form.rules.escalationMinutes || "?"} minutes</B>, everyone is emailed again. After <B>{form.rules.resolveMinutes || "?"} calm minutes</B> it closes{form.rules.recoveryEmail ? " and a recovery email is sent" : " — with no recovery email, as the box above is unticked"}. Never two emails for the same incident within <B>{form.rules.cooldownMinutes || "?"} minutes</B>.
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <button className="btn-ghost" onClick={reset}>Reset to defaults</button>
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Thresholds"}</button>
          </div>
        </Card>
      </div>
      <Card pad={false}>
        <div className="px-5 pt-4"><SectionTitle title="Change log" sub="Every threshold, rule, recipient, page and incident change, newest first — also in the Audit Log" /></div>
        <ChangeLog reloadKey={reloadKey} />
      </Card>
    </div>
  );
}

const KIND_TONE = { "Global settings": "brand", "Organization settings": "blue", "Page settings": "slate", Incident: "yellow" };

/** The audited changes as a server-paginated table with readable lines. */
function ChangeLog({ reloadKey }) {
  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/changes" + qs({ page, pageSize, sort: sort || "createdAt", dir: dir || "desc", q }))
      .then((r) => ({ ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) })),
  []);
  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "createdAt", header: "When", sortable: true, exportValue: (r) => fmtDT(r.at), render: (r) => <span className="text-dim text-xs tabular-nums whitespace-nowrap">{fmtDT(r.at)}</span> },
    { key: "actorEmail", header: "Changed by", sortable: true, exportValue: (r) => r.by, render: (r) => <span className="text-ink text-xs">{r.byName || r.by}{r.byName && r.by ? <span className="block text-muted">{r.by}</span> : null}</span> },
    { key: "resourceName", header: "Scope", sortable: true, exportValue: (r) => `${r.kind}${r.name ? ` · ${r.name}` : ""}`, render: (r) => <span className="inline-flex flex-col gap-1 items-start"><Badge tone={KIND_TONE[r.kind] || "slate"}>{r.kind}</Badge>{r.name && <span className="text-xs text-dim">{r.name}</span>}</span> },
    { key: "changes", header: "Change", sortable: false, exportValue: (r) => r.changes.map((c) => `${c.field}: ${c.from} → ${c.to}`).join("; ") || "No change",
      render: (r) => r.changes.length ? (
        <ul className="space-y-0.5 text-xs">
          {r.changes.slice(0, 6).map((c, i) => <li key={i}><span className="text-dim">{c.field}:</span> <span className="text-muted line-through decoration-muted/60">{c.from}</span> <span className="text-muted">→</span> <span className="text-ink font-medium">{c.to}</span></li>)}
          {r.changes.length > 6 && <li className="text-muted">…and {r.changes.length - 6} more</li>}
        </ul>
      ) : <span className="text-muted text-xs">Saved without changes</span> },
  ];
  return (
    <div className="px-5 pb-4">
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[reloadKey]} exportName="page-performance-changes"
        searchPlaceholder="Search by person, scope or kind…" initialSort={{ key: "createdAt", dir: "desc" }} pageSize={10}
        emptyIcon="📝" emptyTitle="No records found" emptyHint="Changes to thresholds, rules, recipients, pages and incidents are listed here." />
    </div>
  );
}
