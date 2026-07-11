import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Card, Badge, Spinner, EmptyState, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import RepositoryCard from "../components/RepositoryCard.jsx";
import RepositoryFormModal from "../components/RepositoryFormModal.jsx";
import ScanModal from "../components/ScanModal.jsx";

const envTone = { production: "red", staging: "yellow", development: "blue" };

export default function ProjectDetail() {
  const { id } = useParams();
  const { can, user, isImpersonating } = useAuth();
  const isSuper = !!user?.isSuperAdmin && !isImpersonating;
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [scanRepo, setScanRepo] = useState(null);

  // Super admins read any org's project, then act within that project's own org.
  const load = () => api.get("/projects/" + id + qs({ organization: isSuper ? "all" : undefined })).then(setData).catch(() => setData({ project: null, repositories: [] }));
  useEffect(() => { load(); }, [id]);
  const ownerOrg = isSuper ? data?.project?.organization?._id || data?.project?.organization : undefined;

  const act = async (rid, fn) => { setBusy(rid); try { await fn(); await load(); } catch (e) { toast.error("Action failed", e.message); } finally { setBusy(""); } };
  const verify = (r) => act(r._id, () => api.post("/repositories/" + r._id + "/verify" + qs({ organization: ownerOrg })));
  const disconnect = (r) => act(r._id, () => api.post("/repositories/" + r._id + "/disconnect" + qs({ organization: ownerOrg })));
  const remove = async (r) => { if (await confirm({ title: `Delete repository "${r.name}"?`, message: "The repository and its scans/findings will be removed.", danger: true, confirmText: "Delete" })) act(r._id, () => api.del("/repositories/" + r._id + qs({ organization: ownerOrg }))); };
  const edit = (r) => { setEditing(r); setFormOpen(true); };
  const add = () => { setEditing(null); setFormOpen(true); };

  if (!data) return <Spinner />;
  const { project, repositories } = data;
  if (!project) return <EmptyState icon="▢" title="Project not found" />;

  return (
    <div>
      <Link to="/projects" className="inline-flex items-center gap-1 text-sm text-dim hover:text-ink mb-4">
        <Icon name="chevronLeft" className="w-4 h-4" /> Projects
      </Link>

      <Card className="mb-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 grid place-items-center rounded-xl bg-gradient-to-br from-brand/25 to-accent/10 text-brand">
              <Icon name="projects" className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink tracking-tight">{project.name}</h1>
              <p className="text-dim text-sm mt-1 max-w-2xl">{project.description || "No description"}</p>
              <div className="flex items-center gap-2 mt-3">
                <Badge tone={envTone[project.environment]}>{project.environment}</Badge>
                <Badge tone={project.status === "active" ? "green" : "slate"}>{project.status}</Badge>
              </div>
            </div>
          </div>
          {can("create:repositories") && (
            <button className="btn-primary" onClick={add}>
              <Icon name="plus" className="w-4 h-4" /> Add Repository
            </button>
          )}
        </div>
      </Card>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-dim">Repositories ({repositories.length})</h2>
      </div>

      {repositories.length === 0 ? (
        <EmptyState icon="⎇" title="No repositories in this project" hint="Add one to start scanning." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {repositories.map((r) => (
            <RepositoryCard
              key={r._id} repo={r} can={can} busy={busy === r._id}
              onScan={setScanRepo} onVerify={verify} onDisconnect={disconnect} onEdit={edit} onDelete={remove}
            />
          ))}
        </div>
      )}

      <RepositoryFormModal
        open={formOpen} onClose={() => setFormOpen(false)} onSaved={load}
        lockedProject={project._id} editing={editing}
      />
      <ScanModal open={!!scanRepo} onClose={() => setScanRepo(null)} repo={scanRepo} onDone={load} />
    </div>
  );
}
