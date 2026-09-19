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
          <div className="px-5 pt-4"><SectionTitle title="Thresholds — global defaults" sub='Every level is "greater than". An organization (Settings tab) or a page (Edit page) may override any single value.'
            right={<button type="button" className="btn-ghost text-xs whitespace-nowrap" onClick={() => openGuide("load")} title="What every metric means and how it is measured"><Icon name="info" className="w-3.5 h-3.5 text-brand" /> How these are measured</button>} /></div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className="th">Metric</th><th className="th">Warning</th><th className="th">Slow</th><th className="th">Critical</th><th className="th">Applies to</th></tr></thead>
            <tbody>
              {METRICS.map(([m, label, unit, applies]) => (
                <tr key={m} className="border-t border-line align-top">
                  <td className="cell text-dim">{label} <span className="text-muted">({unit})</span> <button type="button" onClick={() => openGuide(GUIDE_ID[m])} title={`What "${label}" means and how it is measured`} className="inline-grid place-items-center w-4 h-4 rounded-full bg-brand/15 text-brand text-[9.5px] font-extrabold align-[1px] hover:bg-brand/25">i</button>{errors[m] && <p className="text-danger text-[11px] mt-1">{errors[m]}</p>}</td>
                  {LEVELS.map((l) => <td key={l} className="cell"><input className="input w-24" value={form.thresholds[m][l]} onChange={(e) => setTh(m, l, e.target.value)} inputMode="decimal" maxLength={8} /></td>)}
                  <td className="cell text-muted text-xs">{applies}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
        <Card className="lg:col-span-2">
          <SectionTitle title="Detection and alert rules" sub="How a slow moment becomes an incident" />
          <div className="space-y-3">
            {RULES.map(([k, label, hint]) => <Field key={k} label={label} hint={hint} error={errors[k]}><input className="input w-32" value={form.rules[k]} onChange={(e) => setRule(k, e.target.value)} inputMode="numeric" maxLength={5} /></Field>)}
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" checked={!!form.rules.recoveryEmail} onChange={(e) => setRule("recoveryEmail", e.target.checked)} /> Send a recovery notification when the page returns below the threshold</label>
          </div>
          <div className="mt-4 p-3 rounded-lg border border-line font-mono text-[12px] text-dim whitespace-pre-wrap">IF P95 page load &gt; {form.thresholds.pageLoad.critical || "?"} s FOR {form.rules.consecutiveMinutes || "?"} min AND loads ≥ {form.rules.minLoads || "?"}   (one organization × page)
THEN create Critical incident AND email the alert recipients</div>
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
