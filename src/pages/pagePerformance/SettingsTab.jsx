import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Card, Spinner, Field, Modal, Badge, useToast, useConfirm } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import { SectionTitle, Switch, EmailChips, EMAIL_RE, OrgAvatar } from "./shared.jsx";
import { METRICS } from "./ThresholdsTab.jsx";
import { WhenMailModal } from "./WhenMailModal.jsx";

const COPY = [
  ["all", "Every alert", "Warning, slow, critical, escalation and recovery."],
  ["critical", "Critical only", "Critical alerts, their recovery, and escalations."],
  ["escalation", "Escalations only", "Only when an incident stays open past the escalation time."],
];
// Who is emailed per alert kind for each "Send them" choice — mirrors
// recipientsFor() in services/pagePerf/monitor.js; display only.
const RECEIVES = {
  all: { warning: 1, slow: 1, critical: 1, escalation: 1, recovery: 1 },
  critical: { warning: 0, slow: 0, critical: 1, escalation: 1, recovery: "critical" },
  escalation: { warning: 0, slow: 0, critical: 0, escalation: 1, recovery: 0 },
};
const KINDS = [["warning", "Warning", "rgb(var(--c-warn))"], ["slow", "Slow", "#ea580c"], ["critical", "Critical", "rgb(var(--c-danger))"], ["escalation", "Escalation", "rgb(var(--c-danger))"], ["recovery", "Recovery", "rgb(var(--c-ok))"]];

