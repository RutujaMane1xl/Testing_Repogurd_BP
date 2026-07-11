import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Spinner, EmptyState, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import RepositoryCard from "../components/RepositoryCard.jsx";
import RepositoryFormModal from "../components/RepositoryFormModal.jsx";
import ScanModal from "../components/ScanModal.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

const VISIBILITY = ["public", "private"];
const STATUS = ["connected", "disconnected", "error"];
const PAGE_SIZES = [9, 18, 30, 60];

export default function Repositories() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const [projects, setProjects] = useState([]);
  const [filters, setFilters] = useState({ project: "", visibility: "", status: "" });
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);
  const [data, setData] = useState(null); // { rows, total, filtered }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [scanRepo, setScanRepo] = useState(null);

  useEffect(() => { api.get("/projects").then(setProjects).catch(() => {}); }, []);

  // debounce search
  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);

  // reset to page 1 whenever the filters / search / page size change
  const filterKey = JSON.stringify([filters, debouncedQ, pageSize, orgParam]);
  useEffect(() => { setPage((p) => (p === 1 ? p : 1)); }, [filterKey]);

  const load = useCallback(() => {
    setLoading(true);
    return api
      .get("/repositories" + qs({
        page, pageSize, q: debouncedQ,
        project: filters.project, visibility: filters.visibility, status: filters.status,
        organization: orgParam,
      }))
      .then((res) => {
        const d = { rows: res.rows || [], total: res.total || 0, filtered: res.filtered ?? 0 };
        setData(d);
        const tp = Math.max(1, Math.ceil(d.filtered / pageSize));
        if (page > tp) setPage(tp); // e.g. deleted the last item on the last page
      })
      .catch(() => setData({ rows: [], total: 0, filtered: 0 }))
      .finally(() => setLoading(false));
  }, [page, pageSize, debouncedQ, filters, orgParam]);

  useEffect(() => { load(); }, [load]);

  const act = async (id, fn) => { setBusy(id); try { await fn(); await load(); } catch (e) { toast.error("Action failed", e.message); } finally { setBusy(""); } };
  const verify = (r) => act(r._id, () => api.post(`/repositories/${r._id}/verify`));
  const disconnect = (r) => act(r._id, () => api.post(`/repositories/${r._id}/disconnect`));
  const remove = async (r) => { if (await confirm({ title: `Delete repository "${r.name}"?`, message: "The repository and its scans/findings will be removed.", danger: true, confirmText: "Delete" })) act(r._id, () => api.del(`/repositories/${r._id}`)); };
  const edit = (r) => { setEditing(r); setFormOpen(true); };
  const add = () => { setEditing(null); setFormOpen(true); };

  const rows = data?.rows || [];
  const filtered = data?.filtered || 0;
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const start = filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filtered);
  const hasFilters = filters.project || filters.visibility || filters.status || debouncedQ;

  // numeric page window
  let s = Math.max(1, page - 2);
  let e = Math.min(totalPages, s + 4);
  s = Math.max(1, e - 4);
  const pageNums = Array.from({ length: e - s + 1 }, (_, i) => s + i);

  const pgBtn = "w-9 h-9 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 disabled:hover:text-muted text-sm";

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
      {can("create:repositories") && !projects.length && (
        <p className="text-warn text-sm mb-4">Create a project first before adding repositories.</p>
      )}

      {/* toolbar: server-side search + filters + page size */}
      <div className="card flex flex-wrap items-center gap-2 mb-5" style={{ padding: "10px 12px" }}>
        <div className="relative flex-1 min-w-[220px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or URL…"
            className="w-full bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 focus:bg-surface transition" />
        </div>
        {isSuper && (
          <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
        )}
        <FilterSelect icon="projects" value={filters.project} onChange={(v) => setFilters({ ...filters, project: v })}
          options={[{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
        <FilterSelect icon="lock" value={filters.visibility} onChange={(v) => setFilters({ ...filters, visibility: v })}
          options={[{ value: "", label: "All visibility" }, ...VISIBILITY.map((v) => ({ value: v, label: v }))]} />
        <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
          options={[{ value: "", label: "All statuses" }, ...STATUS.map((s) => ({ value: s, label: s }))]} />
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-sm text-muted">
          <span>Per page</span>
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}
            className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      {/* grid */}
      {!data ? (
        <div className="grid place-items-center py-16"><Spinner className="w-6 h-6" /></div>
      ) : rows.length === 0 ? (
        <EmptyState icon="⎇"
          title={hasFilters ? "No matching repositories" : "No repositories yet"}
          hint={hasFilters ? "Adjust the search or filters." : "Add a repository to start scanning."} />
      ) : (
        <div className={`grid sm:grid-cols-2 lg:grid-cols-3 gap-4 transition ${loading ? "opacity-60 pointer-events-none" : ""}`}>
          {rows.map((r) => (
            <RepositoryCard
              key={r._id} repo={r} can={can} busy={busy === r._id} showProject showOrg={showOrg}
              onScan={setScanRepo} onVerify={verify} onDisconnect={disconnect} onEdit={edit} onDelete={remove}
            />
          ))}
        </div>
      )}

      {/* server-side pagination footer */}
      {filtered > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 mt-5" style={{ padding: "12px 16px" }}>
          <div className="text-sm text-muted">
            Showing <b className="text-ink">{start.toLocaleString()}–{end.toLocaleString()}</b> of{" "}
            <b className="text-ink">{filtered.toLocaleString()}</b> repositories
          </div>
          <div className="flex items-center gap-1">
            <button disabled={page === 1} onClick={() => setPage(1)} className={pgBtn} title="First">«</button>
            <button disabled={page === 1} onClick={() => setPage(page - 1)} className={pgBtn} title="Previous">‹</button>
            {pageNums.map((n) => (
              <button key={n} onClick={() => setPage(n)}
                className={`min-w-9 h-9 px-2 grid place-items-center rounded-lg border text-sm font-medium ${n === page ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>
                {n}
              </button>
            ))}
            <button disabled={page === totalPages} onClick={() => setPage(page + 1)} className={pgBtn} title="Next">›</button>
            <button disabled={page === totalPages} onClick={() => setPage(totalPages)} className={pgBtn} title="Last">»</button>
          </div>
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
