import { useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { Modal, Field, Select, Spinner, Badge, ErrorText, RequiredMark, useToast, useConfirm, inputCls } from "./ui.jsx";
import { Icon } from "./icons.jsx";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const RANGES = [{ value: "week", label: "This week" }, { value: "month", label: "This month" }, { value: "quarter", label: "This quarter" }, { value: "year", label: "This year" }];
const PRESET_TZ = ["UTC", "Asia/Kolkata"];
const TIMEZONES = [{ value: "UTC", label: "UTC" }, { value: "Asia/Kolkata", label: "Asia/Kolkata (IST)" }, { value: "__custom__", label: "Custom…" }];
const TZ_LABEL = { UTC: "UTC", "Asia/Kolkata": "IST" };
const tzLabel = (tz) => TZ_LABEL[tz] || tz || "UTC";
const CADENCES = [{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }, { value: "cron", label: "Custom (cron)" }];
const blank = { name: "Weekly report", enabled: true, cadence: "weekly", weekday: 1, dayOfMonth: 1, hour: 8, cron: "", timezone: "UTC", range: "week", recipients: "" };

const cadenceText = (s) => {
  if (s.cadence === "cron") return `Cron · ${s.cron || "—"} · ${tzLabel(s.timezone)}`;
  return (s.cadence === "monthly" ? `Monthly · day ${s.dayOfMonth}` : `Weekly · ${DAYS[s.weekday] || "Mon"}`) + ` · ${String(s.hour).padStart(2, "0")}:00 ${tzLabel(s.timezone)}`;
};

export default function ReportSchedulesModal({ open, onClose, orgParam }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // null=list, {}=new, {...}=edit
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isCustomTz = !PRESET_TZ.includes(form.timezone);

  const load = () => { setRows(null); api.get("/report-schedules" + qs({ organization: orgParam })).then((d) => setRows(d.rows || [])).catch(() => setRows([])); };
  useEffect(() => { if (open) { setEditing(null); load(); } }, [open, orgParam]);

  const openNew = () => { setForm(blank); setError(""); setEditing({}); };
  const openEdit = (s) => { setForm({ ...blank, ...s, recipients: (s.recipients || []).join(", ") }); setError(""); setEditing(s); };

  const save = async () => {
    setError("");
    if (!form.recipients.trim()) { setError("Add at least one recipient email address."); return; }
    if (isCustomTz) {
      if (!form.timezone.trim()) { setError("Enter a custom time zone (e.g. America/New_York)."); return; }
      try { new Intl.DateTimeFormat("en-US", { timeZone: form.timezone }); }
      catch { setError(`"${form.timezone}" is not a valid IANA time zone.`); return; }
    }
    setSaving(true);
    if (form.cadence === "cron") {
      const parts = form.cron.trim().split(/\s+/);
      if (!form.cron.trim()) { setError("Enter a cron expression (e.g. 0 8 * * 1)."); return; }
      if (parts.length < 5 || parts.length > 6) { setError("Cron must have 5 fields: min hour day-of-month month day-of-week."); return; }
    }
    const payload = { name: form.name, enabled: form.enabled, cadence: form.cadence, weekday: +form.weekday, dayOfMonth: +form.dayOfMonth, hour: +form.hour, cron: form.cron.trim(), timezone: form.timezone, range: form.range, recipients: form.recipients };
    try {
      if (editing._id) await api.put(`/report-schedules/${editing._id}` + qs({ organization: orgParam }), payload);
      else await api.post("/report-schedules" + qs({ organization: orgParam }), payload);
      setEditing(null); load(); toast.success("Schedule saved");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async (s) => {
    if (!(await confirm({ title: `Delete "${s.name}"?`, message: "This report schedule will stop sending.", danger: true, confirmText: "Delete" }))) return;
    await api.del(`/report-schedules/${s._id}` + qs({ organization: orgParam })); load(); toast.success("Schedule deleted");
  };
  const runNow = async (s) => { try { const r = await api.post(`/report-schedules/${s._id}/run` + qs({ organization: orgParam })); toast.success("Report sent", `Emailed to ${r.sent} recipient(s).`); } catch (e) { toast.error("Send failed", e.message); } };

  return (
    <Modal open={open} onClose={onClose} title={editing ? (editing._id ? "Edit schedule" : "New schedule") : "Report schedules"} wide
      footer={editing ? (
        <><button className="btn-ghost" onClick={() => setEditing(null)}>Back</button>
          <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner /> : "Save schedule"}</button></>
      ) : (
        <button className="btn-primary" onClick={openNew}><Icon name="plus" className="w-4 h-4" /> New schedule</button>
      )}>

      {editing ? (
        <div className="space-y-4">
          <p className="text-sm text-dim">Automatically email this organization's report (with the PDF attached) on a recurring schedule.</p>
          <Field label="Name"><input className={inputCls(false)} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Weekly security report" /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Cadence"><Select value={form.cadence} onChange={(v) => setForm({ ...form, cadence: v })} options={CADENCES} /></Field>
            {form.cadence === "cron"
              ? <Field label="Time zone"><Select value={isCustomTz ? "__custom__" : form.timezone} onChange={(v) => setForm({ ...form, timezone: v === "__custom__" ? "" : v })} options={TIMEZONES} /></Field>
              : form.cadence === "weekly"
                ? <Field label="Day of week"><Select value={String(form.weekday)} onChange={(v) => setForm({ ...form, weekday: +v })} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} /></Field>
                : <Field label="Day of month (1–28)"><input type="number" min="1" max="28" className={inputCls(false)} value={form.dayOfMonth} onChange={(e) => setForm({ ...form, dayOfMonth: e.target.value })} /></Field>}
            {form.cadence === "cron" ? (
              <Field label="Cron expression" required className="col-span-2">
                <input className={inputCls(false)} value={form.cron} onChange={(e) => setForm({ ...form, cron: e.target.value })} placeholder="0 8 * * 1" />
                <p className="text-[11px] text-muted mt-1">Fields: minute hour day-of-month month day-of-week. Interpreted in the selected time zone. E.g. <code className="text-dim">0 8 * * 1</code> = Mondays 08:00.</p>
              </Field>
            ) : (
              <>
                <Field label="Send hour (0–23)"><input type="number" min="0" max="23" className={inputCls(false)} value={form.hour} onChange={(e) => setForm({ ...form, hour: e.target.value })} /></Field>
                <Field label="Time zone">
                  <Select value={isCustomTz ? "__custom__" : form.timezone} onChange={(v) => setForm({ ...form, timezone: v === "__custom__" ? "" : v })} options={TIMEZONES} />
                </Field>
              </>
            )}
            {isCustomTz && (
              <Field label="Custom IANA time zone" required>
                <input className={inputCls(false)} value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value.trim() })} placeholder="e.g. America/New_York, Europe/London" />
              </Field>
            )}
            <Field label="Report range"><Select value={form.range} onChange={(v) => setForm({ ...form, range: v })} options={RANGES} /></Field>
          </div>
          <Field label="Recipients" required>
            <textarea className={`${inputCls(false)} min-h-[64px] resize-y`} value={form.recipients} onChange={(e) => setForm({ ...form, recipients: e.target.value })} placeholder="alerts@acme.com, security@acme.com" />
          </Field>
          <label className="flex items-center gap-2.5 rounded-lg border border-line bg-bg px-3 py-2.5">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            <span className="text-sm text-ink">Enabled — send on schedule</span>
          </label>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : rows === null ? (
        <div className="h-32 grid place-items-center"><Spinner /></div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-muted text-sm">No report schedules yet. Create one to email reports automatically.</div>
      ) : (
        <div className="divide-y divide-line">
          {rows.map((s) => (
            <div key={s._id} className="flex items-center gap-3 py-3">
              <span className={`w-2 h-2 rounded-full shrink-0 ${s.enabled ? "bg-ok" : "bg-muted"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap"><span className="text-sm font-medium text-ink truncate">{s.name}</span>{!s.enabled && <Badge tone="slate">paused</Badge>}</div>
                <div className="text-[11.5px] text-muted mt-0.5">{cadenceText(s)} · {s.recipients?.length || 0} recipient(s) · next {s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : "—"}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-xs">
                <button className="text-brand hover:underline" onClick={() => runNow(s)}>Run now</button>
                <button className="text-dim hover:underline" onClick={() => openEdit(s)}>Edit</button>
                <button className="text-danger hover:underline" onClick={() => remove(s)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
