import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast, useConfirm, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import RepoSelect from "../components/RepoSelect.jsx";
import CategoryPicker, { isNoneSelected } from "../components/CategoryPicker.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

const STATUS = ["active", "paused"];
const FREQ = ["hourly", "daily", "weekly", "monthly", "custom"];

const FREQUENCIES = [
  { value: "hourly", label: "Hourly" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "custom", label: "Custom Cron" },
];
const TIMEZONES = ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Dubai", "Australia/Sydney"].map((v) => ({ value: v, label: v }));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Human scope label from a schedule's category selection ([] = every category).
const scopeLabel = (s) => {
  const c = Array.isArray(s.scanCategories) ? s.scanCategories : [];
  return c.length === 0 ? "All categories" : `${c.length} categor${c.length === 1 ? "y" : "ies"}`;
};

const empty = {
  name: "", repository: "", scanType: "full", frequency: "daily",
  // Default to the security rule-pack categories (same as Run Scan); [] = all.
  scanCategories: ["auth", "injection", "passwords", "api", "cloud", "ai"],
  everyHours: 6, times: ["02:00"], weekdays: [1], dayOfMonth: 1,
  cronExpression: "0 0 * * *", timezone: "UTC",
};

export default function Schedules() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [repos, setRepos] = useState([]);
  const [filters, setFilters] = useState({ status: "", frequency: "", repository: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = create, id = edit
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.get("/repositories").then(setRepos).catch(() => {}); }, []);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/schedules" + qs({
        page, pageSize, sort, dir, q,
        status: filters.status, frequency: filters.frequency, repository: filters.repository,
        organization: orgParam,
      })),
    [filters, orgParam]
  );
  const reload = () => setReloadKey((k) => k + 1);

  // Open the modal in create mode.
  const openCreate = () => { setForm(empty); setEditingId(null); setError(""); setErrors({}); setOpen(true); };
  // Open the modal pre-filled from an existing schedule (edit mode). Repository is
  // populated as an object in the list — map it back to its id for the form.
  const openEdit = (s) => {
    setForm({
      name: s.name || "",
      repository: s.repository?._id || s.repository || "",
      scanType: s.scanType || "full",
      frequency: s.frequency || "daily",
      scanCategories: Array.isArray(s.scanCategories) ? s.scanCategories : empty.scanCategories,
      everyHours: s.everyHours ?? empty.everyHours,
      times: Array.isArray(s.times) && s.times.length ? s.times : empty.times,
      weekdays: Array.isArray(s.weekdays) && s.weekdays.length ? s.weekdays : empty.weekdays,
      dayOfMonth: s.dayOfMonth ?? empty.dayOfMonth,
      cronExpression: s.cronExpression || empty.cronExpression,
      timezone: s.timezone || empty.timezone,
    });
    setEditingId(s._id); setError(""); setErrors({}); setOpen(true);
  };

  const save = async () => {
    const errs = validateRequired(form, { name: "Schedule name", repository: "Repository" });
    // Frequency-specific config validation, mirroring the backend validateScheduleConfig().
    const timeOk = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t ?? "").trim());
    if (["daily", "weekly", "monthly"].includes(form.frequency)) {
      if (!form.times?.length || !form.times.every(timeOk)) errs.times = "Enter a valid time as HH:mm (00:00–23:59).";
    }
    if (form.frequency === "custom" && !String(form.cronExpression ?? "").trim()) {
      errs.cronExpression = "A cron expression is required for custom schedules.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      if (editingId) await api.put(`/schedules/${editingId}`, form);
      else await api.post("/schedules", form);
      setOpen(false); setForm(empty); setEditingId(null); reload();
    }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const toggle = async (s) => { await api.post(`/schedules/${s._id}/toggle`); reload(); };
  const runNow = async (s) => { await api.post(`/schedules/${s._id}/run-now`); toast.success("Scan triggered", `A scan for ${s.repository?.name || "the repository"} is now running.`); };
  const remove = async (s) => { if (await confirm({ title: `Delete schedule "${s.name}"?`, message: "This recurring scan will stop and be removed.", danger: true, confirmText: "Delete" })) { await api.del(`/schedules/${s._id}`); reload(); } };
  const toggleDay = (d) => setForm((f) => ({ ...f, weekdays: f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d] }));

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "name", header: "Name", sortable: true, className: "text-ink font-medium" },
    { key: "repository", header: "Repository", exportValue: (s) => s.repository?.name || "—",
      render: (s) => <span className="text-dim">{s.repository?.name || "—"}</span> },
    { key: "scanCategories", header: "Scope", sortable: false,
      exportValue: (s) => scopeLabel(s), render: (s) => <span className="text-dim">{scopeLabel(s)}</span> },
    { key: "frequency", header: "Frequency", sortable: true,
      exportValue: (s) => `${s.frequency} (${s.timezone})`,
      render: (s) => <span className="capitalize">{s.frequency} <span className="text-muted">({s.timezone})</span></span> },
    { key: "nextRunAt", header: "Next run", sortable: true,
      exportValue: (s) => (s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : "—"),
      render: (s) => <span className="text-dim">{s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : "—"}</span> },
    { key: "status", header: "Status", sortable: true,
      render: (s) => <Badge tone={s.status === "active" ? "green" : "slate"}>{s.status}</Badge> },
  ];

  const toolbar = (
    <>
      {isSuper && (
        <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
      )}
      <FilterSelect icon="repo" value={filters.repository} onChange={(v) => setFilters({ ...filters, repository: v })}
        options={[{ value: "", label: "All repositories" }, ...repos.map((r) => ({ value: r._id, label: r.name, group: r.project?.name || "Unassigned" }))]} />
      <FilterSelect value={filters.frequency} onChange={(v) => setFilters({ ...filters, frequency: v })}
        options={[{ value: "", label: "All frequencies" }, ...FREQ.map((f) => ({ value: f, label: f }))]} />
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUS.map((s) => ({ value: s, label: s }))]} />
    </>
  );

  const activeChips = [
    filters.repository && { key: "repository", label: `Repo: ${repos.find((r) => r._id === filters.repository)?.name || "—"}` },
    filters.frequency && { key: "frequency", label: `Frequency: ${filters.frequency}` },
    filters.status && { key: "status", label: `Status: ${filters.status}` },
  ].filter(Boolean);
  const facets = activeChips.length ? (
    <>
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Filters</span>
      {activeChips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-brand/10 text-brand">
          {c.label}<button onClick={() => setFilters({ ...filters, [c.key]: "" })} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
        </span>
      ))}
      <button onClick={() => setFilters({ status: "", frequency: "", repository: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  return (
    <div>
      <PageHeader
        title="Schedules"
        subtitle="Automated, recurring scans with timezone-aware cron."
        actions={can("create:schedules") && (
          <button className="btn-primary" onClick={openCreate} disabled={!repos.length}>+ New Schedule</button>
        )}
      />

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} exportName="schedules"
        toolbar={toolbar} facets={facets} searchPlaceholder="Search name, type…"
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        emptyIcon="◷" emptyTitle="No schedules yet" emptyHint="Automate scans by creating a schedule."
        rowActions={(s) => (
          <div className="flex items-center gap-2 justify-end whitespace-nowrap">
            {can("run:scans") && <button className="text-brand hover:underline text-xs" onClick={() => runNow(s)}>Run</button>}
            {can("edit:schedules") && <button className="text-dim hover:underline text-xs" onClick={() => openEdit(s)}>Edit</button>}
            {can("edit:schedules") && <button className="text-dim hover:underline text-xs" onClick={() => toggle(s)}>{s.status === "active" ? "Pause" : "Resume"}</button>}
            {can("delete:schedules") && <button className="text-danger hover:underline text-xs" onClick={() => remove(s)}>Delete</button>}
          </div>
        )}
      />

      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? "Edit Schedule" : "New Schedule"} wide
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !form.name || !form.repository || isNoneSelected(form.scanCategories)}>{saving ? <Spinner /> : editingId ? "Save changes" : "Create"}</button>
        </>}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Schedule name" required error={errors.name}><input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="e.g. Nightly security scan" /></Field>
          <Field label="Repository" required error={errors.repository}>
            <RepoSelect value={form.repository} repos={repos} invalid={!!errors.repository}
              onChange={(v) => { setForm({ ...form, repository: v }); if (errors.repository) setErrors({ ...errors, repository: undefined }); }} />
          </Field>
          <Field label="Frequency"><Select value={form.frequency} onChange={(v) => setForm({ ...form, frequency: v })} options={FREQUENCIES} /></Field>

          {form.frequency === "hourly" && (
            <Field label="Every X hours"><input type="number" min="1" max="23" className="input" value={form.everyHours} onChange={(e) => setForm({ ...form, everyHours: +e.target.value })} placeholder="6" /></Field>
          )}
          {["daily", "weekly", "monthly"].includes(form.frequency) && (
            <Field label="Time (HH:mm)" error={errors.times}><input className={inputCls(errors.times)} value={form.times[0]} onChange={(e) => { setForm({ ...form, times: [e.target.value] }); if (errors.times) setErrors({ ...errors, times: undefined }); }} placeholder="02:00" /></Field>
          )}
          {form.frequency === "monthly" && (
            <Field label="Day of month"><input type="number" min="1" max="31" className="input" value={form.dayOfMonth} onChange={(e) => setForm({ ...form, dayOfMonth: +e.target.value })} placeholder="1" /></Field>
          )}
          {form.frequency === "custom" && (
            <Field label="Cron expression" error={errors.cronExpression}><input className={inputCls(errors.cronExpression) + " font-mono"} value={form.cronExpression} onChange={(e) => { setForm({ ...form, cronExpression: e.target.value }); if (errors.cronExpression) setErrors({ ...errors, cronExpression: undefined }); }} placeholder="0 0 * * *" /></Field>
          )}

          <Field label="Timezone"><Select value={form.timezone} onChange={(v) => setForm({ ...form, timezone: v })} options={TIMEZONES} /></Field>

          <div className="sm:col-span-2">
            <label className="label">Patterns to check</label>
            <p className="text-[11px] text-muted mb-2">Choose which categories this recurring scan checks. Leave all selected for a full scan.</p>
            <CategoryPicker value={form.scanCategories} onChange={(v) => setForm({ ...form, scanCategories: v })} />
          </div>

          {form.frequency === "weekly" && (
            <div className="col-span-2">
              <label className="label">Weekdays</label>
              <div className="flex gap-2 flex-wrap">
                {DAYS.map((d, i) => (
                  <button key={i} type="button" onClick={() => toggleDay(i)}
                    className={`px-3 py-1.5 rounded-lg text-xs border ${form.weekdays.includes(i) ? "bg-brand/20 border-brand text-ink" : "border-line text-dim"}`}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <ErrorText>{error}</ErrorText>
      </Modal>
    </div>
  );
}
