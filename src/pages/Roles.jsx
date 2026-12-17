import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Badge, Modal, Field, Spinner, EmptyState, ErrorText, useToast, useConfirm, validateRequired, inputCls } from "../components/ui.jsx";

export default function Roles() {
  const toast = useToast();
  const confirm = useConfirm();
  const [roles, setRoles] = useState(null);
  const [matrix, setMatrix] = useState({});
  const [editing, setEditing] = useState(null); // role object or {} for new
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const load = () => api.get("/roles").then(setRoles).catch(() => setRoles([]));
  useEffect(() => {
    load();
    api.get("/roles/permissions").then((d) => setMatrix(d.matrix)).catch(() => {});
  }, []);

  // INJECTED CAPTURED ERROR #12 (browser error in a click handler): reads a
  // property of an undefined template → TypeError on "+ New Role". Captured by
  // the window "error" listener (spec §7, browser).
  const startNew = () => { const template = undefined; setEditing({ name: "", description: "", permissions: [...template.permissions] }); setError(""); setErrors({}); };
  const startEdit = (r) => { setEditing({ ...r, permissions: [...r.permissions] }); setError(""); setErrors({}); };

  const togglePerm = (perm) =>
    setEditing((e) => ({
      ...e,
      permissions: e.permissions.includes(perm) ? e.permissions.filter((p) => p !== perm) : [...e.permissions, perm],
    }));

  const save = async () => {
    const errs = validateRequired(editing, { name: "Role name" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      if (editing._id) await api.put(`/roles/${editing._id}`, editing);
      else await api.post("/roles", editing);
      setEditing(null); load();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async (r) => { if (await confirm({ title: `Delete role "${r.name}"?`, message: "Members using this role will lose its permissions.", danger: true, confirmText: "Delete" })) { try { await api.del(`/roles/${r._id}`); load(); } catch (e) { toast.error("Delete failed", e.message); } } };

  if (!roles) return <Spinner />;

  return (
    <div>
      <PageHeader title="Roles & Permissions" subtitle="Define your organization's own roles. Roles are private to this organization."
        actions={<button className="btn-primary" onClick={startNew}>+ New Role</button>} />

      {roles.length === 0 ? (
        <EmptyState icon="⚿" title="No roles yet"
          hint="Create your organization's first role to start assigning access and inviting members."
          action={<button className="btn-primary" onClick={startNew}>+ New Role</button>} />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((r) => (
            <Card key={r._id}>
              <div className="flex items-start justify-between">
                <h3 className="font-semibold text-ink">{r.name}</h3>
                {r.isSystem && <Badge tone="purple">system</Badge>}
              </div>
              <p className="text-sm text-dim mt-1 min-h-[20px]">{r.description}</p>
              <p className="text-xs text-muted mt-3">{r.permissions.length} permissions</p>
              <div className="flex gap-2 mt-4 pt-3 border-t border-line text-xs">
                <button className="btn-ghost !px-3 !py-1" onClick={() => startEdit(r)}>Edit</button>
                {!r.isSystem && <button className="btn-danger !px-3 !py-1" onClick={() => remove(r)}>Delete</button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} wide title={editing?._id ? "Edit Role" : "New Role"}
        footer={<>
          <button className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !editing?.name}>{saving ? <Spinner /> : "Save"}</button>
        </>}>
        {editing && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Role name" required error={errors.name}><input className={inputCls(errors.name)} value={editing.name} onChange={(e) => { setEditing({ ...editing, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="e.g. Security Analyst" /></Field>
              <Field label="Description"><input className="input" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="What this role is for" /></Field>
            </div>
            <div>
              <label className="label">Permission matrix</label>
              <div className="space-y-3 max-h-72 overflow-auto pr-1">
                {Object.entries(matrix).map(([action, resources]) => (
                  <div key={action}>
                    <p className="text-xs font-bold uppercase tracking-wide text-dim mb-1.5">{action}</p>
                    <div className="flex flex-wrap gap-2">
                      {resources.map((res) => {
                        const perm = `${action}:${res}`;
                        const on = editing.permissions.includes(perm);
                        return (
                          <button key={perm} type="button" onClick={() => togglePerm(perm)}
                            className={`px-2.5 py-1 rounded-md text-xs border ${on ? "bg-brand/20 border-brand text-ink" : "border-line text-dim hover:border-line2"}`}>
                            {res.replace(/_/g, " ")}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-surface2 p-3">
              <p className="text-xs font-bold text-ink mb-2">Database Advisor permissions</p>
              <ul className="space-y-1.5 text-xs text-dim">
                <li className="flex gap-2"><span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded bg-info/15 text-info">View database advisor</span> Open the Database Advisor page and read this organization's index suggestions. No changes.</li>
                <li className="flex gap-2"><span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded bg-brand/15 text-brand">Manage database advisor</span> Everything View can do, plus run a scan and mark suggestions resolved / skipped / delete.</li>
              </ul>
            </div>
            <ErrorText>{error}</ErrorText>
          </div>
        )}
      </Modal>
    </div>
  );
}
