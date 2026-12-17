import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Badge, Stat, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { isEmail } from "../components/EmailChips.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const STATUS_TONE = { active: "green", suspended: "red" };
const statusLabel = (s) => (s === "active" ? "Active" : "Inactive");
const AV = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#e11d48"];
const avColor = (n = "") => AV[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];

// Sortable table header cell.
function SortTh({ k, sort, onSort, align, children }) {
  const active = sort.key === k;
  return (
    <th onClick={() => onSort(k)} className={`px-4 py-3 font-bold cursor-pointer select-none hover:text-ink transition ${align === "right" ? "text-right" : ""}`}>
      <span className={`inline-flex items-center gap-1 ${align === "right" ? "flex-row-reverse" : ""}`}>
        {children}
        <Icon name={active ? (sort.dir === "asc" ? "chevronUp" : "chevronDown") : "sortArrows"} className={`w-3.5 h-3.5 ${active ? "text-brand" : "text-muted/40"}`} />
      </span>
    </th>
  );
}

export default function Platform() {
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [orgs, setOrgs] = useState(null);
  const [plans, setPlans] = useState([]);
  const [open, setOpen] = useState(false);
  const blank = { name: "", ownerName: "", ownerEmail: "", plan: "free", status: "active" };
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [delOrg, setDelOrg] = useState(null); // org pending deletion
  const [delText, setDelText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState({ status: "", plan: "" });
  const [sort, setSort] = useState({ key: "name", dir: "asc" });

  // Client-side search + filter + sort (org count is small).
  const list = useMemo(() => {
    let rows = orgs || [];
    const q = query.trim().toLowerCase();
    if (q) rows = rows.filter((o) => (o.name || "").toLowerCase().includes(q));
    if (filters.status) rows = rows.filter((o) => o.status === filters.status);
    if (filters.plan) rows = rows.filter((o) => (o.plan?.key || "") === filters.plan);
    const val = (o) => ({
      name: (o.name || "").toLowerCase(),
      plan: (o.plan?.name || "").toLowerCase(),
      memberCount: o.memberCount || 0,
      repoCount: o.repoCount || 0,
      status: o.status || "",
      createdAt: new Date(o.createdAt || 0).getTime(),
    }[sort.key]);
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => { const x = val(a), y = val(b); return x < y ? -dir : x > y ? dir : 0; });
  }, [orgs, query, filters, sort]);

  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  const hasFilters = query || filters.status || filters.plan;

  const loadStats = () => api.get("/platform/stats").then(setStats).catch(() => {});
  const loadOrgs = () => api.get("/platform/organizations").then(setOrgs).catch(() => setOrgs([]));
  useEffect(() => { loadStats(); loadOrgs(); api.get("/plans").then(setPlans).catch(() => {}); }, []);

  const create = async () => {
    const errs = validateRequired(form, { name: "Organization name", ownerEmail: "Owner / Admin email" });
    if (form.ownerEmail && !isEmail(form.ownerEmail)) errs.ownerEmail = "Enter a valid email address.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      const res = await api.post("/platform/organizations", form);
      setOpen(false); setForm(blank);
      loadStats(); loadOrgs();
      if (res?.emailSent) toast.success("Organization created", `An activation email was sent to ${form.ownerEmail}.`);
      else toast.info("Organization created", "Couldn't send the activation email — check SMTP settings.");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const setStatus = async (o, status) => {
    try { await api.patch(`/platform/organizations/${o._id}`, { status }); loadOrgs(); toast.success(status === "active" ? "Organization activated" : "Organization suspended"); }
    catch (e) { toast.error("Update failed", e.message); }
  };
  const setPlan = async (o, plan) => {
    try { await api.patch(`/platform/organizations/${o._id}`, { plan }); loadOrgs(); toast.success("Plan updated"); }
    catch (e) { toast.error("Update failed", e.message); }
  };
  const confirmDelete = async () => {
    setDeleting(true);
    try {
      const res = await api.del(`/platform/organizations/${delOrg._id}`);
      const n = Object.values(res.deleted || {}).reduce((a, b) => a + b, 0);
      setDelOrg(null); setDelText(""); loadStats(); loadOrgs();
      toast.success("Organization deleted", `${delOrg.name} and ${n} related record(s) removed.`);
    } catch (e) { toast.error("Delete failed", e.message); } finally { setDeleting(false); }
  };

  return (
    <div>
      <PageHeader title="All Organizations" subtitle="Manage every organization on this RepoGuard instance."
        actions={<button className="btn-primary" onClick={() => {
          setForm(blank); setError(""); setErrors({}); setOpen(true);
          // INJECTED RUNTIME ERROR #5 (frontend unhandled promise rejection): calls an
          // endpoint that doesn't exist (404) with no .catch() on the promise.
          api.get("/platform/org-templates").then((r) => setForm({ ...blank, ...r.items[0] }));
        }}><Icon name="plus" className="w-4 h-4" /> New organization</button>} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat icon={<Icon name="globe" className="w-5 h-5" />} label="Organizations" tone="blue" value={stats?.organizations ?? "—"} />
        <Stat icon={<Icon name="users" className="w-5 h-5" />} label="Active members" tone="green" value={stats?.members ?? "—"} />
        <Stat icon={<Icon name="reports" className="w-5 h-5" />} label="Subscriptions" tone="purple" value={stats?.subscriptions ?? "—"} />
        <Stat icon={<Icon name="user" className="w-5 h-5" />} label="Total users" tone="slate" value={stats?.users ?? "—"} />
      </div>

      {/* toolbar: search + filters */}
      <div className="card flex flex-wrap items-center gap-2 mb-4" style={{ padding: "10px 12px" }}>
        <div className="relative flex-1 min-w-[220px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search organizations…"
            className="w-full bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 focus:bg-surface transition" />
        </div>
        <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
          options={[{ value: "", label: "All statuses" }, { value: "active", label: "Active" }, { value: "suspended", label: "Inactive" }]} />
        <FilterSelect icon="reports" value={filters.plan} onChange={(v) => setFilters({ ...filters, plan: v })}
          options={[{ value: "", label: "All plans" }, ...plans.map((p) => ({ value: p.key, label: p.name }))]} />
        <div className="flex-1" />
        <span className="text-xs text-muted whitespace-nowrap">{list.length} of {orgs?.length || 0} organization{(orgs?.length || 0) === 1 ? "" : "s"}</span>
      </div>

      {orgs === null ? (
        <div className="grid place-items-center py-16"><Spinner className="w-6 h-6" /></div>
      ) : (
        <Card pad={false} className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface2/60 text-left text-[11px] uppercase tracking-wide text-muted">
                <SortTh k="name" sort={sort} onSort={toggleSort}>Organization</SortTh>
                <SortTh k="plan" sort={sort} onSort={toggleSort}>Plan</SortTh>
                <SortTh k="memberCount" sort={sort} onSort={toggleSort} align="right">Members</SortTh>
                <SortTh k="repoCount" sort={sort} onSort={toggleSort} align="right">Repos</SortTh>
                <SortTh k="createdAt" sort={sort} onSort={toggleSort}>Created</SortTh>
                <SortTh k="status" sort={sort} onSort={toggleSort}>Status</SortTh>
                <th className="px-4 py-3 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <tr><td colSpan={7}><EmptyState icon="◍" title={hasFilters ? "No matching organizations" : "No organizations"} hint={hasFilters ? "Adjust the search or filters." : undefined} /></td></tr>
              ) : list.map((o) => (
                <tr key={o._id} className="border-b border-line last:border-0 hover:bg-surface2/40 transition">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-xl grid place-items-center text-white text-sm font-bold shrink-0" style={{ background: o.isDefault ? "#6366f1" : avColor(o.name) }}>
                        {(o.name || "?").trim()[0]?.toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate flex items-center gap-2">{o.name}{o.isDefault && <Badge tone="slate">default</Badge>}</p>
                        <p className="text-muted text-xs truncate">{o.plan?.name || "Free"} plan</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Select className="!py-1 !text-xs max-w-[140px]" value={o.plan?.key || ""} onChange={(v) => setPlan(o, v)}
                      options={[{ value: "", label: "—" }, ...plans.map((p) => ({ value: p.key, label: p.name }))]} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-dim">{o.memberCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-dim">{o.repoCount}</td>
                  <td className="px-4 py-3 text-muted whitespace-nowrap">{o.createdAt ? relativeTime(o.createdAt) : "—"}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS_TONE[o.status] || "slate"} dot>{statusLabel(o.status)}</Badge></td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {o.status === "active"
                        ? <button onClick={() => setStatus(o, "suspended")} className="w-8 h-8 grid place-items-center rounded-lg text-muted hover:text-warn hover:bg-surface2" title="Suspend"><Icon name="pause" className="w-4 h-4" /></button>
                        : <button onClick={() => setStatus(o, "active")} className="w-8 h-8 grid place-items-center rounded-lg text-muted hover:text-ok hover:bg-surface2" title="Activate"><Icon name="check" className="w-4 h-4" /></button>}
                      {!o.isDefault && (
                        <button onClick={() => { setDelOrg(o); setDelText(""); }} className="w-8 h-8 grid place-items-center rounded-lg text-muted hover:text-danger hover:bg-surface2" title="Delete organization"><Icon name="trash" className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New organization"
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={saving || !form.name || !form.ownerEmail}>{saving ? <Spinner /> : "Create & send invite"}</button>
        </>}>
        <div className="space-y-4">
          <Field label="Organization name" required error={errors.name}><input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="e.g. Acme Security" autoFocus /></Field>
          <Field label="Owner / Admin name"><input className="input" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="e.g. Priya Shah" /></Field>
          <Field label="Owner / Admin email" required error={errors.ownerEmail} hint="An activation link will be emailed here to set their password.">
            <input className={inputCls(errors.ownerEmail)} type="email" value={form.ownerEmail} onChange={(e) => { setForm({ ...form, ownerEmail: e.target.value }); if (errors.ownerEmail) setErrors({ ...errors, ownerEmail: undefined }); }} placeholder="owner@company.com" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Plan">
              <Select value={form.plan} onChange={(v) => setForm({ ...form, plan: v })}
                options={plans.length ? plans.map((p) => ({ value: p.key, label: p.name })) : [{ value: "free", label: "Free" }]} />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(v) => setForm({ ...form, status: v })}
                options={[{ value: "active", label: "Active" }, { value: "suspended", label: "Inactive" }]} />
            </Field>
          </div>
          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>

      <Modal open={!!delOrg} onClose={() => setDelOrg(null)} title="Delete organization"
        footer={<>
          <button className="btn-ghost" onClick={() => setDelOrg(null)}>Cancel</button>
          <button className="btn-danger" onClick={confirmDelete} disabled={deleting || delText !== delOrg?.name}>{deleting ? <Spinner /> : "Delete organization"}</button>
        </>}>
        {delOrg && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 text-sm rounded-lg px-3 py-2.5 bg-danger/10 border border-danger/25 text-danger">
              <Icon name="alert" className="w-4 h-4 mt-0.5 shrink-0" />
              <span>This permanently deletes <b>{delOrg.name}</b> and all of its projects, repositories, scans, bugs, schedules, members and subscription. This cannot be undone.</span>
            </div>
            <Field label={<>Type <b className="text-ink">{delOrg.name}</b> to confirm</>}>
              <input className="input" value={delText} onChange={(e) => setDelText(e.target.value)} placeholder={delOrg.name} autoFocus />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
