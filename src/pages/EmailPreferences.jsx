import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Spinner, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// Green pill switch (matches the Email Templates toggle).
function Switch({ on, onChange, disabled }) {
  return (
    <button type="button" disabled={disabled} onClick={onChange}
      className={`relative w-9 h-5 rounded-full transition shrink-0 ${on ? "bg-ok" : "bg-line"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

const CATEGORY_LABEL = { account: "Account & access", scans: "Scans & security", repos: "Repositories & schedules", system: "System" };

// Effective per-event state = explicit override, else the template's global flag.
const effective = (pref, t) => (pref?.events && t.key in pref.events ? !!pref.events[t.key] : !!t.enabled);

// One scope card (platform or organization) with a master switch + grouped events.
function ScopeCard({ icon, title, subtitle, scopeBadge, masterLabel, footer, templates, pref, scope, toast }) {
  const [master, setMaster] = useState(pref.emailEnabled !== false);
  const [events, setEvents] = useState(() => Object.fromEntries(templates.map((t) => [t.key, effective(pref, t)])));
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => {
    const g = {};
    for (const t of templates) (g[t.category] ||= []).push(t);
    return g;
  }, [templates]);

  const save = async () => {
    setSaving(true);
    try {
      await api.put("/email-preferences", { scope, emailEnabled: master, events });
      toast.success("Preferences saved", master ? undefined : "All emails for this scope are muted.");
    } catch (e) { toast.error("Save failed", e.message); } finally { setSaving(false); }
  };

  return (
    <Card pad={false} className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 grid place-items-center rounded-lg bg-brand/12 text-brand"><Icon name={icon} className="w-[18px] h-[18px]" /></span>
          <div>
            <h3 className="font-semibold text-ink flex items-center gap-2">{title}
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface2 text-dim border border-line">{scopeBadge}</span>
            </h3>
            <p className="text-xs text-muted mt-0.5">{subtitle}</p>
          </div>
        </div>
      </div>

      {/* master switch */}
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-surface2/50">
        <div>
          <p className="text-sm font-medium text-ink">{masterLabel}</p>
          <p className="text-[11px] text-muted mt-0.5">{master ? "Enabled — events below are active." : "Disabled — no emails are sent for this scope."}</p>
        </div>
        <Switch on={master} onChange={() => setMaster((m) => !m)} />
      </div>

      {/* grouped events */}
      <div className={master ? "" : "opacity-40 pointer-events-none"}>
        {Object.entries(groups).map(([cat, list]) => (
          <div key={cat}>
            <p className="px-5 pt-3 pb-1 text-[10px] uppercase tracking-wide text-muted font-semibold border-t border-line">{CATEGORY_LABEL[cat] || cat}</p>
            {list.map((t) => (
              <div key={t.key} className="flex items-center justify-between gap-3 px-5 py-2.5 border-t border-line/60">
                <div className="min-w-0">
                  <p className="text-sm text-ink truncate">{t.name}</p>
                  {t.description && <p className="text-[11px] text-muted truncate">{t.description}</p>}
                </div>
                <Switch on={!!events[t.key]} onChange={() => setEvents((e) => ({ ...e, [t.key]: !e[t.key] }))} />
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-line">
        <p className="text-[11px] text-muted">{footer}</p>
        <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner /> : "Save changes"}</button>
      </div>
    </Card>
  );
}

export default function EmailPreferences() {
  const toast = useToast();
  const [data, setData] = useState(null);

  useEffect(() => { api.get("/email-preferences").then(setData).catch(() => setData(false)); }, []);

  if (data === null) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;
  if (!data) return <PageHeader title="Email Preferences" subtitle="Unable to load email preferences." />;

  const platformTemplates = data.templates.filter((t) => t.scope === "platform");
  const orgTemplates = data.templates.filter((t) => t.scope === "organization");

  return (
    <div>
      <PageHeader title="Email Preferences" subtitle="Turn email notifications on or off — a master switch per scope, plus control over each event." />
      <div className="max-w-3xl space-y-5">
        {data.platform && (
          <ScopeCard
            icon="shield" title="Platform emails" subtitle="System notifications sent to super admins"
            scopeBadge="Super admin" masterLabel="Send platform emails"
            footer="Only super admins can change platform email preferences."
            templates={platformTemplates} pref={data.platform} scope="platform" toast={toast}
          />
        )}
        {data.organization && (
          <ScopeCard
            icon="settings" title="Organization emails"
            subtitle={`All notifications for ${data.organization.orgName || "this organization"}`}
            scopeBadge="Organization" masterLabel="Send emails for this organization"
            footer="Turning the master off mutes all emails for this organization."
            templates={orgTemplates} pref={data.organization} scope="organization" toast={toast}
          />
        )}
      </div>
    </div>
  );
}
