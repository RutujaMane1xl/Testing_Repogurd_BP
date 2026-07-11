import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Badge, Modal, Field, Select, Spinner, ErrorText, useToast, useConfirm, validateRequired, inputCls } from "../components/ui.jsx";
import { isEmail } from "../components/EmailChips.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";

const USER_STATUS = ["active", "invited", "disabled"];

const empty = { name: "", email: "", password: "", role: "", isSuperAdmin: false };

export default function Users() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [roles, setRoles] = useState([]);
  const [filters, setFilters] = useState({ status: "", role: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.get("/roles").then(setRoles).catch(() => {}); }, []);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/users" + qs({ page, pageSize, sort, dir, q, status: filters.status, role: filters.role })),
    [filters]
  );
  const reload = () => setReloadKey((k) => k + 1);

  const create = async () => {
    const errs = validateRequired(form, {
      name: "Full name", email: "Email", password: "Temporary password",
      ...(form.isSuperAdmin ? {} : { role: "Role" }),
    });
    if (form.email && !isEmail(form.email)) errs.email = "Enter a valid email address.";
    if (form.password && form.password.length < 8) errs.password = "Password must be at least 8 characters.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try { await api.post("/users", { ...form, role: form.role || null }); setOpen(false); setForm(empty); reload(); toast.success("User created"); }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async (id) => { if (await confirm({ title: "Delete user?", message: "This user account will be permanently removed.", danger: true, confirmText: "Delete" })) { await api.del(`/users/${id}`); reload(); toast.success("User deleted"); } };
  const setStatus = async (id, status) => {
    try { await api.patch(`/users/${id}/status`, { status }); reload(); toast.success(status === "active" ? "User activated" : "User deactivated"); }
    catch (e) { toast.error("Action failed", e.message); }
  };
  const roleName = (r) => (typeof r === "object" ? r?.name : roles.find((x) => x._id === r)?.name) || "—";

  const toolbar = (
    <>
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...USER_STATUS.map((s) => ({ value: s, label: s }))]} />
      <FilterSelect icon="shield" value={filters.role} onChange={(v) => setFilters({ ...filters, role: v })}
        options={[{ value: "", label: "All roles" }, ...roles.map((r) => ({ value: r._id, label: r.name }))]} />
    </>
  );

  const activeChips = [
    filters.status && { key: "status", label: `Status: ${filters.status}` },
    filters.role && { key: "role", label: `Role: ${roles.find((r) => r._id === filters.role)?.name || "—"}` },
  ].filter(Boolean);
  const facets = activeChips.length ? (
    <>
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Filters</span>
      {activeChips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-brand/10 text-brand">
          {c.label}<button onClick={() => setFilters({ ...filters, [c.key]: "" })} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
        </span>
      ))}
      <button onClick={() => setFilters({ status: "", role: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  const columns = [
    { key: "name", header: "Name", sortable: true, className: "text-ink font-medium" },
    { key: "email", header: "Email", sortable: true, className: "text-dim" },
    { key: "role", header: "Role", exportValue: (u) => (u.isSuperAdmin ? "Super Admin" : roleName(u.role)),
      render: (u) => (u.isSuperAdmin ? <Badge tone="purple">Super Admin</Badge> : <span className="text-dim">{roleName(u.role)}</span>) },
    { key: "status", header: "Status", sortable: true, render: (u) => <Badge tone={u.status === "active" ? "green" : "slate"}>{u.status}</Badge> },
    { key: "lastLoginAt", header: "Last login", sortable: true, exportValue: (u) => (u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "never"),
      render: (u) => <span className="text-muted">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "never"}</span> },
  ];

  return (
    <div>
      <PageHeader title="System Users" subtitle="Manage admins and sub-admins."
        actions={can("create:users") && <button className="btn-primary" onClick={() => { setForm(empty); setError(""); setErrors({}); setOpen(true); }}><Icon name="plus" className="w-4 h-4" /> New User</button>} />

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, reloadKey]} exportName="users" getId={(u) => u.id}
        toolbar={toolbar} facets={facets} searchPlaceholder="Search name, email…"
        initialSort={{ key: "name", dir: "asc" }} emptyIcon="◉" emptyTitle="No users"
        rowActions={(can("create:users") || can("delete:users")) ? (u) => (
          <div className="flex items-center gap-1 justify-end">
            {can("create:users") && !u.isSuperAdmin && (
              u.status === "active"
                ? <button onClick={() => setStatus(u.id, "disabled")} className="text-muted hover:text-warn" title="Deactivate"><Icon name="pause" className="w-4 h-4" /></button>
                : <button onClick={() => setStatus(u.id, "active")} className="text-muted hover:text-ok" title="Activate"><Icon name="check" className="w-4 h-4" /></button>
            )}
            {can("delete:users") && (
              <button onClick={() => remove(u.id)} className="text-muted hover:text-danger" title="Delete"><Icon name="trash" className="w-4 h-4" /></button>
            )}
          </div>
        ) : undefined}
      />

      <Modal open={open} onClose={() => setOpen(false)} title="New User"
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={saving || !form.name || !form.email || !form.password}>{saving ? <Spinner /> : "Create"}</button>
        </>}>
        <div className="space-y-4">
          <Field label="Full name" required error={errors.name}><input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="e.g. Priya Shah" /></Field>
          <Field label="Email" required error={errors.email}><input className={inputCls(errors.email)} type="email" value={form.email} onChange={(e) => { setForm({ ...form, email: e.target.value }); if (errors.email) setErrors({ ...errors, email: undefined }); }} placeholder="name@company.com" /></Field>
          <Field label="Temporary password" required error={errors.password}><input className={inputCls(errors.password)} value={form.password} onChange={(e) => { setForm({ ...form, password: e.target.value }); if (errors.password) setErrors({ ...errors, password: undefined }); }} placeholder="They'll change it on first login" /></Field>
          <Field label="Role" required={!form.isSuperAdmin} error={errors.role}>
            <Select value={form.role} invalid={!!errors.role} onChange={(v) => { setForm({ ...form, role: v }); if (errors.role) setErrors({ ...errors, role: undefined }); }}
              options={[{ value: "", label: "No role (no access)" }, ...roles.map((r) => ({ value: r._id, label: r.name }))]} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-dim">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.isSuperAdmin} onChange={(e) => setForm({ ...form, isSuperAdmin: e.target.checked })} />
            Grant Super Admin (full access)
          </label>
          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
