import { useCallback, useEffect, useMemo, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Menu, Modal, Field, Spinner, Skeleton, useToast, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// One column per access level. `c` = accent colour, `soft` = tinted background.
const LEVELS = [
  { key: "admin", label: "Admin", c: "rgb(240 106 106)", soft: "rgb(240 106 106 / 0.16)", glow: "rgb(240 106 106 / 0.55)" },
  { key: "maintain", label: "Maintain", c: "rgb(139 142 245)", soft: "rgb(139 142 245 / 0.16)", glow: "rgb(139 142 245 / 0.45)" },
  { key: "write", label: "Write", c: "rgb(245 176 66)", soft: "rgb(245 176 66 / 0.16)", glow: "rgb(245 176 66 / 0.5)" },
  { key: "triage", label: "Triage", c: "rgb(120 175 235)", soft: "rgb(120 175 235 / 0.16)", glow: "rgb(120 175 235 / 0.45)" },
  { key: "read", label: "Read", c: "rgb(154 156 165)", soft: "rgb(154 156 165 / 0.16)", glow: "rgb(154 156 165 / 0.35)" },
];

// KPI strip config.
const KPIS = [
  { key: "totalCollaborators", label: "Collaborators", icon: "users", color: "text-brand" },
  { key: "adminUsers", label: "Admin users", icon: "shield", color: "text-danger" },
  { key: "pendingInvitations", label: "Pending", icon: "mail", color: "text-brand" },
  { key: "flaggedRepos", label: "Flagged repos", icon: "alert", color: "text-danger", danger: true },
];
const initials = (name, username) => ((name || username || "?").trim()[0] || "?").toUpperCase();

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const levelMeta = (k) => LEVELS.find((l) => l.key === k);

const CHANGE_UI = {
  added: { icon: "plus", cls: "bg-ok/15 text-ok" },
  removed: { icon: "trash", cls: "bg-surface2 text-dim" },
  permission_changed: { icon: "chevronUp", cls: "bg-danger/15 text-danger" },
  invitation_accepted: { icon: "mail", cls: "bg-ok/15 text-ok" },
  invitation_revoked: { icon: "x", cls: "bg-warn/15 text-warn" },
};

// An access-level pill tinted in that level's colour.
function AccessPill({ level }) {
  const L = levelMeta(level);
  if (!L) return null;
  return <span className="inline-flex mx-0.5 text-[10.5px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: L.soft, color: L.c }}>{capitalize(level)}</span>;
}

// Structured description of an access change (with access pills).
function ChangeText({ ch }) {
  const u = <b className="font-mono text-ink">@{ch.username}</b>;
  switch (ch.changeType) {
    case "added": return <>{u} added as <AccessPill level={ch.toAccess} /></>;
    case "removed": return <>{u} removed <span className="text-muted text-[11.5px]">(was <AccessPill level={ch.fromAccess} />)</span></>;
    case "permission_changed": return <>{u} <span className="text-dim">permission changed</span> <AccessPill level={ch.fromAccess} /> <span className="text-muted">→</span> <AccessPill level={ch.toAccess} /></>;
    case "invitation_accepted": return <>{u} accepted their invitation</>;
    case "invitation_revoked": return <>{u} invitation revoked</>;
    default: return <>{ch.detail || ch.changeType}</>;
  }
}

// One access-level column of collaborator cards (shared by the board + org sections).
function AccessColumn({ lvl, cards, total, loading }) {
  return (
    <div className="flex-1 min-w-[176px] rounded-2xl border border-line bg-panel/50 flex flex-col overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 pt-3 pb-2.5">
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: lvl.c, boxShadow: `0 0 8px ${lvl.glow}` }} />
        <span className="text-[13px] font-medium text-ink">{lvl.label}</span>
        <span className="ml-auto text-[11px] font-semibold px-2.5 py-0.5 rounded-full" style={{ background: lvl.soft, color: lvl.c }}>{total}</span>
      </div>
      <div className="h-0.5 mx-3.5 rounded-full" style={{ backgroundImage: `linear-gradient(90deg, ${lvl.c}, transparent)` }} />
      <div className="p-2.5 flex flex-col gap-2.5 min-h-[64px]">
        {loading && cards.length === 0 && <Skeleton className="h-14 w-full rounded-xl" />}
        {!loading && cards.length === 0 && (
          <div className="text-center py-4 text-muted"><Icon name="user" className="w-[18px] h-[18px] mx-auto opacity-40" /><p className="text-[11px] mt-1.5">{total > 0 ? "On another page" : "No one"}</p></div>
        )}
        {cards.map((c) => (
          <div key={`${c.repositoryName}:${c.username}`} className="bg-surface2 border border-line rounded-xl p-2.5 transition hover:-translate-y-0.5 hover:border-line2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-semibold shrink-0" style={{ background: lvl.soft, color: lvl.c, boxShadow: `0 0 0 2px ${lvl.soft}` }}>{initials(c.name, c.username)}</span>
                <div className="min-w-0"><p className="text-[13px] font-medium text-ink leading-tight line-clamp-1">{c.name || c.username}</p><p className="text-[10.5px] text-muted font-mono line-clamp-1">@{c.username}</p></div>
              </div>
              {c.invitationStatus === "pending" && <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full bg-warn/16 text-warn shrink-0">Pending</span>}
            </div>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-dim bg-bg border border-line rounded-full px-2 py-0.5 mt-2 font-mono max-w-full"><Icon name="repo" className="w-3 h-3 shrink-0" /><span className="truncate">{c.repositoryName || "—"}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TeamAccess() {
  const { can } = useAuth();
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, orgParam } = useOrgFilter();
  const canManage = can("manage:security");

  const [stats, setStats] = useState(null);
  const [changes, setChanges] = useState([]);
  const [settings, setSettings] = useState(null);
  const [cfg, setCfg] = useState({ collaboratorThreshold: 8, inactivityDays: 90, enabled: true, email: true, audit: true });
  const [cfgOpen, setCfgOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [board, setBoard] = useState({ rows: [], counts: {}, filtered: 0, repositories: [] });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [repoFilter, setRepoFilter] = useState("");

  // Super-admin all-organizations roll-up.
  const allOrgs = isSuper && org === "all";
  const [orgs, setOrgs] = useState({ rows: [], filtered: 0 });
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [orgPage, setOrgPage] = useState(1);
  const [expandedOrg, setExpandedOrg] = useState(null);
  const [orgBoard, setOrgBoard] = useState({}); // { [orgId]: { rows, counts } }
  const orgPageSize = 10;

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);
  useEffect(() => { setPage(1); }, [debouncedQ, repoFilter, orgParam, pageSize]);
  useEffect(() => { setOrgPage(1); }, [debouncedQ, orgParam]);

  const loadStats = useCallback(() => { api.get("/team-access/stats" + qs({ organization: orgParam })).then(setStats).catch(() => setStats(null)); }, [orgParam]);
  const loadChanges = useCallback(() => { api.get("/team-access/changes" + qs({ pageSize: 8, repository: repoFilter, q: debouncedQ, organization: orgParam })).then((d) => setChanges(d.rows || [])).catch(() => setChanges([])); }, [orgParam, repoFilter, debouncedQ]);
  const loadSettings = useCallback(() => { api.get("/team-access/settings" + qs({ organization: orgParam })).then((d) => { setSettings(d.settings); if (d.settings) setCfg(d.settings); }).catch(() => setSettings(null)); }, [orgParam]);
  useEffect(() => { loadStats(); loadChanges(); loadSettings(); }, [loadStats, loadChanges, loadSettings, reloadKey]);

  const loadBoard = useCallback(() => {
    if (allOrgs) return; // all-orgs shows the per-organization roll-up instead
    setLoading(true);
    api.get("/team-access/board" + qs({ page, pageSize, q: debouncedQ, repository: repoFilter, organization: orgParam }))
      .then((d) => setBoard({ rows: d.rows || [], counts: d.counts || {}, filtered: d.filtered || 0, repositories: d.repositories || [] }))
      .catch(() => setBoard({ rows: [], counts: {}, filtered: 0, repositories: [] }))
      .finally(() => setLoading(false));
  }, [allOrgs, page, pageSize, debouncedQ, repoFilter, orgParam]);
  useEffect(() => { loadBoard(); }, [loadBoard, reloadKey]);

  const loadOrgs = useCallback(() => {
    if (!allOrgs) return;
    setOrgsLoading(true);
    api.get("/team-access/organizations" + qs({ page: orgPage, pageSize: orgPageSize, q: debouncedQ }))
      .then((d) => setOrgs({ rows: d.rows || [], filtered: d.filtered || 0 }))
      .catch(() => setOrgs({ rows: [], filtered: 0 }))
      .finally(() => setOrgsLoading(false));
  }, [allOrgs, orgPage, debouncedQ]);
  useEffect(() => { loadOrgs(); }, [loadOrgs, reloadKey]);

  const toggleOrg = async (o) => {
    if (expandedOrg === o._id) { setExpandedOrg(null); return; }
    setExpandedOrg(o._id);
    if (!orgBoard[o._id]) {
      try { const d = await api.get("/team-access/board" + qs({ pageSize: 50, organization: o._id })); setOrgBoard((m) => ({ ...m, [o._id]: { rows: d.rows || [], counts: d.counts || {} } })); }
      catch { setOrgBoard((m) => ({ ...m, [o._id]: { rows: [], counts: {} } })); }
    }
  };

  const reload = () => setReloadKey((k) => k + 1);
  const sync = async () => {
    setSyncing(true);
    try { const r = await api.post("/team-access/sync" + qs({ organization: orgParam })); toast.success("Sync complete", `${r.checked} repos · ${r.changed} change(s).`); reload(); }
    catch (e) { toast.error("Sync failed", e.message); } finally { setSyncing(false); }
  };
  const saveCfg = async () => {
    try { const r = await api.put("/team-access/settings" + qs({ organization: orgParam }), cfg); setSettings(r.settings); setCfgOpen(false); toast.success("Settings saved"); reload(); }
    catch (e) { toast.error("Save failed", e.message); }
  };
  // --- Exports (CSV / Excel / PDF / Print) — pull the full filtered set ---
  const EXPORT_HEADERS = ["Repository", "Collaborator", "Username", "Access", "Status", "Email"];
  const getExportRows = async () => {
    try {
      const d = await api.get("/team-access/board" + qs({ page: 1, pageSize: Math.min(Math.max(board.filtered, 1), 10000), q: debouncedQ, repository: repoFilter, organization: orgParam }));
      return d.rows || board.rows;
    } catch { return board.rows; }
  };
  const toMatrix = (rows) => rows.map((c) => [c.repositoryName || "", c.name || "", c.username || "", c.accessLevel || "", c.invitationStatus || "", c.email || ""]);
  const download = (name, type, content) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  };
  const exportCSV = async () => {
    const esc = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = [EXPORT_HEADERS, ...toMatrix(await getExportRows())].map((r) => r.map((c) => esc(String(c ?? ""))).join(",")).join("\n");
    download("collaborators.csv", "text/csv;charset=utf-8", csv);
  };
  const tableHTML = (rows) => `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:12px">
    <thead><tr>${EXPORT_HEADERS.map((h) => `<th style="background:#eee;text-align:left">${h}</th>`).join("")}</tr></thead>
    <tbody>${toMatrix(rows).map((r) => `<tr>${r.map((c) => `<td>${String(c).replace(/</g, "&lt;")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const exportExcel = async () => download("collaborators.xls", "application/vnd.ms-excel", tableHTML(await getExportRows()));
  const printOrPdf = async () => {
    const rows = await getExportRows();
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<html><head><title>Collaborators</title></head><body><h3>Collaborators</h3>${tableHTML(rows)}</body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
  };

  const byLevel = useMemo(() => {
    const map = { admin: [], maintain: [], write: [], triage: [], read: [] };
    for (const c of board.rows) (map[c.accessLevel] || map.read).push(c);
    return map;
  }, [board.rows]);

  const totalPages = Math.max(1, Math.ceil(board.filtered / pageSize));
  const curPage = Math.min(page, totalPages);
  const startIdx = board.filtered === 0 ? 0 : (curPage - 1) * pageSize + 1;
  const endIdx = Math.min(curPage * pageSize, board.filtered);
  const pageWindow = useMemo(() => {
    let start = Math.max(1, curPage - 2), end = Math.min(totalPages, start + 4);
    start = Math.max(1, end - 4);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [curPage, totalPages]);

  return (
    <div>
      <PageHeader title="Team Access Audit"
        subtitle="Collaborators grouped by access level across your repositories."
        actions={<div className="flex items-center gap-2">
          {stats && <Badge tone="slate">Threshold: {stats.threshold}</Badge>}
          {canManage && settings && <button className="btn-ghost" onClick={() => { setCfg(settings); setCfgOpen(true); }}><Icon name="sliders" className="w-4 h-4" /> Settings</button>}
          {canManage && settings && <button className="btn-primary" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <><Icon name="refresh" className="w-4 h-4" /> Sync</>}</button>}
        </div>} />

      <div className="flex flex-wrap rounded-2xl border border-line bg-panel/50 overflow-hidden mb-5">
        {KPIS.map((k, i) => (
          <div key={k.key} className={`flex-1 min-w-[130px] px-4 py-3.5 ${i < KPIS.length - 1 ? "border-r border-line/70" : ""} ${k.danger ? "bg-danger/5" : ""}`}>
            <div className={`flex items-center gap-2 ${k.color}`}>
              <Icon name={k.icon} className="w-4 h-4" />
              <span className="text-[11.5px] text-dim">{k.label}</span>
            </div>
            <p className={`text-2xl font-medium mt-1.5 tracking-tight ${k.danger ? "text-danger" : "text-ink"}`}>{stats ? (stats[k.key] ?? 0).toLocaleString() : "—"}</p>
          </div>
        ))}
      </div>

      {stats && (stats.overThreshold?.length || stats.multiAdmin?.length || stats.inactiveCollaborators > 0) ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
          {stats.overThreshold?.slice(0, 1).map((r) => (
            <div key={r.repositoryName} className="rounded-xl border border-danger/30 bg-danger/8 p-3 flex gap-3 items-start">
              <Icon name="users" className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <div><p className="text-sm font-medium text-ink">Over threshold</p><p className="text-xs text-muted mt-0.5"><span className="font-mono">{r.repositoryName}</span> · {r.count} / {stats.threshold}{stats.overThreshold.length > 1 ? ` (+${stats.overThreshold.length - 1} more)` : ""}</p></div>
            </div>
          ))}
          {stats.multiAdmin?.slice(0, 1).map((r) => (
            <div key={r.repositoryName} className="rounded-xl border border-danger/30 bg-danger/8 p-3 flex gap-3 items-start">
              <Icon name="shield" className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <div><p className="text-sm font-medium text-ink">Multiple admins</p><p className="text-xs text-muted mt-0.5"><span className="font-mono">{r.repositoryName}</span> · {r.admins} admins{stats.multiAdmin.length > 1 ? ` (+${stats.multiAdmin.length - 1} more)` : ""}</p></div>
            </div>
          ))}
          {stats.inactiveCollaborators > 0 && (
            <div className="rounded-xl border border-warn/30 bg-warn/8 p-3 flex gap-3 items-start">
              <Icon name="pause" className="w-5 h-5 text-warn shrink-0 mt-0.5" />
              <div><p className="text-sm font-medium text-ink">Inactive collaborators</p><p className="text-xs text-muted mt-0.5">{stats.inactiveCollaborators} inactive &gt; {stats.inactivityDays} days</p></div>
            </div>
          )}
        </div>
      ) : null}

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[160px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, @username…"
            className="w-full bg-surface2 border border-line rounded-full pl-9 pr-4 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60" />
        </div>
        {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
        {!allOrgs && <FilterSelect icon="repo" value={repoFilter} onChange={setRepoFilter}
          options={[{ value: "", label: "All repositories" }, ...board.repositories.map((r) => ({ value: r._id, label: r.name, group: r.project?.name || "Unassigned" }))]} />}
        <Menu width="w-44" trigger={
          <button className="btn-ghost"><Icon name="download" className="w-4 h-4" /> Export</button>
        }>
          <div className="menu-item" onClick={exportCSV}><Icon name="download" className="w-4 h-4" /> Export CSV</div>
          <div className="menu-item" onClick={exportExcel}><Icon name="download" className="w-4 h-4" /> Export Excel</div>
          <div className="menu-item" onClick={printOrPdf}><Icon name="printer" className="w-4 h-4" /> Export PDF</div>
          <div className="menu-item" onClick={printOrPdf}><Icon name="printer" className="w-4 h-4" /> Print</div>
        </Menu>
      </div>

      {/* Super admin all-orgs: per-organization roll-up. Otherwise: the board. */}
      {allOrgs ? (
        <div className="flex flex-col gap-3 mb-6">
          {orgsLoading && orgs.rows.length === 0 && Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><Skeleton className="h-5 w-40 mb-2" /><Skeleton className="h-3 w-2/3" /></Card>
          ))}
          {!orgsLoading && orgs.rows.length === 0 && (
            <Card><div className="py-8 text-center text-muted text-sm">No organizations with collaborators yet.</div></Card>
          )}
          {orgs.rows.map((o) => {
            const open = expandedOrg === o._id;
            const bd = orgBoard[o._id];
            return (
              <Card key={o._id} pad={false}>
                <button onClick={() => toggleOrg(o)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-surface2/30 transition">
                  <span className="w-9 h-9 rounded-xl grid place-items-center text-[12px] font-semibold shrink-0 bg-brand/15 text-brand border border-brand/20">{(o.name || "?").slice(0, 2).toUpperCase()}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ink">{o.name}</span>
                      {o.flagged > 0 && <Badge tone="red"><span className="inline-flex items-center gap-1"><Icon name="alert" className="w-3 h-3" /> {o.flagged} flagged</span></Badge>}
                    </div>
                    <div className="flex flex-wrap gap-x-3.5 gap-y-1 mt-1.5 text-[11.5px] text-dim">
                      <span className="inline-flex items-center gap-1.5"><Icon name="users" className="w-3.5 h-3.5" /> {o.collaborators} collaborators</span>
                      <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-danger" /> {o.admins} Admin</span>
                      <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-warn" /> {o.write} Write</span>
                      <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-muted" /> {o.read} Read</span>
                      <span className="inline-flex items-center gap-1.5"><Icon name="repo" className="w-3.5 h-3.5" /> {o.repos} repos</span>
                    </div>
                  </div>
                  <Icon name="chevronDown" className={`w-4 h-4 text-muted transition ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                  <div className="border-t border-line">
                    {!bd ? <div className="p-6 grid place-items-center"><Spinner /></div> : (
                      <>
                        <div className="overflow-x-auto p-3">
                          <div className="flex gap-3 min-w-[760px]">
                            {LEVELS.map((lvl) => (
                              <AccessColumn key={lvl.key} lvl={lvl} cards={bd.rows.filter((c) => c.accessLevel === lvl.key)} total={bd.counts[lvl.key] || 0} loading={false} />
                            ))}
                          </div>
                        </div>
                        <div className="px-4 pb-3">
                          <button onClick={() => setOrg(o._id)} className="text-xs text-brand hover:underline">View full board for {o.name} →</button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
          {orgs.filtered > orgPageSize && (
            <div className="flex items-center justify-between text-sm px-1">
              <span className="text-muted text-xs">{orgs.filtered} organizations</span>
              <div className="flex items-center gap-1">
                <button disabled={orgPage === 1} onClick={() => setOrgPage(orgPage - 1)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">‹</button>
                <span className="text-xs text-dim px-2">{orgPage} / {Math.max(1, Math.ceil(orgs.filtered / orgPageSize))}</span>
                <button disabled={orgPage >= Math.ceil(orgs.filtered / orgPageSize)} onClick={() => setOrgPage(orgPage + 1)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">›</button>
              </div>
            </div>
          )}
        </div>
      ) : (
      <Card pad={false} className="mb-6">
        <div className="overflow-x-auto p-3">
          <div className="flex gap-3 min-w-[760px]">
            {LEVELS.map((lvl) => (
              <AccessColumn key={lvl.key} lvl={lvl} cards={byLevel[lvl.key] || []} total={board.counts[lvl.key] || 0} loading={loading} />
            ))}
          </div>
        </div>

        {/* pagination — same style as the data tables */}
        {board.filtered > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 border-t border-line text-sm">
            <div className="flex items-center gap-2 text-muted">
              <span>Rows per page</span>
              <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
                {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <span className="hidden sm:inline">· Showing {startIdx.toLocaleString()}–{endIdx.toLocaleString()} of {board.filtered.toLocaleString()} filtered</span>
            </div>
            <div className="flex items-center gap-1">
              <button disabled={curPage === 1} onClick={() => setPage(1)} title="First" className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">«</button>
              <button disabled={curPage === 1} onClick={() => setPage(curPage - 1)} title="Previous" className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">‹</button>
              {pageWindow.map((n) => (
                <button key={n} onClick={() => setPage(n)} className={`min-w-8 h-8 px-2 grid place-items-center rounded-lg border text-sm ${n === curPage ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>{n}</button>
              ))}
              <button disabled={curPage === totalPages} onClick={() => setPage(curPage + 1)} title="Next" className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">›</button>
              <button disabled={curPage === totalPages} onClick={() => setPage(totalPages)} title="Last" className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">»</button>
            </div>
          </div>
        )}
      </Card>
      )}

      {/* recent changes — filtered to match the board (repository + search) */}
      <Card pad={false}>
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-line">
          <Icon name="activity" className="w-4 h-4 text-brand" />
          <span className="font-semibold text-ink text-sm">Recent access changes</span>
          {changes.length > 0 && <span className="ml-auto text-[10.5px] font-medium px-2.5 py-0.5 rounded-full bg-surface2 text-dim">last 30 days</span>}
        </div>

        {changes.length === 0 ? (
          <div className="py-9 px-5 text-center">
            <div className="mx-auto grid place-items-center rounded-2xl bg-brand/10 border border-brand/20" style={{ width: 52, height: 52 }}>
              <Icon name="activity" className="w-6 h-6 text-brand" />
            </div>
            <p className="text-sm font-medium text-ink mt-3.5">No access changes yet</p>
            <p className="text-xs text-muted mt-1 leading-relaxed">Collaborator adds, removals and permission changes will appear here after the next sync.</p>
          </div>
        ) : (
          <div className="relative">
            {changes.length > 1 && <span className="absolute left-[31px] top-7 bottom-7 w-px bg-line" aria-hidden="true" />}
            {changes.map((ch) => {
              const ui = CHANGE_UI[ch.changeType] || { icon: "activity", cls: "bg-surface2 text-dim" };
              return (
                <div key={ch._id} className="flex gap-3 px-4 py-3.5 hover:bg-surface2/40 transition">
                  <span className={`relative z-10 w-[30px] h-[30px] rounded-lg grid place-items-center shrink-0 ${ui.cls}`}><Icon name={ui.icon} className="w-4 h-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-ink leading-relaxed"><ChangeText ch={ch} /></p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-dim bg-bg border border-line rounded-full px-2 py-0.5 font-mono max-w-[65%]"><Icon name="repo" className="w-3 h-3 shrink-0" /><span className="truncate">{ch.repositoryName || "—"}</span></span>
                      <span className="text-[11px] text-muted">{relativeTime(ch.createdAt)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* settings */}
      <Modal open={cfgOpen} onClose={() => setCfgOpen(false)} title="Team access settings"
        footer={<><button className="btn-ghost" onClick={() => setCfgOpen(false)}>Cancel</button><button className="btn-primary" onClick={saveCfg}>Save</button></>}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Collaborator threshold"><input type="number" min="1" className={inputCls(false)} value={cfg.collaboratorThreshold} onChange={(e) => setCfg({ ...cfg, collaboratorThreshold: +e.target.value })} /></Field>
            <Field label="Inactivity window (days)"><input type="number" min="1" className={inputCls(false)} value={cfg.inactivityDays} onChange={(e) => setCfg({ ...cfg, inactivityDays: +e.target.value })} /></Field>
          </div>
          {[["enabled", "Monitor access changes"], ["email", "Email the owner on changes"], ["audit", "Write changes to the audit log"]].map(([k, label]) => (
            <label key={k} className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2.5">
              <span className="text-sm text-ink">{label}</span>
              <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={!!cfg[k]} onChange={(e) => setCfg({ ...cfg, [k]: e.target.checked })} />
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}
