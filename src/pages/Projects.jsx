import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const ENVS = [
  { value: "development", label: "Development" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
];
const blank = { name: "", description: "", environment: "development", timezone: "UTC" };

export default function Projects() {
  const { can } = useAuth();
  const toast = useToast();
  const [projects, setProjects] = useState(null);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = create mode
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = () => api.get("/projects").then(setProjects).catch(() => setProjects([]));
  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditingId(null); setForm(blank); setError(""); setOpen(true); };
  const openEdit = (p) => {
    setEditingId(p._id);
    setForm({ name: p.name, description: p.description || "", environment: p.environment, timezone: p.timezone || "UTC" });
    setError(""); setOpen(true);
  };

  const save = async () => {
    setSaving(true); setError("");
    try {
      if (editingId) {
        await api.put(`/projects/${editingId}`, form);
        toast.success("Project updated");
      } else {
        await api.post("/projects", form);
        toast.success("Project created");
      }
      setOpen(false); load();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const remove = async (id) => {
    if (!confirm("Delete this project and all its repositories?")) return;
    await api.del(`/projects/${id}`); load(); toast.success("Project deleted");
  };

  if (!projects) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle="Organize repositories into projects."
        actions={can("create:projects") && (
          <button className="btn-primary" onClick={openCreate}>
            <Icon name="plus" className="w-4 h-4" /> New Project
          </button>
        )}
      />

      {projects.length === 0 ? (
        <EmptyState icon="▢" title="No projects yet" hint="Create your first project to get started." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <Card key={p._id} className="card-hover group">
              <div className="flex items-start justify-between">
                <Link to={`/projects/${p._id}`} className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 grid place-items-center rounded-xl bg-gradient-to-br from-brand/25 to-accent/10 text-brand">
                    <Icon name="projects" className="w-5 h-5" />
                  </div>
                  <h3 className="font-semibold text-ink truncate group-hover:text-brand transition">{p.name}</h3>
                </Link>
                <Badge tone={p.environment === "production" ? "red" : p.environment === "staging" ? "yellow" : "blue"}>
                  {p.environment}
                </Badge>
              </div>
              <p className="text-sm text-dim mt-3 min-h-[40px] line-clamp-2">{p.description || "No description"}</p>
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-line text-xs">
                <Link to={`/projects/${p._id}`} className="inline-flex items-center gap-1.5 text-dim hover:text-ink">
                  <Icon name="repo" className="w-3.5 h-3.5" /> {p.repositoryCount} repositories
                </Link>
                <div className="flex items-center gap-3">
                  <Link to={`/projects/${p._id}`} className="text-brand hover:underline">Open →</Link>
                  {can("edit:projects") && (
                    <button onClick={() => openEdit(p)} className="text-dim hover:text-ink inline-flex items-center gap-1">
                      <Icon name="pencil" className="w-3.5 h-3.5" /> Edit
                    </button>
                  )}
                  {can("delete:projects") && (
                    <button onClick={() => remove(p._id)} className="text-danger hover:text-danger">Delete</button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? "Edit Project" : "New Project"}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={saving || !form.name}>
              {saving ? <Spinner /> : editingId ? "Save changes" : "Create"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Project name">
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Environment">
            <Select value={form.environment} onChange={(v) => setForm({ ...form, environment: v })} options={ENVS} />
          </Field>
          <Field label="Timezone (IANA)">
            <input className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          </Field>
          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
