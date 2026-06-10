import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Spinner, EmptyState } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import RepositoryCard from "../components/RepositoryCard.jsx";
import RepositoryFormModal from "../components/RepositoryFormModal.jsx";
import ScanModal from "../components/ScanModal.jsx";

export default function Repositories() {
  const { can } = useAuth();
  const [repos, setRepos] = useState(null);
  const [projects, setProjects] = useState([]);
  const [busy, setBusy] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [scanRepo, setScanRepo] = useState(null);

  const load = () => api.get("/repositories").then(setRepos).catch(() => setRepos([]));
  useEffect(() => {
    load();
    api.get("/projects").then(setProjects).catch(() => {});
  }, []);

  const act = async (id, fn) => { setBusy(id); try { await fn(); await load(); } catch (e) { alert(e.message); } finally { setBusy(""); } };
  const verify = (r) => act(r._id, () => api.post(`/repositories/${r._id}/verify`));
  const disconnect = (r) => act(r._id, () => api.post(`/repositories/${r._id}/disconnect`));
  const remove = (r) => { if (confirm(`Delete repository "${r.name}"?`)) act(r._id, () => api.del(`/repositories/${r._id}`)); };
  const edit = (r) => { setEditing(r); setFormOpen(true); };
  const add = () => { setEditing(null); setFormOpen(true); };

  if (!repos) return <Spinner />;

  return (
    <div>
      <PageHeader
        title="Repositories"
        subtitle="Connect repositories and run pattern scans."
        actions={can("create:repositories") && (
          <button className="btn-primary" onClick={add} disabled={!projects.length}>
            <Icon name="plus" className="w-4 h-4" /> Add Repository
          </button>
        )}
      />
      {!projects.length && (
        <p className="text-warn text-sm mb-4">Create a project first before adding repositories.</p>
      )}

      {repos.length === 0 ? (
        <EmptyState icon="⎇" title="No repositories yet" hint="Add a repository to start scanning." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {repos.map((r) => (
            <RepositoryCard
              key={r._id} repo={r} can={can} busy={busy === r._id} showProject
              onScan={setScanRepo} onVerify={verify} onDisconnect={disconnect} onEdit={edit} onDelete={remove}
            />
          ))}
        </div>
      )}

      <RepositoryFormModal
        open={formOpen} onClose={() => setFormOpen(false)} onSaved={load}
        projects={projects} editing={editing}
      />
      <ScanModal open={!!scanRepo} onClose={() => setScanRepo(null)} repo={scanRepo} onDone={load} />
    </div>
  );
}
