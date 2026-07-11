import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  PageHeader, Badge, Stat, Modal, Field, Select, Spinner, ErrorText,
  useToast, useConfirm, validateRequired, inputCls,
} from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// Lightweight client-side IP/CIDR check (backend is authoritative).
function isIpOrCidr(v) {
  const s = String(v || "").trim();
  if (!s) return false;
  const base = s.includes("/") ? s.slice(0, s.indexOf("/")) : s;
  const prefix = s.includes("/") ? s.slice(s.indexOf("/") + 1) : null;
  if (prefix !== null && !/^\d{1,3}$/.test(prefix)) return false;
  if (base.includes(":")) { // IPv6 (loose)
    if (!/^[0-9a-fA-F:]+$/.test(base) || (base.match(/::/g) || []).length > 1) return false;
    return prefix === null || Number(prefix) <= 128;
  }
  const parts = base.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return false;
  return prefix === null || Number(prefix) <= 32;
}

const STATUS_TONE = { success: "green", failed: "yellow", blocked: "red" };
const scopeName = (r) => r.organization?.name || "Platform";
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");
const maskIp = (ip) => { const p = String(ip || "").split("."); return p.length === 4 ? `${p[0]}.${p[1]}.x.x` : (ip || "—"); };

const blankRule = { type: "block", address: "", reason: "", enabled: true, scope: "platform" };

