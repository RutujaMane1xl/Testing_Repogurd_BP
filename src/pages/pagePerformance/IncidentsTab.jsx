import { useCallback, useEffect, useState } from "react";
import { api, qs, downloadFile } from "../../api.js";
import { Modal, Field, Badge, Spinner, useToast } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import DataTable from "../../components/DataTable.jsx";
import FilterSelect from "../../components/FilterSelect.jsx";
import { ToneBadge, INCIDENT_STATUS, ALERT_TYPE, SEVERITY_LABEL, fmtSec, fmtN, fmtDT, fmtDuration, incNo } from "./shared.jsx";

const STATUSES = [{ value: "", label: "All statuses" }, ...Object.entries(INCIDENT_STATUS).map(([v, [l]]) => ({ value: v, label: l }))];
const SEVERITIES = [{ value: "", label: "All severities" }, { value: "critical", label: "Critical" }, { value: "slow", label: "Slow" }, { value: "warning", label: "Warning" }];
const sevPair = (s) => [SEVERITY_LABEL[s] || s, s === "critical" ? "red" : s === "slow" ? "orange" : "yellow"];

// Incidents of the scope: one organization × page over a threshold for the
// configured minutes. Open one to read the diagnosis, change its status or
// assign a developer.
export default function IncidentsTab({ ctx, incidentId, onOpened }) {
  const { orgParam, openPage, isAll, live } = ctx;
  const [filters, setFilters] = useState({ status: "", severity: "" });
  const [selected, setSelected] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { if (incidentId) { setSelected({ _id: incidentId }); onOpened?.(); } }, [incidentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetcher = useCallback(({ page, pageSize, sort, dir, q }) =>
    api.get("/page-performance/incidents" + qs({ page, pageSize, sort, dir, q, organization: orgParam, status: filters.status, severity: filters.severity }))
      .then((r) => ({ ...r, rows: r.rows.map((row, i) => ({ ...row, sr: (r.page - 1) * r.pageSize + i + 1 })) })),
  [orgParam, filters]);

  const columns = [
    { key: "sr", header: "SR. No.", sortable: false, render: (r) => <span className="text-muted">{r.sr}</span> },
    { key: "number", header: "Incident", sortable: true, render: (r) => <span className="font-mono text-xs text-brand">{incNo(r.number)}</span> },
    ...(isAll ? [{ key: "organization", header: "Organization", sortable: false, exportValue: (r) => r.organization?.name || "", render: (r) => <span className="text-dim">{r.organization?.name || "Platform"}</span> }] : []),
    { key: "pageName", header: "Page", sortable: true, render: (r) => <button type="button" className="text-left" onClick={(e) => { e.stopPropagation(); openPage(r.route); }}><span className="text-ink font-medium hover:text-brand">{r.pageName}</span><span className="block text-[11px] font-mono text-muted">{r.route}</span></button> },
    { key: "severity", header: "Severity", sortable: true, render: (r) => <ToneBadge pair={sevPair(r.severity)} /> },
    { key: "startedAt", header: "Started", sortable: true, exportValue: (r) => fmtDT(r.startedAt), render: (r) => <span className="text-dim text-xs tabular-nums">{fmtDT(r.startedAt)}</span> },
    { key: "duration", header: "Duration", sortable: false, className: "tabular-nums", render: (r) => fmtDuration((r.resolvedAt ? new Date(r.resolvedAt) : new Date()) - new Date(r.startedAt)) },
    { key: "current", header: "P95 / threshold", sortable: false, className: "tabular-nums", render: (r) => <span><b className="text-ink">{fmtSec(r.current?.p95)}</b> <span className="text-muted">/ {fmtSec(r.threshold)}</span><span className="block text-[11px] text-muted">baseline {fmtSec(r.baseline?.avg)} · peak {fmtSec(r.peakP95)}</span></span> },
    { key: "affectedLoads", header: "Affected loads", sortable: true, className: "text-right tabular-nums", render: (r) => fmtN(r.affectedLoads) },
    { key: "cause", header: "Suspected cause", sortable: false, hideable: true, exportValue: (r) => r.causes?.[0]?.text || "", render: (r) => <span className="text-dim text-xs line-clamp-2">{r.causes?.[0]?.text || "—"}</span> },
    { key: "assignedTo", header: "Assigned to", sortable: false, hideable: true, exportValue: (r) => (r.assignedTo || []).join(", "), render: (r) => <span className="text-dim text-xs">{(r.assignedTo || []).join(", ") || "—"}</span> },
    { key: "status", header: "Status", sortable: true, render: (r) => <ToneBadge pair={INCIDENT_STATUS[r.status]} /> },
  ];

  const toolbar = (
    <>
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })} options={STATUSES} />
      <FilterSelect value={filters.severity} onChange={(v) => setFilters({ ...filters, severity: v })} options={SEVERITIES} />
    </>
  );

  return (
    <>
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} refreshKey={live} exportName="page-performance-incidents"
        searchPlaceholder="Search incident, page or URL…" toolbar={toolbar} initialSort={{ key: "startedAt", dir: "desc" }} pageSize={25}
        onRowClick={(r) => setSelected(r)}
        rowActions={(r) => (
          <span className="inline-flex items-center gap-2">
            <button onClick={(e) => { e.stopPropagation(); setSelected(r); }} className="text-muted hover:text-ink" title="View incident"><Icon name="eye" className="w-4 h-4" /></button>
            <button onClick={(e) => { e.stopPropagation(); setSelected({ ...r, edit: true }); }} className="text-muted hover:text-ink" title="Change status"><Icon name="pencil" className="w-4 h-4" /></button>
          </span>
        )}
        emptyIcon="✅" emptyTitle="No records found" emptyHint="An incident appears when a page stays over its threshold for the configured minutes." />
      <IncidentModal id={selected?._id} initialEdit={!!selected?.edit} orgParam={orgParam} onClose={() => setSelected(null)} onChanged={() => setReloadKey((k) => k + 1)} openPage={openPage} />
    </>
  );
}

