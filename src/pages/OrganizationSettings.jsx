import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Spinner, useToast, useConfirm } from "../components/ui.jsx";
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
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canBilling = can("view:billing");

  return (
    <div>
      <PageHeader title="Plan & Billing" subtitle="Manage your plan, billing and usage." />
      <div className="max-w-3xl">
        {canBilling
          ? <BillingTab canManage={can("manage:billing")} toast={toast} />
          : <Card><p className="text-dim text-sm">You don't have permission to view billing.</p></Card>}
      </div>
    </div>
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
    if (!(await confirm({ title: `Switch to the ${planKey} plan?`, message: "Your organization's plan and limits will change immediately.", confirmText: "Switch plan" }))) return;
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
