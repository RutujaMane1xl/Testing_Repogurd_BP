import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Stat, Modal, Spinner, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const MONITORS = [
  { key: "visibility", label: "Visibility change", tabLabel: "Visibility Changes", severity: "High", tone: "red", icon: "lock", iconCls: "bg-danger/12 text-danger",
    desc: "Repository changed from Private → Public. Sends its own dedicated email." },
  { key: "dependencies", label: "Vulnerable dependencies", tabLabel: "Vulnerable Dependencies", severity: "Critical / High", tone: "yellow", icon: "braces", iconCls: "bg-warn/12 text-warn",
    desc: "Detects known CVEs in the repository's dependencies. Sends a separate vulnerabilities email." },
  { key: "default_branch", label: "Default branch not main", tabLabel: "Default Branch", severity: "Low", tone: "blue", icon: "repo", iconCls: "bg-brand/12 text-brand",
    desc: "Flags repositories whose default branch isn't main (e.g. master). Sends its own dedicated email." },
];

const TYPE_LABEL = { visibility: "Visibility", dependencies: "Dependency", default_branch: "Default branch" };
const TYPE_TONE = { visibility: "red", dependencies: "yellow", default_branch: "blue" };
const SEV_TONE = { critical: "red", high: "red", medium: "yellow", low: "blue", info: "slate" };
const EMAIL_TONE = { sent: "green", failed: "red", disabled: "slate", no_recipients: "yellow", smtp_off: "yellow" };
const EMAIL_LABEL = { sent: "Sent", failed: "Failed", disabled: "Email off", no_recipients: "No recipients", smtp_off: "SMTP off" };
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");

function Toggle({ on, disabled, onClick }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`w-9 h-5 rounded-full relative transition shrink-0 ${on ? "" : "bg-line2"} ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
      style={on ? { backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" } : undefined}
      aria-pressed={on}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "right-0.5" : "left-0.5"}`} />
    </button>
  );
}

