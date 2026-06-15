import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Field, Segmented, Spinner, ErrorText, useToast, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const limitLabel = (n) => (n === -1 || n == null ? "Unlimited" : n);

function UsageBar({ label, used, limit }) {
  const unlimited = limit === -1 || limit == null;
  const pct = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  const over = !unlimited && used >= limit;
  return (
    <div>
      <div className="flex items-center justify-between text-sm mb-1.5">
        <span className="text-dim">{label}</span>
        <span className="font-medium text-ink">{used} <span className="text-muted">/ {limitLabel(limit)}</span></span>
      </div>
      <div className="h-1.5 rounded-full bg-surface2 overflow-hidden">
        <div className={`h-full rounded-full ${over ? "bg-danger" : "bg-brand"}`} style={{ width: unlimited ? "8%" : `${pct}%` }} />
      </div>
    </div>
  );
}

export default function OrganizationSettings() {
  const { can, user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState("profile");
  const canManage = can("manage:organization");
  const canBilling = can("view:billing");

  return (
    <div>
      <PageHeader title="Organization" subtitle="Manage your organization profile, plan and usage." />
      <Segmented value={tab} onChange={setTab} options={[
        { value: "profile", label: "Profile", icon: <Icon name="settings" className="w-4 h-4" /> },
        ...(canBilling ? [{ value: "billing", label: "Plan & Billing", icon: <Icon name="reports" className="w-4 h-4" /> }] : []),
        ...(canManage ? [{ value: "danger", label: "Danger zone", icon: <Icon name="alert" className="w-4 h-4" /> }] : []),
      ]} />

      <div className="mt-6 max-w-3xl">
        {tab === "profile" && <ProfileTab canManage={canManage} toast={toast} />}
        {tab === "billing" && canBilling && <BillingTab canManage={can("manage:billing")} toast={toast} />}
        {tab === "danger" && canManage && <DangerTab isSuper={user?.isSuperAdmin} />}
      </div>
    </div>
  );
}

/* ---------------- Profile ---------------- */
function ProfileTab({ canManage, toast }) {
  const [org, setOrg] = useState(null);
  const [form, setForm] = useState({ name: "", timezone: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});

  useEffect(() => {
    api.get("/organizations/current").then((d) => {
      setOrg(d);
      if (d) setForm({ name: d.name || "", timezone: d.timezone || "" });
    }).catch(() => setOrg(false));
  }, []);

  const save = async () => {
    const errs = validateRequired(form, { name: "Organization name" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try { const u = await api.put("/organizations/current", form); setOrg(u); toast.success("Organization updated"); }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  if (org === null) return <Spinner />;
  if (!org) return <Card><p className="text-dim text-sm">No active organization selected.</p></Card>;

  return (
    <Card className="space-y-5">
      <div className="flex items-center gap-4 pb-4 border-b border-line">
        <span className="w-12 h-12 rounded-xl grid place-items-center text-white text-lg font-bold shrink-0"
          style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
          {(org.name || "?").trim()[0]?.toUpperCase()}
        </span>
        <div>
          <p className="font-semibold text-ink">{org.name}</p>
          <p className="text-muted text-xs">{org.memberCount} member{org.memberCount === 1 ? "" : "s"} · {org.plan?.name || "Free"} plan</p>
        </div>
      </div>

      <Field label="Organization name" required error={errors.name}>
        <input className={inputCls(errors.name)} value={form.name} disabled={!canManage} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="Acme Security" />
      </Field>
      <Field label="Timezone" hint="Default timezone for scheduled scans and reports.">
        <input className="input" value={form.timezone} disabled={!canManage} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="e.g. Asia/Kolkata" />
      </Field>

      {canManage && (
        <div className="flex items-center justify-end gap-2 pt-2">
          <ErrorText>{error}</ErrorText>
          <button className="btn-primary" onClick={save} disabled={saving || !form.name}>{saving ? <Spinner /> : "Save changes"}</button>
        </div>
      )}
    </Card>
  );
}

/* ---------------- Billing ---------------- */
function BillingTab({ canManage, toast }) {
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [busy, setBusy] = useState("");

  const load = () => api.get("/subscription").then(setData).catch(() => setData(false));
  useEffect(() => { load(); api.get("/plans").then(setPlans).catch(() => {}); }, []);

  const change = async (planKey) => {
    if (!confirm(`Switch to the ${planKey} plan?`)) return;
    setBusy(planKey);
    try { await api.put("/subscription", { planKey }); await load(); toast.success("Plan updated"); }
    catch (e) { toast.error("Change failed", e.message); } finally { setBusy(""); }
  };

  if (data === null) return <Spinner />;
  if (!data) return <Card><p className="text-dim text-sm">Billing is unavailable.</p></Card>;

  const current = data.subscription?.plan;
  const usage = data.usage || {};

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted font-semibold">Current plan</p>
            <p className="text-xl font-bold text-ink mt-1">{current?.name || "Free"}</p>
          </div>
          <Badge tone={data.subscription?.status === "active" ? "green" : "yellow"}>{data.subscription?.status || "active"}</Badge>
        </div>
        <div className="grid sm:grid-cols-3 gap-5 mt-5 pt-5 border-t border-line">
          <UsageBar label="Repositories" used={usage.repositories || 0} limit={current?.limits?.repositories} />
          <UsageBar label="Members" used={usage.members || 0} limit={current?.limits?.members} />
          <UsageBar label="Scans this month" used={usage.scansThisMonth || 0} limit={current?.limits?.scansPerMonth} />
        </div>
      </Card>

      {plans.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((p) => {
            const active = current?.key === p.key;
            return (
              <Card key={p.key} className={active ? "ring-1 ring-brand" : ""}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-ink">{p.name}</h3>
                  {active && <Badge tone="brand">current</Badge>}
                </div>
                <p className="mt-2"><span className="text-2xl font-bold text-ink">{p.price ? `$${p.price}` : "Free"}</span>{p.price ? <span className="text-muted text-sm">/mo</span> : null}</p>
                <ul className="mt-3 space-y-1.5 text-xs text-dim min-h-[72px]">
                  <li className="flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5 text-ok" /> {limitLabel(p.limits?.repositories)} repositories</li>
                  <li className="flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5 text-ok" /> {limitLabel(p.limits?.members)} members</li>
                  <li className="flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5 text-ok" /> {limitLabel(p.limits?.scansPerMonth)} scans/mo</li>
                  {(p.features || []).slice(0, 2).map((f) => (
                    <li key={f} className="flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5 text-ok" /> {f}</li>
                  ))}
                </ul>
                {canManage && (
                  <button className={`w-full mt-4 ${active ? "btn-ghost cursor-default" : "btn-primary"}`} disabled={active || busy === p.key} onClick={() => change(p.key)}>
                    {busy === p.key ? <Spinner /> : active ? "Current plan" : "Switch"}
                  </button>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {!canManage && <p className="text-xs text-muted">You can view billing but need the <b>manage:billing</b> permission to change plans.</p>}
    </div>
  );
}

/* ---------------- Danger ---------------- */
function DangerTab({ isSuper }) {
  return (
    <Card className="border-danger/40">
      <h3 className="font-semibold text-ink flex items-center gap-2"><Icon name="alert" className="w-4 h-4 text-danger" /> Danger zone</h3>
      <p className="text-sm text-dim mt-2">
        Deleting an organization permanently removes its repositories, scans and members. This action is irreversible and is not available
        as a self-service operation.
      </p>
      <p className="text-sm text-muted mt-3">
        {isSuper
          ? <>As a super admin you can suspend or remove organizations from the <Link to="/platform" className="text-brand hover:underline">All Organizations</Link> console.</>
          : <>Contact your platform administrator to suspend or delete this organization.</>}
      </p>
    </Card>
  );
}