export default function IpSecurity() {
  const { user, can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { isSuper, organizations, org, setOrg, orgParam } = useOrgFilter();
  const canManage = can("manage:security");

  const [tab, setTab] = useState("block"); // block | whitelist | attempts
  const [stats, setStats] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState({ status: "" });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blankRule);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const reload = () => setReloadKey((k) => k + 1);
  const loadStats = useCallback(() => {
    api.get("/ip-rules/stats" + qs({ organization: orgParam })).then(setStats).catch(() => setStats(null));
  }, [orgParam]);
  useEffect(() => { loadStats(); }, [loadStats, reloadKey]);

  // For super admins, writes are scoped to the rule's own org (or platform).
  const writeOrg = (rule) => (isSuper ? (rule?.organization?._id || rule?.organization || "all") : undefined);

  const rulesFetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/ip-rules" + qs({ page, pageSize, sort, dir, q, type: tab, organization: orgParam })),
    [tab, orgParam]
  );
  const attemptsFetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/login-attempts" + qs({ page, pageSize, sort, dir, q, status: filters.status, organization: orgParam })),
    [filters, orgParam]
  );

  /* ---------- create / edit ---------- */
  const openNew = (type) => { setEditing(null); setForm({ ...blankRule, type, scope: isSuper ? "platform" : "" }); setErrors({}); setFormError(""); setOpen(true); };
  const openEdit = (rule) => {
    setEditing(rule);
    setForm({ type: rule.type, address: rule.address, reason: rule.reason || "", enabled: rule.enabled, scope: rule.organization?._id || "platform" });
    setErrors({}); setFormError(""); setOpen(true);
  };

  const save = async () => {
    const errs = validateRequired(form, { address: "IP address" });
    if (form.address && !isIpOrCidr(form.address)) errs.address = "Enter a valid IP address or CIDR range.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setFormError("");
    const body = { type: form.type, address: form.address.trim(), reason: form.reason, enabled: form.enabled };
    const orgW = editing ? writeOrg(editing) : (isSuper ? (form.scope === "platform" ? "all" : form.scope) : undefined);
    try {
      if (editing) await api.put(`/ip-rules/${editing._id}` + qs({ organization: orgW }), body);
      else await api.post("/ip-rules" + qs({ organization: orgW }), body);
      setOpen(false); reload();
      toast.success(editing ? "Rule updated" : `IP ${form.type === "block" ? "blocked" : "whitelisted"}`);
    } catch (e) { setFormError(e.message); } finally { setSaving(false); }
  };

  const toggle = async (rule) => {
    try { await api.patch(`/ip-rules/${rule._id}/toggle` + qs({ organization: writeOrg(rule) })); reload(); }
    catch (e) { toast.error("Update failed", e.message); }
  };
  const remove = async (rule) => {
    if (!(await confirm({ title: `Remove ${rule.address}?`, message: `This IP rule will be removed from the ${rule.type} list.`, danger: true, confirmText: "Remove" }))) return;
    try { await api.del(`/ip-rules/${rule._id}` + qs({ organization: writeOrg(rule) })); reload(); toast.success("Rule removed"); }
    catch (e) { toast.error("Delete failed", e.message); }
  };

  /* ---------- columns ---------- */
  const ruleColumns = [
    { key: "address", header: "IP address", sortable: true, className: "font-mono text-xs text-ink" },
    ...(isSuper ? [{ key: "scope", header: "Scope", sortable: false, exportValue: scopeName,
      render: (r) => r.organization ? <span className="text-dim">{r.organization.name}</span> : <Badge tone="purple">Platform</Badge> }] : []),
    { key: "reason", header: tab === "whitelist" ? "Description" : "Reason", sortable: false,
      render: (r) => <span className="text-dim">{r.reason || "—"}</span> },
    { key: "enabled", header: "Status", sortable: true,
      exportValue: (r) => (r.enabled ? "Active" : "Disabled"),
      render: (r) => <Badge tone={r.enabled ? (tab === "block" ? "red" : "green") : "slate"}>{r.enabled ? "Active" : "Disabled"}</Badge> },
    { key: "createdAt", header: "Added", sortable: true,
      exportValue: (r) => new Date(r.createdAt).toLocaleString(),
      render: (r) => <span className="text-muted" title={new Date(r.createdAt).toLocaleString()}>{relativeTime(r.createdAt)}</span> },
  ];

  const attemptColumns = [
    { key: "email", header: "User", sortable: true, className: "text-ink",
      render: (a) => <span className="font-medium">{a.email || "—"}</span> },
    ...(isSuper ? [{ key: "organization", header: "Organization", sortable: false,
      exportValue: (a) => a.organization?.name || "—", render: (a) => <span className="text-dim">{a.organization?.name || "—"}</span> }] : []),
    { key: "ip", header: "IP", sortable: true, className: "font-mono text-xs text-dim",
      exportValue: (a) => a.ip, render: (a) => maskIp(a.ip) },
    { key: "device", header: "Browser · Device", sortable: false, hideable: true,
      exportValue: (a) => `${a.browser || "—"} · ${capitalize(a.device)}`,
      render: (a) => <span className="text-dim">{a.browser || "—"} · <span className="text-muted">{capitalize(a.device)}</span></span> },
    { key: "status", header: "Status", sortable: true,
      render: (a) => <Badge tone={STATUS_TONE[a.status] || "slate"}>{capitalize(a.status)}</Badge> },
    { key: "createdAt", header: "When", sortable: true,
      exportValue: (a) => new Date(a.createdAt).toLocaleString(),
      render: (a) => <span className="text-muted" title={new Date(a.createdAt).toLocaleString()}>{relativeTime(a.createdAt)}</span> },
  ];

  const TABS = [
    { key: "block", label: "Blocked IPs", icon: "ban" },
    { key: "whitelist", label: "Whitelist", icon: "shield" },
    { key: "attempts", label: "Login Attempts", icon: "logout" },
  ];

  // Exclude the built-in Super Admin (default) org from both the filter and the
  // scope picker — its members are super admins, who are never blocked.
  const scopeOrgs = organizations.filter((o) => !o.isDefault);
  const orgToolbar = isSuper ? (
    <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(scopeOrgs)} />
  ) : null;

  return (
    <div>
      <PageHeader title="IP Blocker & Whitelist"
        subtitle="Block or whitelist IP addresses and review login attempts for your organization."
        actions={canManage && tab !== "attempts" && (
          <button className="btn-primary" onClick={() => openNew(tab === "whitelist" ? "whitelist" : "block")}>
            <Icon name="plus" className="w-4 h-4" /> Add IP
          </button>
        )} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Stat icon={<Icon name="lock" className="w-5 h-5" />} tone="red" label="Blocked IPs" value={stats ? stats.blocked.toLocaleString() : "—"} />
        <Stat icon={<Icon name="shield" className="w-5 h-5" />} tone="green" label="Whitelisted IPs" value={stats ? stats.whitelisted.toLocaleString() : "—"} />
        <Stat icon={<Icon name="logout" className="w-5 h-5" />} tone="yellow" label="Failed logins · 24h" value={stats ? stats.failedLogins24h.toLocaleString() : "—"} />
        <Stat icon={<Icon name="alert" className="w-5 h-5" />} tone="red" label="Blocked logins · 24h" value={stats ? stats.blockedLogins24h.toLocaleString() : "—"} />
      </div>

      <div className="flex gap-5 border-b border-line mb-4 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`py-2.5 text-sm inline-flex items-center gap-2 border-b-2 -mb-px whitespace-nowrap transition ${tab === t.key ? "text-ink border-brand font-medium" : "text-dim border-transparent hover:text-ink"}`}>
            <Icon name={t.icon} className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab !== "attempts" ? (
        <DataTable key={tab} columns={ruleColumns} fetcher={rulesFetcher} filterDeps={[tab, orgParam, reloadKey]}
          exportName={`ip-${tab}`} searchPlaceholder="Search IP address…" toolbar={orgToolbar}
          initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
          rowActions={canManage ? (r) => (
            <div className="flex items-center gap-1.5 justify-end">
              <button onClick={() => toggle(r)} className="text-muted hover:text-ink" title={r.enabled ? "Disable" : "Enable"}>
                <Icon name={r.enabled ? "pause" : "play"} className="w-4 h-4" />
              </button>
              <button onClick={() => openEdit(r)} className="text-muted hover:text-ink" title="Edit"><Icon name="pencil" className="w-4 h-4" /></button>
              <button onClick={() => remove(r)} className="text-muted hover:text-danger" title="Delete"><Icon name="trash" className="w-4 h-4" /></button>
            </div>
          ) : undefined}
          emptyIcon={tab === "block" ? "⛔" : "✅"} emptyTitle={tab === "block" ? "No blocked IPs" : "No whitelisted IPs"}
          emptyHint={canManage ? "Add an IP address or CIDR range to get started." : undefined} />
      ) : (
        <DataTable key="attempts" columns={attemptColumns} fetcher={attemptsFetcher} filterDeps={[filters, orgParam, reloadKey]}
          exportName="login-attempts" searchPlaceholder="Search email or IP…"
          toolbar={<>{orgToolbar}
            <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
              options={[{ value: "", label: "All statuses" }, ...["success", "failed", "blocked"].map((s) => ({ value: s, label: capitalize(s) }))]} />
          </>}
          initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
          emptyIcon="🔑" emptyTitle="No login attempts" emptyHint="Login activity will appear here." />
      )}

      {/* Add / edit rule */}
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit IP rule" : "Add IP"}
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !form.address}>{saving ? <Spinner /> : "Save"}</button>
        </>}>
        <div className="space-y-4">
          <Field label="Type">
            <Select value={form.type} onChange={(v) => setForm({ ...form, type: v })}
              options={[{ value: "block", label: "Block" }, { value: "whitelist", label: "Whitelist" }]} />
          </Field>

          {isSuper && (
            <Field label="Scope" required hint="Platform-wide applies to every organization. Super admins are never blocked by any rule.">
              <Select value={form.scope} onChange={(v) => setForm({ ...form, scope: v })}
                options={[
                  { value: "platform", label: "Platform-wide (all organizations)" },
                  ...scopeOrgs.map((o) => ({ value: o._id, label: o.name })),
                ]} />
            </Field>
          )}

          <Field label="IP address or CIDR" required error={errors.address}>
            <input className={inputCls(errors.address) + " font-mono"} value={form.address}
              onChange={(e) => { setForm({ ...form, address: e.target.value }); if (errors.address) setErrors({ ...errors, address: undefined }); }}
              placeholder="e.g. 192.168.1.10 or 103.25.12.0/24" />
            {!errors.address && <p className="text-[11px] text-muted mt-1.5">IPv4 or IPv6. Use CIDR for a range.</p>}
          </Field>

          <Field label={form.type === "whitelist" ? "Description" : "Reason"}>
            <input className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder={form.type === "whitelist" ? "e.g. Office VPN" : "e.g. Brute-force attempts"} />
          </Field>

          <label className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2.5">
            <span><span className="text-sm text-ink">Active</span><span className="block text-[11px] text-muted">Enforce this rule immediately.</span></span>
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          </label>

          <ErrorText>{formError}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