// Recipients and per-organization settings: who is emailed (one list for
// every page and organization, plus the organization's owner per row when
// enabled), and each organization's threshold override. Data isolation needs
// no setting — it is how the rows are stored.
export default function SettingsTab({ ctx }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [whenOpen, setWhenOpen] = useState(false); // "When is an email sent?" window
  const [admins, setAdmins] = useState({ list: [], never: [], copy: "all", supers: false, pdf: { alerts: true, escalation: true, recovery: true, test: false } });
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [editingOrg, setEditingOrg] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [orgKey, setOrgKey] = useState(0);
  const [orgCounts, setOrgCounts] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get("/page-performance/settings").then((s) => {
      if (!alive) return;
      setData(s);
      const a = { list: s.global.adminRecipients || [], never: s.global.excludeRecipients || [], copy: s.global.copyAdmins || "all", supers: s.global.copySuperAdmins !== false, pdf: { ...{ alerts: true, escalation: true, recovery: true, test: false }, ...(s.global.attachPdf || {}) } };
      setAdmins(a); setSaved(JSON.stringify(a));
    }).catch((e) => alive && toast.error("Could not load settings", e.message));
    return () => { alive = false; };
  }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/settings/organizations" + qs({ page, pageSize, sort: sort || "name", dir: dir || "asc", q }))
      .then((r) => { setOrgCounts(r.counts); return { ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) }; }),
  [orgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div className="py-16 grid place-items-center"><Spinner className="w-6 h-6" /></div>;

  const invalid = [...admins.list, ...admins.never].filter((x) => !EMAIL_RE.test(x));
  const valid = admins.list.length - invalid.length;
  const dirty = saved !== JSON.stringify(admins);
  const superAdmins = data.superAdmins || [];
  const body = () => ({ adminRecipients: admins.list.join(", "), excludeRecipients: admins.never.join(", "), copyAdmins: admins.copy, copySuperAdmins: admins.supers, attachPdf: admins.pdf });
  const pdfOn = !!(admins.pdf.alerts || admins.pdf.escalation || admins.pdf.recovery || admins.pdf.test);

  const saveAdmins = async () => {
    if (invalid.length) { toast.error("Invalid Email ID", `${invalid.join(", ")} — fix or remove it to save.`); return; }
    setSaving(true);
    try { await api.put("/page-performance/settings", body()); toast.success("Recipients updated successfully."); setReloadKey((k) => k + 1); }
    catch (e) { toast.error("Update failed", e.message); }
    finally { setSaving(false); }
  };

  // A sample Critical alert to the Email IDs on screen (saved or not), to
  // check the addresses and the mail setup. Nothing is stored server-side.
  const sendTest = async () => {
    if (invalid.length) { toast.error("Invalid Email ID", `${invalid.join(", ")} — fix or remove it first.`); return; }
    const extra = admins.supers ? superAdmins.filter((e) => !admins.list.includes(e)) : []; // added by the super admin switch, not typed above
    const to = [...new Set([...admins.list, ...extra])].filter((e) => !admins.never.includes(e));
    if (!to.length) { toast.error("No recipients", "Add at least one Email ID or switch on the super admin copy."); return; }
    const ok = await confirm({ title: "Send a test alert?", icon: "send", confirmText: "Send test email",
      message: `A sample Critical alert for the Dashboard page goes to ${to.length} Email ID${to.length === 1 ? "" : "s"}: ${admins.list.join(", ") || "—"}${extra.length ? ` — plus ${extra.join(", ")} because "Also copy every super admin user" is switched on` : ""}. No incident is created and nothing is stored.` });
    if (!ok) return;
    setTesting(true);
    try {
      const r = await api.post("/page-performance/settings/test-email", { adminRecipients: admins.list.join(", "), copySuperAdmins: admins.supers, excludeRecipients: admins.never.join(", ") });
      if (r.ok) toast.success("Test email sent successfully.", `Sent to ${r.to.join(", ")}.`);
      else toast.error("Test email not sent", r.message || "Email is disabled by the email preferences.");
    } catch (e) { toast.error("Test email failed", e.message); }
    finally { setTesting(false); }
  };

  const onOrgSaved = () => { setEditingOrg(null); setOrgKey((k) => k + 1); toast.success("Organization settings updated successfully."); };
  const overrides = (r) => { const n = Object.keys(r.thresholds || {}).length; const parts = []; if (n) parts.push(`${n} metric override${n === 1 ? "" : "s"}`); if (r.rules?.minLoads) parts.push(`min loads ${r.rules.minLoads}`); return parts.join(" · "); };

  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "name", header: "Organization", sortable: true, render: (r) => (
      <span className="flex items-center gap-2.5 min-w-0"><OrgAvatar name={r.name} /><span className="min-w-0"><span className="block text-ink font-medium truncate">{r.name}</span><span className="block text-[11px] text-muted truncate">{r.timezone}</span></span></span>
    ) },
    { key: "ownerEmail", header: "Owner", sortable: true, exportValue: (r) => r.ownerEmail || "", render: (r) => r.ownerEmail
      ? <span className="min-w-0"><span className="block text-ink">{r.ownerName || "—"}</span><span className="block text-[11.5px] text-dim">{r.ownerEmail}</span></span>
      : <span className="text-muted">No owner found</span> },
    { key: "notifyOwner", header: "Owner emailed", sortable: true, exportValue: (r) => (r.notifyOwner ? "Yes" : "No"), render: (r) => r.notifyOwner ? <Badge tone="green">Yes</Badge> : <Badge tone="slate">No</Badge> },
    { key: "profile", header: "Profile", sortable: true, exportValue: (r) => r.profile || "Global default", render: (r) => (
      <span className="block">{r.profile ? <Badge tone="brand">{r.profile}</Badge> : <Badge tone="slate">Global default</Badge>}{overrides(r) && <span className="block text-[11px] text-muted mt-1">{overrides(r)}</span>}</span>
    ) },
    { key: "monitoring", header: "Monitoring", sortable: true, exportValue: (r) => (r.monitoring ? "On" : "Paused"), render: (r) => r.monitoring ? <Badge tone="green" dot>On</Badge> : <Badge tone="slate" dot>Paused</Badge> },
  ];

  return (
    <div className="grid lg:grid-cols-2 gap-3 sm:gap-4">
      <div className="space-y-4">
        <Card>
          <div className="flex items-start gap-3 mb-4">
            <span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="mail" className="w-4 h-4" /></span>
            <div className="min-w-0 flex-1"><h3 className="font-semibold text-ink text-sm">Alert recipients</h3><p className="text-[11.5px] text-muted mt-0.5">Every alert email — for any page, any organization — goes to these Email IDs. Add as many as you need.</p></div>
            <button type="button" className="btn-ghost text-xs whitespace-nowrap" onClick={() => setWhenOpen(true)} title="When an email goes out, which kinds exist, who gets each, and what never sends one"><Icon name="info" className="w-3.5 h-3.5 text-brand" /> When is an email sent?</button>
            <Badge tone={invalid.length ? "red" : "purple"}>{valid} Email ID{valid === 1 ? "" : "s"}{invalid.length ? ` · ${invalid.length} invalid` : ""}</Badge>
          </div>
          <div className="space-y-4">
            <Field label="Recipient Email IDs" error={invalid.length ? `Invalid Email ID: ${invalid.join(", ")}. Fix or remove it to save.` : ""}
              hint={<>Multiple Email IDs: separate with a <b className="text-dim font-semibold">comma</b> (space or Enter also works). Paste a comma-separated list to add several at once — duplicates are ignored.</>}>
              <EmailChips value={admins.list} onChange={(list) => setAdmins({ ...admins, list })} />
            </Field>
            <Field label="Send them">
              <div className="grid sm:grid-cols-3 gap-2">
                {COPY.map(([v, label, sub]) => (
                  <button key={v} type="button" onClick={() => setAdmins({ ...admins, copy: v })} aria-pressed={admins.copy === v}
                    className={`text-left rounded-lg border px-3 py-2.5 transition ${admins.copy === v ? "border-brand bg-brand/10 ring-1 ring-brand" : "border-line bg-surface hover:border-line2"}`}>
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-ink"><span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${admins.copy === v ? "border-brand bg-brand" : "border-line2"}`} />{label}</span>
                    <span className="block text-[11.5px] text-dim mt-1 leading-snug">{sub}</span>
                  </button>
                ))}
              </div>
            </Field>
            <div className="flex items-start gap-3 rounded-lg border border-line bg-surface px-3 py-2.5">
              <Switch on={admins.supers} onChange={(on) => setAdmins({ ...admins, supers: on })} title="Also copy every super admin user" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">Also copy every super admin user</p>
                <p className="text-[11.5px] text-dim mt-0.5">Adds every active super admin user to the list above — currently <b className="font-semibold">{superAdmins.length}</b>{superAdmins.length ? <>: <span className="font-mono text-[11px] break-all">{superAdmins.join(", ")}</span></> : ""}.</p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-line bg-surface px-3 py-2.5">
              <Switch on={pdfOn} onChange={(on) => setAdmins({ ...admins, pdf: on ? { alerts: true, escalation: true, recovery: true, test: admins.pdf.test } : { alerts: false, escalation: false, recovery: false, test: false } })} title="Attach the PDF incident report" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">Attach the PDF incident report</p>
                <p className="text-[11.5px] text-dim mt-0.5">Every alert email carries a PDF with the full details — the numbers, the timeline, every API call and database command, who was affected, the last 7 days, the diagnosis and the thresholds in effect. The same report can be downloaded from any incident.</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2 text-[12px] text-dim">
                  {[["alerts", "Alerts (Warning · Slow · Critical)"], ["escalation", "Escalation"], ["recovery", "Recovery"], ["test", "Test email (a sample report)"]].map(([k, l]) => (
                    <label key={k} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={!!admins.pdf[k]} onChange={(e) => setAdmins({ ...admins, pdf: { ...admins.pdf, [k]: e.target.checked } })} /> {l}</label>
                  ))}
                </div>
              </div>
            </div>
            <Field label="Never email these Email IDs" hint="Skipped everywhere — even when the super admin copy, an organization's owner or an incident's assignees would add them. For system accounts such as the built-in super admin.">
              <EmailChips value={admins.never} onChange={(never) => setAdmins({ ...admins, never })} placeholder="Enter Email ID, then comma or Enter" />
            </Field>
            <Receives copy={admins.copy} supers={admins.supers} superCount={superAdmins.length} recoveryOn={data.global.rules?.recoveryEmail !== false} onWhen={() => setWhenOpen(true)} />
            <WhenMailModal open={whenOpen} onClose={() => setWhenOpen(false)} data={data} admins={admins} superAdmins={superAdmins} ctx={ctx} onTest={sendTest} testing={testing} />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ghost border-dashed text-dim" onClick={sendTest} disabled={testing || saving} title="A sample Critical alert to the Email IDs above — nothing is stored">
                <Icon name="send" className="w-4 h-4" /> {testing ? "Sending…" : "Send test email"}
              </button>
              <span className="flex-1" />
              <button type="button" className="btn-ghost" onClick={() => setReloadKey((k) => k + 1)} disabled={!dirty || saving}>Cancel</button>
              <button type="button" className="btn-primary" onClick={saveAdmins} disabled={saving || !dirty}>{saving ? "Saving…" : "Save Recipients"}</button>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3 mb-4">
            <span className="w-8 h-8 rounded-lg grid place-items-center bg-ok/15 text-ok shrink-0"><Icon name="shield" className="w-4 h-4" /></span>
            <div><h3 className="font-semibold text-ink text-sm">What is recorded</h3><p className="text-[11.5px] text-muted mt-0.5">And what never is</p></div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Recorded per page load</p>
              <ul className="space-y-1.5">
                {["Organization, page and the selected project scope", "Timings — load, TTFB, FCP, LCP, CLS, INP", "The page's API calls: duration, the API's own time and database time, HTTP status", "Browser and device type", "The user — hashed per day, never identified"].map((t) => (
                  <li key={t} className="flex gap-2 text-[12.5px] text-dim leading-snug"><Icon name="check" className="w-3.5 h-3.5 text-ok shrink-0 mt-0.5" />{t}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Never recorded</p>
              <ul className="space-y-1.5">
                {["Passwords and tokens", "Query strings and form values", "File contents and findings", "The email address of a visitor"].map((t) => (
                  <li key={t} className="flex gap-2 text-[12.5px] text-dim leading-snug"><Icon name="x" className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />{t}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-4 pt-3 border-t border-line">
            {[`Raw loads · ${data.global.retentionDays} days`, "Daily history · 13 months", "Sent after the page renders · batched · never blocks a page", "Every row carries its organization · reads scoped by the tenant plugin"].map((t) => (
              <span key={t} className="inline-flex items-center rounded-full border border-line bg-surface2 px-2.5 py-0.5 text-[11px] font-medium text-dim">{t}</span>
            ))}
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <div>
          <div className="flex items-start gap-3 mb-3">
            <span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="globe" className="w-4 h-4" /></span>
            <div className="min-w-0 flex-1"><h3 className="font-semibold text-ink text-sm">Per organization</h3><p className="text-[11.5px] text-muted mt-0.5">Whether its owner is emailed too, its threshold profile, and monitoring on/off. Its data is isolated regardless.</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            <Pill>{orgCounts ? orgCounts.all : "…"} organization{orgCounts?.all === 1 ? "" : "s"}</Pill>
            <Pill tone="ok" dot>{orgCounts ? orgCounts.monitored : "…"} monitored</Pill>
            <Pill dot>{orgCounts ? orgCounts.paused : "…"} paused</Pill>
            <Pill tone="brand">{orgCounts ? orgCounts.ownerEmailed : "…"} owner emailed</Pill>
            <Pill>{orgCounts ? orgCounts.overrides : "…"} with overrides</Pill>
            <span className="text-[11px] text-muted ml-auto">Searched, sorted and paged on the server</span>
          </div>
          <DataTable columns={columns} fetcher={fetcher} filterDeps={[orgKey]} exportName="page-performance-organization-settings"
            searchPlaceholder="Search organization or owner…" initialSort={{ key: "name", dir: "asc" }} pageSize={10} getId={(r) => r.organization}
            onRowClick={(r) => setEditingOrg(r)}
            rowActions={(r) => <button onClick={(e) => { e.stopPropagation(); setEditingOrg(r); }} className="text-muted hover:text-ink" title="Edit organization settings"><Icon name="pencil" className="w-4 h-4" /></button>}
            emptyIcon="🏢" emptyTitle="No records found" emptyHint="Organizations appear here as soon as they exist." />
        </div>
      </div>
      <OrgSettingsModal org={editingOrg} globalThresholds={data.global.thresholds} globalRules={data.global.rules} onClose={() => setEditingOrg(null)} onSaved={onOrgSaved} />
    </div>
  );
}

function Pill({ children, tone, dot }) {
  const cls = tone === "ok" ? "bg-ok/15 text-ok border-transparent" : tone === "brand" ? "bg-brand/15 text-brand border-transparent" : "bg-surface2 text-dim border-line";
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${cls}`}>{dot && <i className="w-1.5 h-1.5 rounded-full bg-current" />}{children}</span>;
}

/** The "Who receives what" table — display only, from the choices above. */
function Receives({ copy, supers, superCount, recoveryOn, onWhen }) {
  const rec = RECEIVES[copy] || RECEIVES.all;
  const cell = (v, k) => {
    if (k === "recovery" && !recoveryOn) return <span className="text-muted text-[11px]">off in Thresholds &amp; Rules</span>;
    if (v === 1) return <span className="text-ok font-semibold">✓ yes</span>;
    if (v === "critical") return <span className="text-warn text-[11px]">critical incidents only</span>;
    return <span className="text-muted">—</span>;
  };
  return (
    <div className="rounded-lg border border-line bg-surface2/50 px-3 py-2.5">
      <p className="text-xs font-semibold text-ink flex flex-wrap items-center gap-x-2">Who receives what <span className="font-normal text-muted">— from the choices above; updates as you change them</span>{onWhen && <button type="button" onClick={onWhen} className="ml-auto text-[11.5px] font-semibold text-brand hover:underline">When is an email sent? →</button>}</p>
      <div className="overflow-x-auto"><table className="w-full text-xs mt-2 min-w-[420px]">
        <thead><tr>{["Alert", "Recipients above", `Super admin users (${superCount})`, "Organization owner"].map((h) => <th key={h} className="text-left font-semibold text-[10.5px] uppercase tracking-wider text-muted py-1.5 pr-2 border-b border-line">{h}</th>)}</tr></thead>
        <tbody>
          {KINDS.map(([k, l, c]) => (
            <tr key={k} className="border-b border-line last:border-0">
              <td className="py-1.5 pr-2 font-semibold text-ink"><span className="inline-flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: c }} />{l}</span></td>
              <td className="py-1.5 pr-2">{cell(rec[k], k)}</td>
              <td className="py-1.5 pr-2">{supers ? cell(rec[k], k) : <span className="text-muted">— (switch off)</span>}</td>
              <td className="py-1.5 text-warn text-[11px]">{k === "recovery" && !recoveryOn ? <span className="text-muted">off in Thresholds &amp; Rules</span> : "if “Owner emailed” is on"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="text-[11px] text-muted mt-2">An incident's assignees (Incidents tab) always receive the alerts of their incident. The organization owner is emailed when “Owner emailed” is on for that organization (table on the right).</p>
    </div>
  );
}

const LEVELS = ["warning", "slow", "critical"];
const LEVEL_COLOUR = { warning: "rgb(var(--c-warn))", slow: "#ea580c", critical: "rgb(var(--c-danger))" };

function OrgSettingsModal({ org, globalThresholds, globalRules, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!org) { setForm(null); return; }
    const th = {}; for (const [m] of METRICS) th[m] = { warning: org.thresholds?.[m]?.warning ?? "", slow: org.thresholds?.[m]?.slow ?? "", critical: org.thresholds?.[m]?.critical ?? "" };
    setForm({ profile: org.profile || "", notifyOwner: !!org.notifyOwner, monitoring: org.monitoring !== false, minLoads: org.rules?.minLoads ?? "", thresholds: th });
    setErrors({});
  }, [org]);
  if (!org || !form) return null;
  const setTh = (m, l, v) => setForm((f) => ({ ...f, thresholds: { ...f.thresholds, [m]: { ...f.thresholds[m], [l]: v } } }));
  const save = async () => {
    const e = {};
    for (const [m] of METRICS) for (const l of LEVELS) { const v = form.thresholds[m][l]; if (v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0)) e.thresholds = "Thresholds must be positive numbers."; }
    if (form.minLoads !== "" && (!Number.isFinite(Number(form.minLoads)) || Number(form.minLoads) < 1)) e.minLoads = "Minimum page loads must be a whole number of at least 1.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await api.put(`/page-performance/settings/organizations/${org.organization}`, { profile: form.profile, notifyOwner: form.notifyOwner, monitoring: form.monitoring, thresholds: form.thresholds, rules: { minLoads: form.minLoads } });
      onSaved();
    } catch (err) { toast.error("Update failed", err.message); }
    finally { setSaving(false); }
  };
  const toggle = (label, sub, key) => (
    <div className="flex items-start gap-3 rounded-lg border border-line bg-surface px-3 py-2.5">
      <Switch on={form[key]} onChange={(on) => setForm({ ...form, [key]: on })} title={label} />
      <div className="min-w-0"><p className="text-[13px] font-semibold text-ink">{label}</p><p className="text-[11.5px] text-dim mt-0.5">{sub}</p></div>
    </div>
  );
  return (
    <Modal open={!!org} onClose={onClose} wide title={<span className="flex items-center gap-2.5"><OrgAvatar name={org.name} /><span><span className="block">{org.name}</span><span className="block text-[11px] font-normal text-muted">{org.timezone}{org.ownerEmail ? ` · owner ${org.ownerEmail}` : " · no owner found"}</span></span></span>}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Settings"}</button></>}>
      <p className="text-xs text-muted mb-4">Overrides for this organization only. Its page loads are stored and shown either way; leave a threshold empty to inherit the global value.</p>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        {toggle("Email the organization owner too", org.ownerEmail ? `${org.ownerEmail} receives every alert for this organization.` : "No owner found — nothing is sent until the organization has an owner.", "notifyOwner")}
        {toggle("Monitoring on", "Incidents and alerts for this organization. Page loads are recorded either way.", "monitoring")}
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Profile name" hint="A label shown on the Organizations tab, e.g. Large data set."><input className="input" value={form.profile} onChange={(e) => setForm({ ...form, profile: e.target.value })} placeholder="Enter Profile Name" maxLength={60} /></Field>
        <Field label="Minimum page loads in the window" hint={`Empty = inherit the global value (${globalRules?.minLoads ?? "—"}).`} error={errors.minLoads}><input className="input w-32" value={form.minLoads} onChange={(e) => setForm({ ...form, minLoads: e.target.value })} inputMode="numeric" maxLength={5} placeholder="inherit" /></Field>
      </div>
      <div className="mt-5">
        <p className="label">Threshold override</p>
        <p className="text-[11px] text-muted -mt-1 mb-2">Empty = inherit. The global value is shown in grey under each box.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="th">Metric</th>{LEVELS.map((l) => <th key={l} className="th"><span className="inline-flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: LEVEL_COLOUR[l] }} />{l}</span></th>)}</tr></thead>
          <tbody>{METRICS.map(([m, label, unit]) => (
            <tr key={m} className="border-t border-line align-top"><td className="cell text-dim">{label} <span className="text-muted">({unit})</span></td>{LEVELS.map((l) => (
              <td key={l} className="cell"><input className="input w-24" value={form.thresholds[m][l]} onChange={(e) => setTh(m, l, e.target.value)} placeholder="inherit" inputMode="decimal" maxLength={8} /><span className="block text-[11px] text-muted mt-1 tabular-nums">global {globalThresholds?.[m]?.[l] ?? "—"}</span></td>
            ))}</tr>
          ))}</tbody>
        </table></div>
        {errors.thresholds && <p className="text-danger text-[11px] mt-1.5">{errors.thresholds}</p>}
      </div>
    </Modal>
  );
}