export default function RepositorySecurity() {
  const { can } = useAuth();
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();

  const [stats, setStats] = useState(null);
  const [settings, setSettings] = useState(null); // null = not resolved (all-orgs)
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState({ severity: "", resolved: "" });
  const [activeMonitor, setActiveMonitor] = useState("visibility"); // which monitor tab
  const [checking, setChecking] = useState(false);
  const [detail, setDetail] = useState(null);

  const canManage = can("manage:security");
  const canEdit = canManage && !!settings;

  const loadStats = useCallback(() => {
    api.get("/repository-security/stats" + qs({ organization: orgParam })).then(setStats).catch(() => setStats(null));
  }, [orgParam]);
  const loadSettings = useCallback(() => {
    api.get("/repository-security/settings" + qs({ organization: orgParam }))
      .then((d) => setSettings(d.settings)).catch(() => setSettings(null));
  }, [orgParam]);
  useEffect(() => { loadStats(); loadSettings(); }, [loadStats, loadSettings, reloadKey]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/repository-security" + qs({ page, pageSize, sort, dir, q, type: activeMonitor, severity: filters.severity, resolved: filters.resolved, organization: orgParam })),
    [activeMonitor, filters, orgParam]
  );

  // Super admins act within each event's own organization.
  const eventOrg = (e) => (isSuper ? (e?.organization?._id || e?.organization || "all") : undefined);
  const resolveEvent = async (e, resolved) => {
    try {
      await api.patch(`/repository-security/events/${e._id}/resolve` + qs({ organization: eventOrg(e) }), { resolved });
      setDetail((d) => (d && d._id === e._id ? { ...d, resolved } : d));
      setReloadKey((k) => k + 1);
    } catch (err) { toast.error("Update failed", err.message); }
  };

  const toggleFlag = async (type, flag) => {
    if (!canEdit) return;
    const prev = settings;
    const nextVal = !settings[type][flag];
    setSettings({ ...settings, [type]: { ...settings[type], [flag]: nextVal } });
    try { await api.put("/repository-security/settings" + qs({ organization: orgParam }), { [type]: { [flag]: nextVal } }); }
    catch (e) { setSettings(prev); toast.error("Update failed", e.message); }
  };

  const checkNow = async () => {
    setChecking(true);
    try {
      const r = await api.post("/repository-security/check-now" + qs({ organization: orgParam }));
      toast.success("Check complete", `${r.checked} repos checked · ${r.changed} change(s) detected.`);
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Check failed", e.message); } finally { setChecking(false); }
  };

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "repositoryName", header: "Repository", sortable: true, className: "font-mono text-xs text-ink" },
    { key: "type", header: "Event", sortable: true,
      exportValue: (e) => `${TYPE_LABEL[e.type]}: ${e.detail}`,
      render: (e) => (
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone={TYPE_TONE[e.type]}>{TYPE_LABEL[e.type]}</Badge>
          <span className="text-dim text-xs truncate">
            {e.type === "visibility"
              ? `Private → Public${e.actor ? ` · by ${e.actor}` : ""}`
              : e.type === "default_branch"
                ? `${e.currentBranch || "—"} → main`
                : `${e.packageName || "—"}${e.cve ? ` · ${e.cve}` : ""}`}
          </span>
        </div>
      ) },
    { key: "severity", header: "Severity", sortable: true,
      render: (e) => <Badge tone={SEV_TONE[e.severity] || "slate"}>{capitalize(e.severity)}</Badge> },
    { key: "createdAt", header: "Detected", sortable: true,
      exportValue: (e) => new Date(e.createdAt).toLocaleString(),
      render: (e) => <span className="text-muted" title={new Date(e.createdAt).toLocaleString()}>{relativeTime(e.createdAt)}</span> },
    { key: "emailStatus", header: "Email", sortable: true,
      exportValue: (e) => EMAIL_LABEL[e.emailStatus] || e.emailStatus,
      render: (e) => <Badge tone={EMAIL_TONE[e.emailStatus] || "slate"}>{EMAIL_LABEL[e.emailStatus] || e.emailStatus}</Badge> },
  ];

  const toolbar = (
    <>
      {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
      <FilterSelect value={filters.severity} onChange={(v) => setFilters({ ...filters, severity: v })}
        options={[{ value: "", label: "All severities" }, ...["critical", "high", "medium", "low"].map((s) => ({ value: s, label: capitalize(s) }))]} />
      <FilterSelect value={filters.resolved} onChange={(v) => setFilters({ ...filters, resolved: v })}
        options={[{ value: "", label: "All statuses" }, { value: "false", label: "Open" }, { value: "true", label: "Resolved" }]} />
    </>
  );

  // Per-monitor open counts (from stats) for the tab badges.
  const tabCount = stats?.openByType || {};
  const am = MONITORS.find((m) => m.key === activeMonitor) || MONITORS[0]; // active monitor meta

  return (
    <div>
      <PageHeader title="Repository Security"
        subtitle="Monitor connected repositories for security events. Each check runs independently and sends its own alert."
        actions={canManage && settings && (
          <button className="btn-ghost" onClick={checkNow} disabled={checking}>
            {checking ? <Spinner /> : <><Icon name="refresh" className="w-4 h-4" /> Check now</>}
          </button>
        )} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Stat icon={<Icon name="repo" className="w-5 h-5" />} tone="blue" label="Monitored repos" value={stats ? stats.monitoredRepos.toLocaleString() : "—"} />
        <Stat icon={<Icon name="alert" className="w-5 h-5" />} tone="red" label="Open alerts" value={stats ? stats.openAlerts.toLocaleString() : "—"} />
        <Stat icon={<Icon name="braces" className="w-5 h-5" />} tone="yellow" label="Vulnerable deps" value={stats ? stats.vulnerableDeps.toLocaleString() : "—"} />
        <Stat icon={<Icon name="lock" className="w-5 h-5" />} tone="red" label="Public repos" value={stats ? stats.publicRepos.toLocaleString() : "—"} />
      </div>

      {/* One button (tab) per monitor — respective name + open count */}
      <div className="flex gap-2.5 flex-wrap mb-5">
        {MONITORS.map((m) => {
          const on = activeMonitor === m.key;
          return (
            <button key={m.key} onClick={() => setActiveMonitor(m.key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition ${on ? "border-brand bg-brand/12 text-ink" : "border-line bg-surface text-dim hover:text-ink hover:border-line2"}`}>
              <Icon name={m.icon} className={`w-4 h-4 ${on ? "text-brand" : ""}`} /> {m.tabLabel}
              {tabCount[m.key] > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-surface2 text-dim">{tabCount[m.key]}</span>}
            </button>
          );
        })}
      </div>

      {/* Active monitor's flags */}
      <Card className="mb-6" pad={false}>
        {!settings ? (
          <div className="px-4 py-6 text-sm text-muted">Select a specific organization from the filter below to view and edit this monitor.</div>
        ) : (
          <div className="flex items-center gap-3 px-4 py-4 flex-wrap">
            <span className={`w-9 h-9 rounded-lg grid place-items-center ${am.iconCls} shrink-0`}>
              <Icon name={am.icon} className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-[180px]">
              <div className="flex items-center gap-2"><p className="text-sm font-medium text-ink">{am.label}</p><Badge tone={am.tone}>{am.severity}</Badge></div>
              <p className="text-xs text-muted mt-0.5">{am.desc}</p>
            </div>
            <div className="flex items-center gap-6">
              {["enabled", "email", "audit"].map((flag) => (
                <div key={flag} className="flex flex-col items-center gap-1.5">
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-muted">{flag}</span>
                  <Toggle on={!!settings[am.key][flag]} disabled={!canEdit} onClick={() => toggleFlag(am.key, flag)} />
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <DataTable key={activeMonitor} columns={columns} fetcher={fetcher} filterDeps={[activeMonitor, filters, orgParam, reloadKey]}
        exportName={`security-events-${activeMonitor}`} searchPlaceholder="Search repository, package, CVE…" toolbar={toolbar}
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25} onRowClick={(e) => setDetail(e)}
        rowActions={(e) => (
          <button onClick={() => setDetail(e)} className="text-muted hover:text-ink" title="View details"><Icon name="eye" className="w-4 h-4" /></button>
        )}
        emptyIcon="🛡️" emptyTitle={`No ${am.tabLabel.toLowerCase()}`} emptyHint="Events for this monitor will appear here as they're detected." />

      {/* Event detail */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title="Security event"
        footer={detail && (
          <>
            {canManage && (
              detail.resolved
                ? <button className="btn-ghost" onClick={() => resolveEvent(detail, false)}>Reopen</button>
                : <button className="btn-ghost" onClick={() => resolveEvent(detail, true)}><Icon name="check" className="w-4 h-4" /> Mark resolved</button>
            )}
            {detail.type === "dependencies" && detail.advisoryUrl
              ? <button className="btn-primary" onClick={() => window.open(detail.advisoryUrl, "_blank", "noopener")}><Icon name="link" className="w-4 h-4" /> View advisory</button>
              : detail.repositoryUrl
                ? <button className="btn-primary" onClick={() => window.open(detail.repositoryUrl, "_blank", "noopener")}><Icon name="link" className="w-4 h-4" /> Open repository</button>
                : null}
          </>
        )}>
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {detail.type === "dependencies"
                ? <h3 className="text-base font-semibold text-ink font-mono">{detail.packageName || "dependency"}</h3>
                : <h3 className="text-base font-semibold text-ink font-mono">{detail.repositoryName}</h3>}
              <Badge tone={TYPE_TONE[detail.type]}>{TYPE_LABEL[detail.type]}</Badge>
              {detail.ecosystem && <Badge tone="slate">{detail.ecosystem}</Badge>}
              <Badge tone={SEV_TONE[detail.severity] || "slate"}>{capitalize(detail.severity)}</Badge>
              {detail.resolved && <Badge tone="green">Resolved</Badge>}
            </div>

            {detail.detail && (
              <div className="rounded-lg border border-danger/25 bg-danger/8 p-3 text-sm text-dim">{detail.detail}</div>
            )}

            <div className="rounded-lg border border-line bg-bg divide-y divide-line">
              {(detail.type === "dependencies"
                ? [
                    ["Repository", detail.repositoryName],
                    ["Manifest", detail.manifest || "—"],
                    ["Installed version", detail.installedVersion || "—"],
                    ["Vulnerable range", detail.vulnerableRange || "—"],
                    ["Patched version", detail.patchedVersion || "—"],
                    ["Identifiers", [detail.cve, detail.ghsaId].filter(Boolean).join(" · ") || "—"],
                    ["Weakness", detail.cwe || "—"],
                    ["Detected", new Date(detail.createdAt).toLocaleString()],
                  ]
                : detail.type === "default_branch"
                ? [
                    ["Repository", detail.repositoryName],
                    ["Organization", detail.organization?.name || "—"],
                    ["Current branch", detail.currentBranch || "—"],
                    ["Expected branch", detail.expectedBranch || "main"],
                    ["Detected", new Date(detail.createdAt).toLocaleString()],
                    ["URL", detail.repositoryUrl || "—"],
                  ]
                : [
                    ["Repository", detail.repositoryName],
                    ["Organization", detail.organization?.name || "—"],
                    ["Change", "Private → Public"],
                    ["Changed by", detail.actor || "Unknown"],
                    ["Detected", new Date(detail.createdAt).toLocaleString()],
                    ["URL", detail.repositoryUrl || "—"],
                  ]
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 px-3 py-2 text-sm">
                  <span className="text-dim">{k}</span>
                  <span className="text-ink text-right break-all font-mono text-xs">{v}</span>
                </div>
              ))}
            </div>

            {detail.type === "dependencies" && detail.patchedVersion && (
              <div className="rounded-lg border border-ok/25 bg-ok/10 p-3 text-sm text-ok">
                <b>Recommended fix:</b> update <span className="font-mono">{detail.packageName}</span> to <span className="font-mono">≥ {detail.patchedVersion}</span>.
              </div>
            )}
            {detail.type === "visibility" && (
              <div className="rounded-lg border border-warn/25 bg-warn/10 p-3 text-sm text-warn">
                If this change was not intentional, set the repository back to Private immediately.
              </div>
            )}
            {detail.type === "default_branch" && (
              <div className="rounded-lg border border-brand/25 bg-brand/10 p-3 text-sm text-brand">
                Consider renaming the default branch to <span className="font-mono">main</span> for consistency with your organization's standards.
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
