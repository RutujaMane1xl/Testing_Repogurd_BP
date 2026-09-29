import { useCallback, useEffect, useMemo, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Badge, Modal, Field, Select, Spinner, ErrorText, useToast, useConfirm, inputCls } from "./ui.jsx";
import { Icon } from "./icons.jsx";

/* ---------------------------------------------------------------------------
 * Scheduled checks — recurring dependency checks. Timezone-aware cron, scoped to
 * a project + repositories. Org-isolated (each request carries the active-org
 * param); super admins see it read-only. Rendered as a collapsible panel on the
 * Dependency Security page. Mirrors DbAdvisorSchedules.
 *
 * The default is WEEKLY rather than daily: advisories are published constantly,
 * so a weekly check finds things no code change would trigger — and the shared
 * advisory cache makes a repeat run nearly free.
 * ------------------------------------------------------------------------- */

const FREQUENCIES = [
  { value: "hourly", label: "Hourly" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "custom", label: "Custom cron" },
];
const TIMEZONES = ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Dubai", "Australia/Sydney"].map((v) => ({ value: v, label: v }));
const STATUSES = [{ value: "active", label: "Active" }, { value: "paused", label: "Paused" }];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pid = (p) => (p && typeof p === "object" ? p._id : p);
const emptyForm = {
  name: "", project: "", repositories: [], frequency: "weekly",
  everyHours: 6, times: ["02:00"], weekdays: [1], dayOfMonth: 1,
  cronExpression: "0 0 * * *", timezone: "UTC", status: "active",
};

const timeOk = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t ?? "").trim());
const fmtWhen = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

function freqLabel(s) {
  const tz = s.timezone || "UTC";
  const t = (s.times && s.times[0]) || "02:00";
  if (s.frequency === "hourly") return `Every ${s.everyHours || 1}h · ${tz}`;
  if (s.frequency === "custom") return `Cron · ${tz}`;
  if (s.frequency === "weekly") return `Weekly ${(s.weekdays || []).map((d) => DAYS[d]).join(", ")} ${t} · ${tz}`;
  if (s.frequency === "monthly") return `Monthly day ${s.dayOfMonth} ${t} · ${tz}`;
  return `Daily ${t} · ${tz}`;
}
function scopeText(s) {
  const n = (s.repositories || []).length;
  return { proj: s.project?.name || "All projects", repos: n ? `${n} repositor${n === 1 ? "y" : "ies"}` : "All repositories" };
}