function IncidentModal({ id, initialEdit, orgParam, onClose, onChanged, openPage }) {
  const toast = useToast();
  const [inc, setInc] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) { setInc(null); setForm(null); setErrors({}); return; }
    let alive = true;
    setInc(null); setError("");
    api.get(`/page-performance/incidents/${id}` + qs({ organization: orgParam })).then((d) => { if (alive) { setInc(d); setForm({ status: d.status, assignedTo: (d.assignedTo || []).join(", "), notes: d.notes || "" }); setErrors({}); } }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [id, orgParam]);

  const save = async () => {
    const bad = form.assignedTo.split(/[\s,;]+/).filter(Boolean).filter((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x));
    if (bad.length) { setErrors({ assignedTo: `Invalid Email ID: ${bad.join(", ")}.` }); return; }
    setSaving(true);
    try {
      const d = await api.patch(`/page-performance/incidents/${id}` + qs({ organization: orgParam }), form);
      setInc((cur) => ({ ...cur, ...d }));
      toast.success("Incident updated successfully.");
      onChanged();
    } catch (e) { toast.error("Update failed", e.message); }
    finally { setSaving(false); }
  };

  return (
    <Modal open={!!id} onClose={onClose} wide title={inc ? `${incNo(inc.number)} — ${inc.pageName}` : "Incident"}
      footer={<>{inc && <button className="btn-ghost mr-auto" title="The incident report — the same PDF the alert email carries" onClick={() => downloadFile(`/page-performance/incidents/${id}/report.pdf` + qs({ organization: orgParam }), `${incNo(inc.number)}.pdf`).catch((e) => toast.error("Download failed", e.message))}><Icon name="download" className="w-4 h-4" /> Download report (PDF)</button>}<button className="btn-ghost" onClick={onClose}>Cancel</button>{inc && <button className="btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Changes"}</button>}</>}>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!inc && !error && <div className="py-10 grid place-items-center"><Spinner className="w-6 h-6" /></div>}
      {inc && form && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge pair={sevPair(inc.severity)} /><ToneBadge pair={INCIDENT_STATUS[inc.status]} />
            <span className="text-sm text-dim">{inc.organization?.name || "Platform"} · <button className="text-brand" onClick={() => { onClose(); openPage(inc.route); }}>{inc.pageName}</button> <span className="font-mono text-xs text-muted">{inc.route}</span></span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div><p className="text-[11px] text-muted">Started</p><p className="text-ink tabular-nums">{fmtDT(inc.startedAt)}</p></div>
            <div><p className="text-[11px] text-muted">Detected</p><p className="text-ink tabular-nums">{fmtDT(inc.detectedAt)}</p></div>
            <div><p className="text-[11px] text-muted">{inc.resolvedAt ? "Resolved" : "Open for"}</p><p className="text-ink tabular-nums">{inc.resolvedAt ? fmtDT(inc.resolvedAt) : fmtDuration(Date.now() - new Date(inc.startedAt))}</p></div>
            <div><p className="text-[11px] text-muted">Affected loads</p><p className="text-ink tabular-nums">{fmtN(inc.affectedLoads)} · {fmtN(inc.current?.users)} users</p></div>
            <div><p className="text-[11px] text-muted">Current P95</p><p className="text-ink tabular-nums font-semibold">{fmtSec(inc.current?.p95)}</p></div>
            <div><p className="text-[11px] text-muted">Threshold</p><p className="text-ink tabular-nums">{fmtSec(inc.threshold)}</p></div>
            <div><p className="text-[11px] text-muted">Peak P95</p><p className="text-ink tabular-nums">{fmtSec(inc.peakP95)}</p></div>
            <div><p className="text-[11px] text-muted">Baseline (7 days)</p><p className="text-ink tabular-nums">avg {fmtSec(inc.baseline?.avg)} · P95 {fmtSec(inc.baseline?.p95)}</p></div>
          </div>
          <div className="space-y-2">
            {(inc.causes || []).map((c, i) => <div key={i} className={`border-l-[3px] rounded-r-lg px-3 py-2 text-[12.5px] ${c.confidence === "high" ? "border-danger bg-danger/10" : c.confidence === "medium" ? "border-warn bg-warn/10" : "border-line2 bg-surface2"}`}><p className="font-semibold text-ink">Possible cause · {c.confidence} confidence</p><p className="text-dim mt-0.5">{c.text}</p></div>)}
            {!!inc.recommendations?.length && <div className="border-l-[3px] border-brand bg-brand/10 rounded-r-lg px-3 py-2 text-[12.5px]"><p className="font-semibold text-ink">Recommended actions</p><ol className="list-decimal pl-4 mt-1 space-y-1 text-dim">{inc.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ol></div>}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Status" required>
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{Object.entries(INCIDENT_STATUS).map(([v, [l]]) => <option key={v} value={v}>{l}</option>)}</select>
            </Field>
            <Field label="Assigned Developer Email ID" hint="Comma-separated." error={errors.assignedTo}><input className="input" value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })} placeholder="Enter Email ID" maxLength={300} /></Field>
            <Field label="Notes" className="sm:col-span-2"><textarea className="input min-h-[72px] max-h-40" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Enter Notes" maxLength={2000} /></Field>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Alert history</p>
            <div className="space-y-1.5 text-[12.5px]">
              {(inc.alertLog || []).map((a) => <p key={a._id} className="text-dim"><span className="tabular-nums text-muted">{fmtDT(a.createdAt)}</span> · <ToneBadge pair={ALERT_TYPE[a.type]} /> {a.status === "sent" ? `sent to ${a.recipients.join(", ")}` : `${a.status}${a.reason || a.error ? ` — ${a.reason || a.error}` : ""}`}</p>)}
              {!inc.alertLog?.length && <p className="text-muted">No alerts recorded for this incident.</p>}
            </div>
          </div>
          {initialEdit && <p className="text-[11px] text-muted">Change the status or the assignee above and save.</p>}
        </div>
      )}
    </Modal>
  );
}
