import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Spinner, Field, Select, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import { TIMEZONE_OPTIONS, CUSTOM_TZ, isCustomZone, isValidZone, nowIn, resolvedZone } from "../lib/timezones.js";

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
      <div className="max-w-3xl space-y-4">
        <OrganizationCard canManage={can("manage:organization")} toast={toast} />
        {canBilling
          ? <BillingTab canManage={can("manage:billing")} toast={toast} />
          : <Card><p className="text-dim text-sm">You don't have permission to view billing.</p></Card>}
      </div>
    </div>
  );
}


/* ---------------- Organisation ----------------
 * Activates PUT /api/organizations/current, which has always accepted name,
 * timezone and logo but which nothing in the app called — so the timezone that
 * every report email renders in could only be changed in the database.
 */
function OrganizationCard({ canManage, toast }) {
  const [org, setOrg] = useState(null); // null = loading, false = unavailable
  const [form, setForm] = useState({ name: "", timezone: "UTC", logo: "" });
  const [custom, setCustom] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get("/organizations/current")
      .then((d) => {
        if (!d) return setOrg(false); // super admin with no org selected
        setOrg(d);
        setForm({ name: d.name || "", timezone: d.timezone || "UTC", logo: d.logo || "" });
        setCustom(isCustomZone(d.timezone));
      })
      .catch(() => setOrg(false));
  }, []);

  if (org === null) return <Card><Spinner className="w-4 h-4" /></Card>;
  if (org === false) return null; // nothing to edit without an active organisation

  const tzOk = isValidZone(form.timezone);
  const preview = nowIn(form.timezone);
  // Intl accepts legacy abbreviations, and some are traps: "EST" resolves to
  // America/Panama, which has no daylight saving. Only warn for those — a
  // Region/City id resolving to another Region/City is a harmless rename
  // (Asia/Kolkata -> Asia/Calcutta) and warning on it would fire on the default.
  const resolved = resolvedZone(form.timezone);
  const aliased = resolved && !form.timezone.includes("/");
  const nameOk = !!form.name.trim();

  const save = async () => {
    setSaving(true);
    try {
      const d = await api.put("/organizations/current", {
        name: form.name.trim(), timezone: form.timezone.trim(), logo: form.logo.trim(),
      });
      setOrg(d);
      toast.success("Organisation updated", `Report emails now use ${d.timezone}.`);
    } catch (e) { toast.error("Save failed", e.message); } finally { setSaving(false); }
  };

  return (
    <Card>
      <div className="flex items-center gap-2.5 mb-4">
        <span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="globe" className="w-4 h-4" /></span>
        <h3 className="font-semibold text-ink">Organisation</h3>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Organisation name" required>
          <input className="input" value={form.name} disabled={!canManage}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>

        <Field label="Time zone">
          <Select
            value={custom ? CUSTOM_TZ : form.timezone}
            onChange={(v) => {
              if (v === CUSTOM_TZ) { setCustom(true); setForm({ ...form, timezone: "" }); }
              else { setCustom(false); setForm({ ...form, timezone: v }); }
            }}
            options={TIMEZONE_OPTIONS} />
        </Field>
      </div>

      {custom && (
        <Field label="Custom IANA time zone" required>
          <input className="input font-mono text-xs" value={form.timezone} placeholder="e.g. Europe/Amsterdam"
            onChange={(e) => setForm({ ...form, timezone: e.target.value.trim() })} />
        </Field>
      )}

      {/* Show the consequence before saving, rather than when the next email lands. */}
      <p className={`text-[11.5px] mt-1 ${tzOk ? "text-muted" : "text-danger"}`}>
        {tzOk
          ? <>Report emails and PDFs show this time — currently <b className="text-dim">{preview}</b>.{aliased && <> Resolves to <b className="text-warn">{resolved}</b>.</>}</>
          : <>“{form.timezone}” is not a recognised time zone. Reports would silently fall back to UTC.</>}
      </p>

      <Field label="Logo URL (optional)" className="mt-3">
        <input className="input" value={form.logo} disabled={!canManage} placeholder="https://…"
          onChange={(e) => setForm({ ...form, logo: e.target.value })} />
      </Field>

      {canManage ? (
        <div className="flex justify-end mt-4 pt-3 border-t border-line">
          <button className="btn-primary" onClick={save} disabled={saving || !tzOk || !nameOk}>
            {saving ? <Spinner /> : "Save changes"}
          </button>
        </div>
      ) : (
        <p className="text-[11.5px] text-muted mt-3">You don't have permission to change organisation settings.</p>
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