export default function DependencySchedules({ projects = [], repos = [], orgParam, isSuper }) {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canManage = !isSuper && can("manage:dependency_security");

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    api.get("/dependency-audit-schedules" + qs({ organization: orgParam }))
      .then((r) => setRows(Array.isArray(r) ? r : r?.rows || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [orgParam]);
  useEffect(() => { load(); }, [load, reloadKey]);

  // Repositories available for the chosen project (empty selection = all).
  const reposForProject = useMemo(
    () => (form.project ? repos.filter((r) => String(pid(r.project)) === String(form.project)) : repos),
    [repos, form.project]
  );

  const openCreate = () => { setForm(emptyForm); setEditingId(null); setErrors({}); setError(""); setOpen(true); };
  const openEdit = (s) => {
    setForm({
      name: s.name || "",
      project: s.project?._id || s.project || "",
      repositories: (s.repositories || []).map((r) => r._id || r),
      frequency: s.frequency || "weekly",
      everyHours: s.everyHours ?? 6,
      times: Array.isArray(s.times) && s.times.length ? s.times : ["02:00"],
      weekdays: Array.isArray(s.weekdays) && s.weekdays.length ? s.weekdays : [1],
      dayOfMonth: s.dayOfMonth ?? 1,
      cronExpression: s.cronExpression || "0 0 * * *",
      timezone: s.timezone || "UTC",
      status: s.status || "active",
    });
    setEditingId(s._id); setErrors({}); setError(""); setOpen(true);
  };

  const save = async () => {
    const errs = {};
    if (!form.name.trim()) errs.name = "Schedule name is required.";
    if (["daily", "weekly", "monthly"].includes(form.frequency) && !timeOk(form.times[0])) errs.times = "Enter a valid time as HH:mm (00:00–23:59).";
    if (form.frequency === "custom" && !String(form.cronExpression).trim()) errs.cronExpression = "A cron expression is required.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    // Only keep repositories that belong to the chosen project.
    const payload = { ...form, repositories: form.repositories.filter((id) => reposForProject.some((r) => r._id === id)) };
    try {
      if (editingId) await api.put(`/dependency-audit-schedules/${editingId}`, payload);
      else await api.post("/dependency-audit-schedules", payload);
      setOpen(false); setExpanded(true); setReloadKey((k) => k + 1);
      toast.success(editingId ? "Schedule updated" : "Schedule created", "Recurring check saved.");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const toggle = async (s) => { try { await api.post(`/dependency-audit-schedules/${s._id}/toggle`); setReloadKey((k) => k + 1); } catch (e) { toast.error("Update failed", e.message); } };
  const runNow = async (s) => { try { await api.post(`/dependency-audit-schedules/${s._id}/run-now`); toast.success("Check started", "The scheduled check is now running."); } catch (e) { toast.error("Run failed", e.message); } };
  const remove = async (s) => {
    if (await confirm({ title: `Delete schedule "${s.name}"?`, message: "This recurring check will stop and be removed.", danger: true, confirmText: "Delete" })) {
      try { await api.del(`/dependency-audit-schedules/${s._id}`); setReloadKey((k) => k + 1); } catch (e) { toast.error("Delete failed", e.message); }
    }
  };
  const toggleDay = (d) => setForm((f) => ({ ...f, weekdays: f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d] }));
  const toggleRepo = (id) => setForm((f) => ({ ...f, repositories: f.repositories.includes(id) ? f.repositories.filter((x) => x !== id) : [...f.repositories, id] }));
  const setProject = (v) => setForm((f) => ({ ...f, project: v, repositories: [] })); // repos are project-scoped

  return (
    <div className="card mb-5" style={{ padding: 0 }}>
      {/* header */}
      <div className="flex items-center gap-2.5 px-4 py-3">
        <button onClick={() => setExpanded((e) => !e)} className="flex items-center gap-2.5 flex-1 text-left">
          <Icon name="chevronDown" className={`w-4 h-4 text-muted transition ${expanded ? "" : "-rotate-90"}`} />
          <Icon name="schedule" className="w-4 h-4 text-brand" />
          <span className="text-[13.5px] font-bold text-ink">Scheduled checks</span>
          <span className="text-[11px] font-bold text-dim bg-surface2 border border-line rounded-full px-2 py-0.5">{rows.length}</span>
          <span className="text-xs text-muted hidden sm:inline">Run the dependency check automatically on a recurring schedule</span>
        </button>
        {canManage && (
          <button className="btn-primary !py-1.5 !px-3 text-[13px]" onClick={openCreate} disabled={!projects.length}>
            <Icon name="plus" className="w-4 h-4" /> New schedule
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-line">
          {loading ? (
            <div className="p-6 text-center text-muted text-sm"><Spinner className="w-4 h-4" /> Loading…</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-dim">No scheduled checks yet.</p>
              {canManage && <p className="text-xs text-muted mt-1">Create one to run the check automatically (weekly is the usual choice) and email the report.</p>}
              {isSuper && <p className="text-xs text-muted mt-1">This organisation has no scheduled checks.</p>}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-bold uppercase tracking-wide text-muted border-b border-line">
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Scope</th>
                    <th className="px-4 py-2.5">Frequency</th>
                    <th className="px-4 py-2.5">Next run</th>
                    <th className="px-4 py-2.5">Last run</th>
                    <th className="px-4 py-2.5">Status</th>
                    {canManage && <th className="px-4 py-2.5" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => {
                    const sc = scopeText(s);
                    return (
                      <tr key={s._id} className="border-b border-line last:border-0 hover:bg-surface2">
                        <td className="px-4 py-3 font-semibold text-ink">{s.name}</td>
                        <td className="px-4 py-3">
                          <span className="text-dim">{sc.proj}</span>
                          <span className="block text-[11px] text-muted">{sc.repos}</span>
                        </td>
                        <td className="px-4 py-3 text-dim">{freqLabel(s)}</td>
                        <td className="px-4 py-3 text-dim">{s.status === "active" ? fmtWhen(s.nextRunAt) : <span className="text-muted">—</span>}</td>
                        <td className="px-4 py-3">
                          {s.lastRunStatus === "success" ? <span className="text-ok font-bold text-[12px]">✓ success</span>
                            : s.lastRunStatus === "failed" ? <span className="text-danger font-bold text-[12px]">✗ failed</span>
                            : <span className="text-muted text-[12px]">— never</span>}
                          {s.lastRunAt && <span className="text-muted text-[11px] ml-1.5">{fmtWhen(s.lastRunAt)}</span>}
                        </td>
                        <td className="px-4 py-3"><Badge tone={s.status === "active" ? "green" : "slate"}>{s.status}</Badge></td>
                        {canManage && (
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 justify-end whitespace-nowrap">
                              <button className="text-brand hover:underline text-xs font-semibold" onClick={() => runNow(s)}>Run</button>
                              <button className="text-dim hover:underline text-xs font-semibold" onClick={() => openEdit(s)}>Edit</button>
                              <button className="text-dim hover:underline text-xs font-semibold" onClick={() => toggle(s)}>{s.status === "active" ? "Pause" : "Resume"}</button>
                              <button className="text-danger hover:underline text-xs font-semibold" onClick={() => remove(s)}>Delete</button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* create / edit modal */}
      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? "Edit scheduled check" : "New scheduled check"} wide
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !form.name.trim()}>{saving ? <Spinner /> : editingId ? "Save changes" : "Create schedule"}</button>
        </>}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Schedule name" required error={errors.name} className="sm:col-span-2">
            <input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="e.g. Weekly — all API repositories" />
          </Field>

          <Field label="Project">
            <Select value={form.project} onChange={setProject}
              options={[{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
          </Field>
          <Field label="Timezone"><Select value={form.timezone} onChange={(v) => setForm({ ...form, timezone: v })} options={TIMEZONES} /></Field>

          <div className="sm:col-span-2">
            <label className="label">Repositories <span className="text-muted font-normal">— leave all unticked to check every repository in the project</span></label>
            <div className="max-h-40 overflow-auto bg-surface2 border border-line rounded-lg p-2 flex flex-col gap-1">
              {reposForProject.length === 0 && <p className="px-2 py-2 text-sm text-muted">No repositories in this project.</p>}
              {reposForProject.map((r) => (
                <label key={r._id} className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-surface cursor-pointer text-sm">
                  <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={form.repositories.includes(r._id)} onChange={() => toggleRepo(r._id)} />
                  <Icon name="repo" className="w-3.5 h-3.5 text-muted" />
                  <span className="text-ink">{r.name}</span>
                </label>
              ))}
            </div>
          </div>

          <Field label="Frequency"><Select value={form.frequency} onChange={(v) => setForm({ ...form, frequency: v })} options={FREQUENCIES} /></Field>

          {form.frequency === "hourly" && (
            <Field label="Every X hours"><input type="number" min="1" max="24" className="input" value={form.everyHours} onChange={(e) => setForm({ ...form, everyHours: +e.target.value })} /></Field>
          )}
          {["daily", "weekly", "monthly"].includes(form.frequency) && (
            <Field label="Time (HH:mm)" error={errors.times}><input className={inputCls(errors.times)} value={form.times[0]} onChange={(e) => { setForm({ ...form, times: [e.target.value] }); if (errors.times) setErrors({ ...errors, times: undefined }); }} placeholder="02:00" /></Field>
          )}
          {form.frequency === "monthly" && (
            <Field label="Day of month"><input type="number" min="1" max="31" className="input" value={form.dayOfMonth} onChange={(e) => setForm({ ...form, dayOfMonth: +e.target.value })} /></Field>
          )}
          {form.frequency === "custom" && (
            <Field label="Cron expression" error={errors.cronExpression}><input className={inputCls(errors.cronExpression) + " font-mono"} value={form.cronExpression} onChange={(e) => { setForm({ ...form, cronExpression: e.target.value }); if (errors.cronExpression) setErrors({ ...errors, cronExpression: undefined }); }} placeholder="0 0 * * *" /></Field>
          )}

          <Field label="Status"><Select value={form.status} onChange={(v) => setForm({ ...form, status: v })} options={STATUSES} /></Field>

          {form.frequency === "weekly" && (
            <div className="sm:col-span-2">
              <label className="label">Weekdays</label>
              <div className="flex gap-2 flex-wrap">
                {DAYS.map((d, i) => (
                  <button key={i} type="button" onClick={() => toggleDay(i)}
                    className={`px-3 py-1.5 rounded-lg text-xs border ${form.weekdays.includes(i) ? "bg-brand/20 border-brand text-ink" : "border-line text-dim"}`}>{d}</button>
                ))}
              </div>
            </div>
          )}

          <div className="sm:col-span-2 flex items-start gap-2.5 bg-brand/8 border border-brand/25 rounded-lg px-3.5 py-3 text-[12.5px] text-dim">
            <Icon name="schedule" className="w-4 h-4 text-brand shrink-0 mt-0.5" />
            <span>Each run reads the selected repositories, refreshes their findings, and emails the PDF report to the organisation owner + the project's members (<b className="text-ink">Checked by: Scheduled check</b>). Resolved and ignored findings stay that way — nothing is installed, updated or executed.</span>
          </div>
        </div>
        <ErrorText>{error}</ErrorText>
      </Modal>
    </div>
  );
}
