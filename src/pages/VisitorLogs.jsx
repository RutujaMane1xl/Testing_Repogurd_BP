import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Stat, Modal, Spinner, Segmented } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const RANGES = [{ value: "24h", label: "24h" }, { value: "7d", label: "7d" }, { value: "30d", label: "30d" }];
const ROLES = ["Super Admin", "Company Admin", "Manager", "Staff", "Member"];
const DEVICES = ["desktop", "mobile", "tablet", "bot"];

const ROLE_TONE = { "Super Admin": "purple", "Company Admin": "blue", Manager: "yellow", Staff: "slate", Member: "slate" };
const initials = (name, email) => ((name || email || "?").trim()[0] || "?").toUpperCase();
const orgName = (l) => l.organization?.name || "— Platform";
// IP is shown masked in the UI (full value is stored server-side, super-admin only).
const maskIp = (ip) => {
  if (!ip) return "—";
  const p = String(ip).split(".");
  if (p.length === 4) return `${p[0]}.${p[1]}.x.x`;
  return String(ip).slice(0, 8) + "…"; // IPv6 / other → truncate
};
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");

export default function VisitorLogs() {
  const { user } = useAuth();
  const { organizations, org, setOrg, orgParam } = useOrgFilter();
  const [range, setRange] = useState("7d");
  const [filters, setFilters] = useState({ role: "", device: "" });
  const [stats, setStats] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [journey, setJourney] = useState(null);   // { events, loading }
  const isSuper = !!user?.isSuperAdmin;

  const loadStats = useCallback(() => {
    api.get("/visitor-logs/stats" + qs({ range, organization: orgParam }))
      .then(setStats).catch(() => setStats(null));
  }, [range, orgParam]);
  useEffect(() => { if (isSuper) loadStats(); }, [isSuper, loadStats, reloadKey]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/visitor-logs" + qs({
        page, pageSize, sort, dir, q, range,
        role: filters.role, device: filters.device, organization: orgParam,
      })),
    [filters, range, orgParam]
  );

  // Open a session's journey, scoped to the row's own org (or all-orgs view).
  const openJourney = async (row) => {
    setJourney({ events: null, subject: row.userName || row.userEmail, loading: true });
    try {
      const events = await api.get(`/visitor-logs/session/${encodeURIComponent(row.sessionId)}`
        + qs({ organization: isSuper ? (row.organization?._id || "all") : undefined }));
      setJourney({ events, subject: row.userName || row.userEmail, loading: false });
    } catch (e) {
      setJourney({ events: [], subject: row.userName || row.userEmail, loading: false, error: e.message });
    }
  };

  const columns = [
    { key: "user", header: "Visitor", sortable: true, sortValue: (l) => l.userName || l.userEmail,
      exportValue: (l) => `${l.userName || ""} <${l.userEmail || ""}>`,
      render: (l) => (
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-semibold bg-brand/15 text-brand shrink-0">{initials(l.userName, l.userEmail)}</span>
          <div className="min-w-0">
            <p className="text-ink font-medium line-clamp-1">{l.userName || "—"}</p>
            <p className="text-xs text-muted line-clamp-1">{l.userEmail}</p>
          </div>
        </div>
      ) },
    { key: "organization", header: "Organization", sortable: false,
      exportValue: orgName, render: (l) => <span className="text-dim">{orgName(l)}</span> },
    { key: "roleLabel", header: "Role", sortable: true,
      render: (l) => <Badge tone={ROLE_TONE[l.roleLabel] || "slate"}>{l.roleLabel}</Badge> },
    { key: "path", header: "Page", sortable: true, className: "font-mono text-xs text-dim max-w-xs",
      render: (l) => <span className="line-clamp-1">{l.path}</span> },
    { key: "ip", header: "IP / Location", sortable: false, hideable: true,
      exportValue: (l) => maskIp(l.ip), render: (l) => <span className="font-mono text-xs text-muted">{maskIp(l.ip)}</span> },
    { key: "device", header: "Device · Browser", sortable: true, hideable: true,
      exportValue: (l) => `${capitalize(l.device)} · ${l.browser || "—"}`,
      render: (l) => <span className="text-dim">{capitalize(l.device)} · <span className="text-muted">{l.browser || "—"}</span></span> },
    { key: "createdAt", header: "When", sortable: true,
      exportValue: (l) => new Date(l.createdAt).toLocaleString(),
      render: (l) => <span className="text-muted" title={new Date(l.createdAt).toLocaleString()}>{relativeTime(l.createdAt)}</span> },
  ];

  const toolbar = (
    <>
      <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
      <FilterSelect icon="shield" value={filters.role} onChange={(v) => setFilters({ ...filters, role: v })}
        options={[{ value: "", label: "All roles" }, ...ROLES.map((r) => ({ value: r, label: r }))]} />
      <FilterSelect value={filters.device} onChange={(v) => setFilters({ ...filters, device: v })}
        options={[{ value: "", label: "All devices" }, ...DEVICES.map((d) => ({ value: d, label: capitalize(d) }))]} />
    </>
  );

  // Render guard: even though the route/nav are super-admin only and the API is
  // gated, redirect non-super-admins who reach the URL directly.
  if (!isSuper) return <Navigate to="/" replace />;

  return (
    <div>
      <PageHeader title="Visitor Logs"
        subtitle="Platform-wide navigation, sessions and user journeys across every organization and member."
        actions={<Segmented value={range} onChange={setRange} options={RANGES} />} />

      <div className="flex items-center gap-2 mb-5">
        <Badge tone="purple"><span className="inline-flex items-center gap-1"><Icon name="lock" className="w-3 h-3" /> Super Admin only</span></Badge>
        <span className="text-xs text-muted">Logs auto-expire after 90 days. IP addresses are masked.</span>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Stat icon={<Icon name="route" className="w-5 h-5" />} tone="blue" label="Page visits" value={stats ? stats.visits.toLocaleString() : "—"} />
        <Stat icon={<Icon name="users" className="w-5 h-5" />} tone="green" label="Unique visitors" value={stats ? stats.uniqueVisitors.toLocaleString() : "—"} />
        <Stat icon={<Icon name="activity" className="w-5 h-5" />} tone="yellow" label="Active sessions" value={stats ? stats.activeSessions.toLocaleString() : "—"} />
        <Stat icon={<Icon name="schedule" className="w-5 h-5" />} tone="purple" label="Avg pages / session" value={stats ? stats.avgPagesPerSession : "—"} />
      </div>

      {/* Analytics */}
      <div className="grid lg:grid-cols-3 gap-3 sm:gap-4 mb-6">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-ink text-sm">Top pages</h3>
            <span className="text-[11px] text-muted">{range}</span>
          </div>
          <div className="space-y-2.5">
            {(stats?.topPages || []).map((p) => {
              const max = stats.topPages[0]?.count || 1;
              return (
                <div key={p.path}>
                  <div className="flex justify-between text-sm"><span className="font-mono text-dim truncate">{p.path}</span><span className="text-ink">{p.count.toLocaleString()}</span></div>
                  <div className="h-1.5 rounded-full bg-surface2 mt-1 overflow-hidden"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.round((p.count / max) * 100)}%` }} /></div>
                </div>
              );
            })}
            {stats && !stats.topPages.length && <p className="text-sm text-muted">No page views in this range yet.</p>}
            {!stats && <Spinner />}
          </div>
        </Card>

        <Card>
          <h3 className="font-semibold text-ink text-sm mb-3">Devices &amp; browsers</h3>
          <div className="space-y-2 text-sm">
            {(stats?.devices || []).map((d) => {
              const total = stats.devices.reduce((a, b) => a + b.count, 0) || 1;
              return (
                <div key={d.device} className="flex items-center gap-2">
                  <span className="flex-1 text-dim">{capitalize(d.device)}</span>
                  <span className="text-ink">{Math.round((d.count / total) * 100)}%</span>
                </div>
              );
            })}
            {stats && !stats.devices.length && <p className="text-muted">No data yet.</p>}
          </div>
          {!!stats?.browsers?.length && (
            <>
              <div className="h-px bg-line my-3" />
              <div className="flex flex-wrap gap-1.5">
                {stats.browsers.map((b) => <Badge key={b.browser} tone="slate">{b.browser} {b.count.toLocaleString()}</Badge>)}
              </div>
            </>
          )}
        </Card>
      </div>

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, range, orgParam, reloadKey]}
        exportName="visitor-logs" searchPlaceholder="Search email, IP, page…" toolbar={toolbar}
        initialSort={{ key: "createdAt", dir: "desc" }} pageSize={25}
        rowActions={(l) => (
          <button onClick={() => openJourney(l)} className="text-muted hover:text-ink" title="View session journey" disabled={!l.sessionId}>
            <Icon name="route" className="w-4 h-4" />
          </button>
        )}
        emptyIcon="👣" emptyTitle="No visitor activity" emptyHint="Page views appear here as users navigate the app." />

      {/* Session journey */}
      <Modal open={!!journey} onClose={() => setJourney(null)} wide title="Session journey">
        {journey && (
          journey.loading ? <div className="py-10 grid place-items-center"><Spinner className="w-6 h-6" /></div> :
          !journey.events?.length ? <p className="text-sm text-muted py-6 text-center">{journey.error || "No events for this session."}</p> :
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-8 h-8 rounded-full grid place-items-center text-[11px] font-semibold bg-brand/15 text-brand">{initials(journey.events[0].userName, journey.events[0].userEmail)}</span>
              <div>
                <p className="text-ink font-semibold leading-tight">{journey.events[0].userName || journey.events[0].userEmail}</p>
                <p className="text-xs text-muted">{journey.events[0].userEmail}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 sm:ml-auto">
                <Badge tone={ROLE_TONE[journey.events[0].roleLabel] || "slate"}>{journey.events[0].roleLabel}</Badge>
                <Badge tone="blue">{orgName(journey.events[0])}</Badge>
                <Badge tone="slate">{capitalize(journey.events[0].device)} · {journey.events[0].browser || "—"} · {journey.events[0].os || "—"}</Badge>
                <Badge tone="slate">{maskIp(journey.events[0].ip)}</Badge>
              </div>
            </div>

            <div className="text-xs text-muted">
              {journey.events.length} page{journey.events.length > 1 ? "s" : ""} ·
              session <span className="font-mono">{String(journey.events[0].sessionId).slice(0, 10) || "—"}…</span>
            </div>

            <div className="relative pl-6">
              <div className="absolute left-[7px] top-1 bottom-1 w-px bg-line" />
              {journey.events.map((e, i) => {
                const next = journey.events[i + 1];
                const dwellMs = next ? new Date(next.createdAt) - new Date(e.createdAt) : 0;
                const dwell = !next ? "current" : dwellMs < 60000 ? `${Math.max(1, Math.round(dwellMs / 1000))}s` : `${Math.round(dwellMs / 60000)}m`;
                return (
                  <div key={e._id} className="relative mb-4 last:mb-0">
                    <span className={`absolute -left-[22px] top-1 w-3 h-3 rounded-full border-2 border-surface ${next ? "bg-brand" : "bg-ok"}`} />
                    <div className="flex justify-between gap-3">
                      <span className="font-mono text-sm text-ink break-all">{e.path}</span>
                      <span className="text-[11px] text-muted shrink-0" title={new Date(e.createdAt).toLocaleString()}>{new Date(e.createdAt).toLocaleTimeString()} · {dwell}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
