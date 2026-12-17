import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast, useConfirm, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import MemberAssignPicker from "../components/MemberAssignPicker.jsx";
import { useOrgFilter, orgFilterOptions, OrgTag } from "../components/orgColumn.jsx";

const ENVS = [
  { value: "development", label: "Development" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
];
const STATUS = ["active", "archived"];
const PAGE_SIZES = [9, 18, 30, 60];
const blank = { name: "", description: "", environment: "development", members: [] };

// Avatar helpers for the assigned-members stack on each card.
const AV_COLORS = ["#6f63d6", "#1d9e75", "#d4537e", "#378add", "#ba7517", "#534ab7", "#0f6e56"];
const initialsOf = (n = "?") => { const p = String(n).trim().split(/\s+/); return ((p[0]?.[0] || "") + (p[1]?.[0] || "")).toUpperCase() || "?"; };
const avColor = (key = "") => AV_COLORS[[...String(key)].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];

export default function Projects() {
  const { can, user } = useAuth();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const toast = useToast();
  const confirm = useConfirm();
  // Only org admins/owners ("*") can assign a project to specific members.
  const canAssign = !!user?.permissions?.includes("*");
  const [orgMembers, setOrgMembers] = useState([]);
  const [filters, setFilters] = useState({ environment: "", status: "" });
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);
  const [data, setData] = useState(null); // { rows, total, filtered }
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formOrg, setFormOrg] = useState(""); // org the project belongs to (for super-admin scoping)
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  // For super admins, scope a project mutation to that project's org.
  const orgQ = (o) => (isSuper ? { organization: o || undefined } : {});

  // debounce search
  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);
  // INJECTED CONSOLE ERROR #18 (browser console.warn): logged once when the
  // Projects page opens.
  useEffect(() => { console.warn("[projects] Environment list is deprecated: 'qa' will be removed, migrate projects to 'staging'"); }, []);

  // reset to page 1 when filters/search/pageSize/org change
  const filterKey = JSON.stringify([filters, debouncedQ, pageSize, orgParam]);
  useEffect(() => { setPage((p) => (p === 1 ? p : 1)); }, [filterKey]);

  const load = useCallback(() => {
    setLoading(true);
    return api
      .get("/projects" + qs({ page, pageSize, q: debouncedQ, environment: filters.environment, status: filters.status, organization: orgParam }))
      .then((res) => {
        const d = { rows: res.rows || [], total: res.total || 0, filtered: res.filtered ?? 0 };
        setData(d);
        const tp = Math.max(1, Math.ceil(d.filtered / pageSize));
        if (page > tp) setPage(tp);
      })
      .catch(() => setData({ rows: [], total: 0, filtered: 0 }))
      .finally(() => setLoading(false));
  }, [page, pageSize, debouncedQ, filters, orgParam]);

  useEffect(() => { load(); }, [load]);

  // Assignable members for the picker — scoped to the project's OWN organization
  // (so only that org's members are offered), excluding owners/admins (who already
  // see every project) and only ACTIVE members (invited/pending members who haven't
  // accepted yet can't be assigned). Loaded when the modal opens.
  useEffect(() => {
    if (!canAssign || !open) return;
    api.get("/members" + qs({ page: 1, pageSize: 200, ...orgQ(formOrg) }))
      .then((r) => setOrgMembers((r.rows || r || [])
        .filter((m) => m.user && !m.isOwner && m.status === "active")
        .map((m) => ({ id: String(m.user._id), name: m.user.name || m.invitedEmail, email: m.user.email }))))
      .catch(() => setOrgMembers([]));
  }, [canAssign, open, formOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCreate = () => { setEditingId(null); setFormOrg(orgParam && orgParam !== "all" ? orgParam : ""); setForm(blank); setError(""); setErrors({}); setOpen(true); };
  const openEdit = (p) => {
    setEditingId(p._id);
    setFormOrg(String(p.organization?._id || p.organization || ""));
    setForm({ name: p.name, description: p.description || "", environment: p.environment, members: (p.members || []).map((m) => String(m?._id || m)) });
    setError(""); setErrors({}); setOpen(true);
  };
  const save = async () => {
    const errs = validateRequired(form, { name: "Project name" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      const oq = qs(orgQ(formOrg));
      if (editingId) { await api.put(`/projects/${editingId}${oq}`, form); toast.success("Project updated"); }
      else { await api.post(`/projects${oq}`, form); toast.success("Project created"); }
      setOpen(false); load();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const remove = async (p) => {
    if (!(await confirm({ title: "Delete this project?", message: "The project and all its repositories, scans and findings will be permanently removed.", danger: true, confirmText: "Delete project" }))) return;
    await api.del(`/projects/${p._id}` + qs(orgQ(p.organization?._id || p.organization)));
    load(); toast.success("Project deleted");
  };

  const rows = data?.rows || [];
  const filtered = data?.filtered || 0;
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const start = filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filtered);
  const hasFilters = filters.environment || filters.status || debouncedQ;

  let s = Math.max(1, page - 2);
  let e = Math.min(totalPages, s + 4);
  s = Math.max(1, e - 4);
  const pageNums = Array.from({ length: e - s + 1 }, (_, i) => s + i);
  const pgBtn = "w-9 h-9 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 disabled:hover:text-muted text-sm";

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

      {/* toolbar: server-side search + filters + page size */}
      <div className="card flex flex-wrap items-center gap-2 mb-5" style={{ padding: "10px 12px" }}>
        <div className="relative flex-1 min-w-[220px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or description…"
            className="w-full bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 focus:bg-surface transition" />
        </div>
        {isSuper && (
          <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
        )}
        <FilterSelect value={filters.environment} onChange={(v) => setFilters({ ...filters, environment: v })}
          options={[{ value: "", label: "All environments" }, ...ENVS.map((e) => ({ value: e.value, label: e.label }))]} />
        <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
          options={[{ value: "", label: "All statuses" }, ...STATUS.map((s) => ({ value: s, label: s }))]} />
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-sm text-muted">
          <span>Per page</span>
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}
            className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
            {/* INJECTED CONSOLE ERROR #17 (React's own console.error): the list items
                have no `key`, so React logs "Warning: Each child in a list should have
                a unique key prop" in the browser console (development build only). */}
            {PAGE_SIZES.map((n) => <option value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      {/* grid */}
      {!data ? (
        <div className="grid place-items-center py-16"><Spinner className="w-6 h-6" /></div>
      ) : rows.length === 0 ? (
        <EmptyState icon="▢"
          title={hasFilters ? "No matching projects" : "No projects yet"}
          hint={hasFilters ? "Adjust the search or filters." : "Create your first project to get started."} />
      ) : (
        <div className={`grid sm:grid-cols-2 lg:grid-cols-3 gap-4 transition ${loading ? "opacity-60 pointer-events-none" : ""}`}>
          {rows.map((p) => (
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
              {showOrg && <div className="mt-2"><OrgTag organization={p.organization} /></div>}
              <div className="flex items-center gap-2 mt-3">
                <span className="text-[11px] text-muted">Assigned</span>
                {(() => {
                  const ms = (p.members || []).filter((m) => m && (m.name || m.email));
                  if (ms.length === 0) return <span className="text-[11px] text-muted/80">Owners &amp; admins only</span>;
                  const shown = ms.slice(0, 4);
                  const extra = ms.length - shown.length;
                  return (
                    <div className="flex">
                      {shown.map((m, i) => (
                        <span key={m._id || i} title={m.name || m.email}
                          className="w-7 h-7 rounded-full grid place-items-center text-[10px] font-semibold text-white ring-2 ring-surface"
                          style={{ background: avColor(m._id || m.email || m.name), marginLeft: i ? -8 : 0 }}>
                          {initialsOf(m.name || m.email)}
                        </span>
                      ))}
                      {extra > 0 && (
                        <span title={ms.slice(4).map((m) => m.name || m.email).join(", ")}
                          className="w-7 h-7 rounded-full grid place-items-center text-[10px] font-semibold text-dim bg-surface2 ring-2 ring-surface" style={{ marginLeft: -8 }}>
                          +{extra}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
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
                    <button onClick={() => remove(p)} className="text-danger hover:text-danger">Delete</button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* server-side pagination footer */}
      {filtered > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 mt-5" style={{ padding: "12px 16px" }}>
          <div className="text-sm text-muted">
            Showing <b className="text-ink">{start.toLocaleString()}–{end.toLocaleString()}</b> of{" "}
            <b className="text-ink">{filtered.toLocaleString()}</b> projects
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
          <Field label="Project name" required error={errors.name}>
            <input className={inputCls(errors.name)} value={form.name}
              onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }}
              placeholder="e.g. Mobile App Backend" />
          </Field>
          <Field label="Description">
            <textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What this project covers (optional)" />
          </Field>
          <Field label="Environment" required>
            <Select value={form.environment} onChange={(v) => setForm({ ...form, environment: v })} options={ENVS} />
          </Field>
          {canAssign && (
            <MemberAssignPicker
              members={orgMembers}
              value={form.members}
              onChange={(ids) => setForm({ ...form, members: ids })}
              hint="Only assigned members (plus owners & admins) can see this project and its repositories."
            />
          )}
          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
