import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { PageHeader, Badge } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import OverviewTab from "./pagePerformance/OverviewTab.jsx";
import OrganisationsTab from "./pagePerformance/OrganisationsTab.jsx";
import PagesTab from "./pagePerformance/PagesTab.jsx";
import PageDetailTab from "./pagePerformance/PageDetailTab.jsx";
import IncidentsTab from "./pagePerformance/IncidentsTab.jsx";
import AlertsTab from "./pagePerformance/AlertsTab.jsx";
import ThresholdsTab from "./pagePerformance/ThresholdsTab.jsx";
import SettingsTab from "./pagePerformance/SettingsTab.jsx";
import MeasuresGuide from "./pagePerformance/MeasuresGuide.jsx";

// Live: every tab refetches quietly (rows stay on screen) every LIVE_MS while
// the browser tab is visible, and at once when it becomes visible again — a
// page a user opens shows up here within about half a minute (its report
// arrives ~3 s after the open; the monitor's own check runs every minute).
const LIVE_MS = 30000;

// Page Performance — how fast RepoGuard's own pages load, per organization.
// Super admin only (the API is gated, like Visitor Logs). Every figure comes
// from the loads the frontend reports (utils/pagePerfTracker.js), stored under
// the organization the user was working in; the Organization filter scopes
// every tab, "All organizations" spans them.
const PERIODS = [
  { value: "today", label: "Today" }, { value: "24h", label: "Last 24 hours" }, { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" }, { value: "90d", label: "Last 90 days" },
];
const COMPARES = [
  { value: "previous", label: "Compare with previous period" }, { value: "yesterday", label: "Compare with yesterday" },
  { value: "week", label: "Compare with previous week" }, { value: "month", label: "Compare with previous month" },
];
const TABS = [
  ["overview", "Overview"], ["organizations", "Organizations"], ["pages", "Pages"], ["detail", "Page Detail"],
  ["incidents", "Incidents"], ["alerts", "Alerts"], ["thresholds", "Thresholds & Rules"], ["settings", "Settings & Recipients"],
];

/** "● Live · updated 12 s ago" with a refresh button — every tab refetches on its own while the page is open. */
function LiveBadge({ updatedAt, onRefresh }) {
  const [, force] = useState(0);
  useEffect(() => { const id = setInterval(() => force((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  const s = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
  const ago = s < 5 ? "just now" : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
  return (
    <span className="ml-auto inline-flex items-center gap-2 text-[11.5px] text-muted" title={`Refreshes every ${LIVE_MS / 1000} s while this tab is open — a page someone opens appears within about half a minute.`}>
      <span className="inline-flex items-center gap-1.5 text-ok font-semibold"><span className="w-1.5 h-1.5 rounded-full bg-ok animate-pulse" />Live</span>
      <span className="tabular-nums">updated {ago}</span>
      <button type="button" onClick={onRefresh} className="w-6 h-6 grid place-items-center rounded-md text-muted hover:text-ink hover:bg-surface2" title="Refresh now"><Icon name="refresh" className="w-3.5 h-3.5" /></button>
    </span>
  );
}

export default function PagePerformance() {
  const { user } = useAuth();
  const isSuper = !!user?.isSuperAdmin;
  const [params, setParams] = useSearchParams();
  const orgFilter = useOrgFilter();
  const { organizations, org, setOrg, orgParam } = orgFilter;
  const [period, setPeriod] = useState("today");
  const [compare, setCompare] = useState("previous");
  const [tab, setTab] = useState(params.get("page") ? "detail" : params.get("tab") || "overview");
  const [route, setRoute] = useState(params.get("page") || "");
  const [incidentId, setIncidentId] = useState(params.get("incident") || "");
  const [counts, setCounts] = useState({ openIncidents: null });
  const [pagesStatus, setPagesStatus] = useState(""); // the Pages tab's status filter when opened from the Overview
  const [guide, setGuide] = useState(null); // "How Page Performance measures things": the section to open at, or null
  const [live, setLive] = useState(0); // bumped every LIVE_MS while visible → the tabs refetch
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const refresh = useCallback(() => { setLive((n) => n + 1); setUpdatedAt(Date.now()); }, []);
  useEffect(() => {
    const onTick = () => { if (document.visibilityState === "visible") refresh(); };
    const id = setInterval(onTick, LIVE_MS);
    document.addEventListener("visibilitychange", onTick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onTick); };
  }, [refresh]);

  // The Organization filter lives in the URL (?organization=<id|all>) so a
  // refresh keeps it; links from the alert email carry it too, with
  // &page=/route&incident=<id>. Restored once the organizations are known,
  // and written back whenever the filter changes.
  const restored = useRef(false);
  useEffect(() => {
    if (!organizations.length) return;
    const o = params.get("organization");
    if (o && (o === "all" || organizations.some((x) => String(x._id) === o))) { setOrg(o); if (o !== "all" && tab === "organizations") setTab("overview"); }
    restored.current = true;
  }, [organizations]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!restored.current) return;
    const p = new URLSearchParams(params);
    if (org === "all") p.delete("organization"); else p.set("organization", org);
    if (p.toString() !== params.toString()) setParams(p, { replace: true });
  }, [org]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTab = useCallback((t) => { setTab(t); const p = new URLSearchParams(params); p.set("tab", t); if (t !== "detail") p.delete("page"); if (t !== "incidents") p.delete("incident"); setParams(p, { replace: true }); }, [params, setParams]);
  const openPage = useCallback((r) => { setRoute(r); setTab("detail"); const p = new URLSearchParams(params); p.set("tab", "detail"); p.set("page", r); setParams(p, { replace: true }); }, [params, setParams]);
  const openIncident = useCallback((id) => { setIncidentId(id); setTab("incidents"); const p = new URLSearchParams(params); p.set("tab", "incidents"); p.set("incident", id); setParams(p, { replace: true }); }, [params, setParams]);

  // Narrow the whole module to one organization (the Organizations tab's rows).
  const selectOrg = useCallback((id) => { setOrg(id || "all"); goTab("overview"); }, [setOrg, goTab]);
  // The Pages tab, filtered to one status (the Overview's health strip).
  const openPages = useCallback((status = "") => { setPagesStatus(status); goTab("pages"); }, [goTab]);
  const openGuide = useCallback((section = "how") => setGuide(section), []);
  const ctx = useMemo(() => ({ orgParam, org, period, compare, openPage, openIncident, goTab, setCounts, selectOrg, openPages, pagesStatus, openGuide, live, refresh, isAll: org === "all" }), [orgParam, org, period, compare, openPage, openIncident, goTab, selectOrg, openPages, pagesStatus, openGuide, live, refresh]);

  if (!isSuper) return <Navigate to="/" replace />;

  const tabs = TABS.filter(([k]) => (k === "organizations" ? org === "all" : k === "detail" ? !!route : true));

  return (
    <div>
      <PageHeader title="Page Performance"
        subtitle="How fast every RepoGuard page loads for each organization — measured on every page open, with thresholds, incidents and email alerts to the alert recipients. Nothing to install: the application reports itself."
        guideAction={{ label: "How Page Performance measures things", icon: "info", onClick: () => openGuide("how") }} />
      <MeasuresGuide open={!!guide} initial={guide || "how"} onClose={() => setGuide(null)} />

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <Badge tone="purple"><span className="inline-flex items-center gap-1"><Icon name="lock" className="w-3 h-3" /> Super Admin only</span></Badge>
        <span className="text-xs text-muted">Every load is stored with its organization; an organization's figures never include another's. Raw loads are kept 30 days, daily history 13 months.</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <FilterSelect icon="globe" value={org} onChange={(v) => { setOrg(v); if (v !== "all" && tab === "organizations") goTab("overview"); }} options={orgFilterOptions(organizations)} />
        <FilterSelect icon="schedule" value={period} onChange={setPeriod} options={PERIODS} />
        <FilterSelect value={compare} onChange={setCompare} options={COMPARES} width="w-64" />
        <LiveBadge updatedAt={updatedAt} onRefresh={refresh} />
      </div>

      <div className="flex gap-1 border-b border-line mb-5 overflow-x-auto">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" onClick={() => goTab(k)}
            className={`px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition ${tab === k ? "border-brand text-brand" : "border-transparent text-dim hover:text-ink"}`}>
            {label}
            {k === "incidents" && counts.openIncidents > 0 && <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-danger/15 text-danger">{counts.openIncidents} open</span>}
            {k === "detail" && route && <span className="ml-1.5 text-[10px] font-mono text-muted">{route}</span>}
          </button>
        ))}
      </div>

      {tab === "overview" && <OverviewTab ctx={ctx} />}
      {tab === "organizations" && org === "all" && <OrganisationsTab ctx={ctx} />}
      {tab === "pages" && <PagesTab ctx={ctx} />}
      {tab === "detail" && route && <PageDetailTab ctx={ctx} route={route} />}
      {tab === "incidents" && <IncidentsTab ctx={ctx} incidentId={incidentId} onOpened={() => setIncidentId("")} />}
      {tab === "alerts" && <AlertsTab ctx={ctx} />}
      {tab === "thresholds" && <ThresholdsTab ctx={ctx} />}
      {tab === "settings" && <SettingsTab ctx={ctx} />}
    </div>
  );
}
