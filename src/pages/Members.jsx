import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Badge, Modal, Field, Select, Spinner, ErrorText, useToast, useConfirm, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { isEmail } from "../components/EmailChips.jsx";

const STATUS = ["active", "invited", "disabled"];
const STATUS_TONE = { active: "green", invited: "yellow", disabled: "slate" };
const initials = (s = "?") => s.trim().slice(0, 2).toUpperCase();
const empty = { email: "", role: "", isOwner: false, organization: "" };

export default function Members() {
  const { can, user, startViewAs } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  // Super admins default to "All organizations" here too.
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  const manage = can("manage:members");
  const allView = isSuper && org === "all";

  const [roles, setRoles] = useState([]);
  const [inviteRoles, setInviteRoles] = useState([]); // roles of the invite's TARGET org only
  const [filters, setFilters] = useState({ role: "", status: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // The org an invite will target: in the all-orgs view it's the one chosen in the
  // modal; otherwise the active org. (Empty until a super admin picks one.)
  const inviteOrg = allView ? form.organization : (org !== "all" ? org : "");

  // Roles for the active org scope — used ONLY by the toolbar role filter.
  // "all" → roles across orgs; a specific org → that org's roles.
  useEffect(() => {
    api.get("/roles" + qs({ organization: orgParam })).then(setRoles).catch(() => setRoles([]));
    // INJECTED CONSOLE ERROR #14 (browser console.error with a plain string):
    // logged every time the Members page opens.
    console.error("[members] Seat usage could not be calculated: plan limits missing for the active organization");
  }, [orgParam]);

  // Roles for the invite picker — strictly the TARGET organization's own roles, so
  // a super admin never sees another org's roles (or stale ones) before choosing.
  useEffect(() => {
    if (!open) return;
    if (isSuper && !inviteOrg) { setInviteRoles([]); return; }
    api.get("/roles" + qs(isSuper ? { organization: inviteOrg } : {}))
      .then((r) => setInviteRoles(Array.isArray(r) ? r : r.rows || []))
      .catch(() => setInviteRoles([]));
  }, [open, isSuper, inviteOrg]);

  const reload = () => setReloadKey((k) => k + 1);
  const rowOrg = (m) => (isSuper ? m.organization?._id || m.organization : undefined);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/members" + qs({
        page, pageSize, sort, dir, q,
        role: filters.role, status: filters.status, organization: orgParam,
      })),
    [filters, orgParam]
  );

  const invite = async () => {
    const errs = validateRequired(form, {
      email: "Email address",
      ...(allView ? { organization: "Organization" } : {}),
    });
    if (form.email && !isEmail(form.email)) errs.email = "Enter a valid email address.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      const targetOrg = allView ? form.organization : org !== "all" ? org : undefined;
      const res = await api.post("/members" + qs({ organization: isSuper ? targetOrg : undefined }),
        { email: form.email, role: form.role || null, isOwner: form.isOwner });
      setOpen(false); setForm(empty); reload();
      if (res?.emailSent) toast.success("Invitation sent", `An email was sent to ${res.invitedEmail || form.email}.`);
      else toast.info("Member added", `Couldn't send the invite email${res?.emailMessage ? `: ${res.emailMessage}` : ""}. Check SMTP settings.`);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const setRole = async (m, role) => {
    try { await api.patch(`/members/${m._id}` + qs({ organization: rowOrg(m) }), { role: role || null }); reload(); toast.success("Role updated"); }
    catch (e) { toast.error("Update failed", e.message); }
  };
  const setStatus = async (m, status) => {
    try { await api.patch(`/members/${m._id}` + qs({ organization: rowOrg(m) }), { status }); reload(); toast.success("Member updated"); }
    catch (e) { toast.error("Update failed", e.message); }
  };
  const remove = async (m) => {
    if (!(await confirm({ title: `Remove ${m.user?.name || m.invitedEmail}?`, message: "They will lose access to this organization.", danger: true, confirmText: "Remove" }))) return;
    try { await api.del(`/members/${m._id}` + qs({ organization: rowOrg(m) })); reload(); toast.success("Member removed"); }
    catch (e) { toast.error("Remove failed", e.message); }
  };

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "name", header: "Member", sortable: true,
      exportValue: (m) => `${m.user?.name || m.invitedEmail || "—"} <${m.user?.email || m.invitedEmail || ""}>`,
      render: (m) => {
        const name = m.user?.name || m.invitedEmail || "—";
        const email = m.user?.email || m.invitedEmail || "";
        return (
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold bg-brand/15 text-brand shrink-0">{initials(name)}</span>
            <div className="min-w-0">
              <p className="font-medium text-ink truncate flex items-center gap-2">{name}{m.isOwner && <Badge tone="purple">owner</Badge>}</p>
              <p className="text-muted text-xs truncate">{email}</p>
            </div>
          </div>
        );
      } },
    { key: "role", header: "Role", sortable: false, exportValue: (m) => (m.isOwner ? "Full access" : m.role?.name || "—"),
      render: (m) => {
        if (m.isOwner) return <span className="text-dim">Full access</span>;
        // Inline role editing only when scoped to a single org (so the offered
        // roles belong to that org); read-only in the all-orgs view.
        if (manage && !allView) {
          return (
            <Select className="!py-1 !text-xs max-w-[180px]" value={m.role?._id || m.role || ""} onChange={(v) => setRole(m, v)}
              options={[{ value: "", label: "No role (no access)" }, ...roles.map((r) => ({ value: r._id, label: r.name }))]} />
          );
        }
        return <span className="text-dim">{m.role?.name || "—"}</span>;
      } },
    { key: "status", header: "Status", sortable: true, render: (m) => <Badge tone={STATUS_TONE[m.status] || "slate"}>{m.status}</Badge> },
    // Read-only "view as". The button is hidden for members who cannot be
    // viewed, but every one of those cases is re-checked on the server — hiding
    // it is a convenience, not the control.
    ...(can("manage:impersonation")
      ? [{
          key: "viewAs",
          header: "",
          render: (m) => {
            const target = m.user?._id || m.user;
            const blocked =
              m.isOwner ? "Owner" :
              m.user?.isSuperAdmin ? "Super admin" :
              m.status !== "active" ? "Not active" :
              String(target) === String(user?._id) ? "You" : null;
            if (blocked) return <span className="text-[11px] text-muted">{blocked}</span>;
            return (
              <button
                onClick={() => viewAsMember(m)}
                className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink inline-flex items-center gap-1.5"
                title="See the app as this member (read-only)"
              >
                <Icon name="eye" className="w-3.5 h-3.5" /> View as
              </button>
            );
          },
        }]
      : []),
  ];

  const toolbar = (
    <>
      {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
      <FilterSelect icon="shield" value={filters.role} onChange={(v) => setFilters({ ...filters, role: v })}
        options={[{ value: "", label: "All roles" }, ...roles.map((r) => ({ value: r._id, label: r.name }))]} />
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUS.map((s) => ({ value: s, label: s }))]} />
    </>
  );

  const activeChips = [
    filters.role && { key: "role", label: `Role: ${roles.find((r) => r._id === filters.role)?.name || "—"}` },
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
      <button onClick={() => setFilters({ role: "", status: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  const viewAsMember = async (m) => {
    const ok = await confirm({
      title: `View the app as ${m.user?.name || "this member"}?`,
      message: "You will see exactly what they see. The session is read-only, lasts 30 minutes, and is recorded in the audit log.",
      confirmText: "Start viewing",
    });
    if (!ok) return;
    try {
      await startViewAs(m.user?._id || m.user); // reloads on success
    } catch (e) {
      toast.error("Could not start", e.message);
    }
  };

  const openInvite = () => { setForm({ ...empty, organization: org !== "all" ? org : "" }); setError(""); setErrors({}); setOpen(true); };

  return (
    <div>
      <PageHeader title="Organization Members"
        subtitle={isSuper ? "Members across every organization. Filter by organization, role or status." : "Manage who has access to this organization and what they can do."}
        actions={manage && <button className="btn-primary" onClick={openInvite}><Icon name="plus" className="w-4 h-4" /> Invite member</button>} />

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} exportName="members" getId={(m) => m._id}
        toolbar={toolbar} facets={facets} searchPlaceholder="Search name or email…"
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25} emptyIcon="◉" emptyTitle="No members"
        rowActions={manage ? (m) => (
          <div className="flex items-center gap-1 justify-end">
            {!m.isOwner && (m.status === "active"
              ? <button onClick={() => setStatus(m, "disabled")} className="text-muted hover:text-warn" title="Disable"><Icon name="pause" className="w-4 h-4" /></button>
              : <button onClick={() => setStatus(m, "active")} className="text-muted hover:text-ok" title="Activate"><Icon name="check" className="w-4 h-4" /></button>)}
            <button onClick={() => remove(m)} className="text-muted hover:text-danger" title="Remove"><Icon name="trash" className="w-4 h-4" /></button>
          </div>
        ) : undefined}
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Invite member"
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={invite} disabled={saving || !form.email || (allView && !form.organization)}>{saving ? <Spinner /> : "Send invite"}</button>
        </>}>
        <div className="space-y-4">
          {allView && (
            <Field label="Organization" required error={errors.organization} hint="Which organization to add this member to.">
              <Select value={form.organization} invalid={!!errors.organization}
                onChange={(v) => { setForm({ ...form, organization: v, role: "" }); if (errors.organization) setErrors({ ...errors, organization: undefined }); }}
                options={[{ value: "", label: "Select an organization…" }, ...organizations.map((o) => ({ value: o._id, label: o.name }))]} />
            </Field>
          )}
          <Field label="Email address" required error={errors.email} hint="If they don't have an account yet, one will be created and they'll be invited.">
            <input className={inputCls(errors.email)} type="email" value={form.email}
              onChange={(e) => { setForm({ ...form, email: e.target.value }); if (errors.email) setErrors({ ...errors, email: undefined }); }}
              placeholder="teammate@company.com" />
          </Field>
          {isSuper && !inviteOrg ? (
            <Field label="Role" hint="Select an organization above to choose from its roles.">
              <Select value="" onChange={() => {}} options={[{ value: "", label: "Select an organization first…" }]} />
            </Field>
          ) : inviteRoles.length === 0 ? (
            <div className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2.5">
              <p className="text-ink font-medium text-sm flex items-center gap-1.5"><Icon name="alert" className="w-4 h-4 text-warn" /> No roles yet</p>
              <p className="text-dim text-sm mt-1">This organization has no roles. Create a role first so you can assign one when inviting members.</p>
              <Link to="/roles" onClick={() => setOpen(false)} className="btn-primary !py-1.5 !px-3 mt-2.5 inline-flex text-xs">
                <Icon name="plus" className="w-3.5 h-3.5" /> Create a role
              </Link>
            </div>
          ) : (
            <Field label="Role">
              <Select value={form.role} onChange={(v) => setForm({ ...form, role: v })}
                options={[{ value: "", label: "No role (no access)" }, ...inviteRoles.map((r) => ({ value: r._id, label: r.name }))]} />
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm text-dim">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.isOwner} onChange={(e) => setForm({ ...form, isOwner: e.target.checked })} />
            Make this member an owner (full access)
          </label>
          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
