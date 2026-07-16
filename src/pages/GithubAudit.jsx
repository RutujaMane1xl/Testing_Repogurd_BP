import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Spinner, Skeleton, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// Access-level accent colours (shared with Team Access Audit).
const LEVELS = {
  admin: { label: "Admin", c: "rgb(240 106 106)", soft: "rgb(240 106 106 / 0.16)" },
  maintain: { label: "Maintain", c: "rgb(139 142 245)", soft: "rgb(139 142 245 / 0.16)" },
  write: { label: "Write", c: "rgb(245 176 66)", soft: "rgb(245 176 66 / 0.16)" },
  triage: { label: "Triage", c: "rgb(120 175 235)", soft: "rgb(120 175 235 / 0.16)" },
  read: { label: "Read", c: "rgb(154 156 165)", soft: "rgb(154 156 165 / 0.16)" },
};
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const initials = (name, username) => ((name || username || "?").trim()[0] || "?").toUpperCase();

const KPIS = [
  { key: "repositories", label: "Repositories", icon: "repo", color: "text-brand" },
  { key: "publicRepos", label: "Public", icon: "globe", color: "text-warn", danger: true },
  { key: "privateRepos", label: "Private", icon: "lock", color: "text-ok" },
  { key: "totalCollaborators", label: "Collaborators", icon: "users", color: "text-brand" },
  { key: "adminUsers", label: "Admin users", icon: "shield", color: "text-danger" },
  { key: "pendingInvitations", label: "Pending", icon: "mail", color: "text-brand" },
];

function AccessPill({ level }) {
  const L = LEVELS[level];
  if (!L) return <span className="text-[11px] text-muted">{level}</span>;
  return <span className="inline-flex text-[10.5px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: L.soft, color: L.c }}>{L.label}</span>;
}

function VisibilityBadge({ visibility }) {
  const pub = visibility === "public";
  return (
    <span className={`inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${pub ? "bg-warn/16 text-warn" : "bg-ok/15 text-ok"}`}>
      <Icon name={pub ? "globe" : "lock"} className="w-3 h-3" /> {pub ? "Public" : "Private"}
    </span>
  );
}

function SyncDot({ status }) {
  const map = { synced: ["bg-ok", "Synced"], error: ["bg-danger", "Sync error"], never: ["bg-muted", "Never synced"] };
  const [dot, label] = map[status] || map.never;
  return <span className="inline-flex items-center gap-1.5 text-[11px] text-dim"><span className={`w-1.5 h-1.5 rounded-full ${dot}`} /> {label}</span>;
}

function Pager({ page, pageSize, filtered, onPage, onPageSize, autoHide }) {
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const cur = Math.min(page, totalPages);
  if (filtered === 0) return null;
  // Nested lists (e.g. the collaborator drill-in) hide the footer when
  // everything fits on one page, so it never lands mid-list.
  if (autoHide && totalPages <= 1) return null;
  const startIdx = (cur - 1) * pageSize + 1;
  const endIdx = Math.min(cur * pageSize, filtered);
  let start = Math.max(1, cur - 2), end = Math.min(totalPages, start + 4);
  start = Math.max(1, end - 4);
  const window = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const nav = "w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 border-t border-line text-sm">
      <div className="flex items-center gap-2 text-muted">
        <span>Rows per page</span>
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
          {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="hidden sm:inline">· Showing {startIdx.toLocaleString()}–{endIdx.toLocaleString()} of {filtered.toLocaleString()} filtered</span>
      </div>
      <div className="flex items-center gap-1">
        <button disabled={cur === 1} onClick={() => onPage(1)} title="First" className={nav}>«</button>
        <button disabled={cur === 1} onClick={() => onPage(cur - 1)} title="Previous" className={nav}>‹</button>
        {window.map((n) => (
          <button key={n} onClick={() => onPage(n)} className={`min-w-8 h-8 px-2 grid place-items-center rounded-lg border text-sm ${n === cur ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>{n}</button>
        ))}
        <button disabled={cur === totalPages} onClick={() => onPage(cur + 1)} title="Next" className={nav}>›</button>
        <button disabled={cur === totalPages} onClick={() => onPage(totalPages)} title="Last" className={nav}>»</button>
      </div>
    </div>
  );
}

// Collaborator detail table for one repository — server-side paginated on its own.
function CollaboratorPanel({ repoId, orgId }) {
  const [data, setData] = useState({ rows: [], filtered: 0, source: "stored", unavailable: false });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => { setPage(1); }, [pageSize]);
  useEffect(() => {
    setLoading(true);
    api.get(`/github-audit/repositories/${repoId}/collaborators` + qs({ page, pageSize, organization: orgId || undefined }))
      .then((d) => setData({ rows: d.rows || [], filtered: d.filtered || 0, source: d.source || "stored", unavailable: !!d.unavailable }))
      .catch(() => setData({ rows: [], filtered: 0, source: "stored", unavailable: false }))
      .finally(() => setLoading(false));
  }, [repoId, orgId, page, pageSize]);

  if (loading && data.rows.length === 0) return <div className="p-5 grid place-items-center"><Spinner /></div>;
  if (data.unavailable) return <div className="py-6 text-center text-muted text-xs">Live collaborators unavailable — no access token for this account owner. Link this repository to store its collaborators.</div>;
  if (data.filtered === 0) return <div className="py-6 text-center text-muted text-xs">{data.source === "live" ? "No direct collaborators on this repository." : "No collaborators recorded for this repository yet. Run a sync to fetch them."}</div>;

  return (
    <div>
      {data.source === "live" && <div className="px-4 pt-2.5 text-[11px] text-muted inline-flex items-center gap-1.5"><Icon name="refresh" className="w-3 h-3" /> Fetched live from GitHub (not linked into RepoGuard).</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-muted border-b border-line">
              <th className="font-medium px-4 py-2">Collaborator</th>
              <th className="font-medium px-3 py-2">Email</th>
              <th className="font-medium px-3 py-2">Access</th>
              <th className="font-medium px-3 py-2">Invitation</th>
              <th className="font-medium px-3 py-2">Added</th>
              <th className="font-medium px-3 py-2">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((c) => {
              const L = LEVELS[c.accessLevel] || LEVELS.read;
              return (
                <tr key={c._id || c.username} className="border-b border-line/60 hover:bg-surface2/30">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-semibold shrink-0" style={{ background: L.soft, color: L.c }}>{initials(c.name, c.username)}</span>
                      <div className="min-w-0"><p className="text-[13px] font-medium text-ink leading-tight line-clamp-1">{c.name || c.username}</p><p className="text-[10.5px] text-muted font-mono line-clamp-1">@{c.username}</p></div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-dim text-[12px]">{c.email || "—"}</td>
                  <td className="px-3 py-2.5"><AccessPill level={c.accessLevel} /></td>
                  <td className="px-3 py-2.5">
                    {c.invitationStatus === "pending"
                      ? <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-warn/16 text-warn">Pending</span>
                      : <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-ok/15 text-ok">Accepted</span>}
                  </td>
                  <td className="px-3 py-2.5 text-muted text-[12px]">{c.addedAt ? relativeTime(c.addedAt) : "—"}</td>
                  <td className="px-3 py-2.5 text-muted text-[12px]">{c.lastActivityAt ? relativeTime(c.lastActivityAt) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} pageSize={pageSize} filtered={data.filtered} onPage={setPage} onPageSize={setPageSize} autoHide />
    </div>
  );
}

// Server-side paginated repository list for one organization scope. Each repo
// row expands to its collaborator detail. Reused for a specific org and inside
// each super-admin org section.
function RepoList({ organization, q, visibility, linked, reloadKey }) {
  const [data, setData] = useState({ rows: [], filtered: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => { setPage(1); }, [q, visibility, linked, organization, pageSize]);

  const load = useCallback(() => {
    setLoading(true);
    api.get("/github-audit/repositories" + qs({ page, pageSize, q, visibility: visibility || undefined, linked: linked || undefined, organization: organization || undefined }))
      .then((d) => setData({ rows: d.rows || [], filtered: d.filtered || 0 }))
      .catch(() => setData({ rows: [], filtered: 0 }))
      .finally(() => setLoading(false));
  }, [page, pageSize, q, visibility, linked, organization]);
  useEffect(() => { load(); }, [load, reloadKey]);

  if (loading && data.rows.length === 0) {
    return <div className="p-4 space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>;
  }
  if (data.filtered === 0) {
    return <div className="py-10 text-center text-muted text-sm">No repositories match. Connect GitHub repositories and run a sync to populate this audit.</div>;
  }

  return (
    <div>
      <div className="divide-y divide-line">
        {data.rows.map((r) => {
          const open = expanded === r._id;
          return (
            <div key={r._id}>
              <button onClick={() => setExpanded(open ? null : r._id)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-surface2/30 transition">
                <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0 bg-brand/12 text-brand border border-brand/20"><Icon name="repo" className="w-4 h-4" /></span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-ink truncate">{r.name || "—"}</span>
                    <VisibilityBadge visibility={r.visibility} />
                    {r.linked
                      ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand/12 text-brand"><Icon name="link" className="w-3 h-3" /> Linked</span>
                      : <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface2 text-muted">Not linked</span>}
                    {r.url && <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-muted hover:text-brand" title="Open on GitHub"><Icon name="link" className="w-3.5 h-3.5" /></a>}
                  </div>
                  <div className="flex flex-wrap gap-x-3.5 gap-y-1 mt-1.5 text-[11.5px] text-dim">
                    <span className="inline-flex items-center gap-1.5"><Icon name="user" className="w-3.5 h-3.5" /> {r.owner || "—"}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono"><Icon name="route" className="w-3.5 h-3.5" /> {r.defaultBranch || "—"}</span>
                    <span className="inline-flex items-center gap-1.5"><Icon name="users" className="w-3.5 h-3.5" /> {r.collaboratorCount == null ? "—" : r.collaboratorCount} collaborators</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-danger" /> {r.adminCount == null ? "—" : r.adminCount} admin</span>
                    {r.ghUpdatedAt && <span className="inline-flex items-center gap-1.5"><Icon name="calendar" className="w-3.5 h-3.5" /> {relativeTime(r.ghUpdatedAt)}</span>}
                  </div>
                </div>
                <SyncDot status={r.syncStatus} />
                <Icon name="chevronDown" className={`w-4 h-4 text-muted transition ${open ? "rotate-180" : ""}`} />
              </button>
              {open && <div className="bg-surface2/20 border-t border-line"><CollaboratorPanel repoId={r._id} orgId={organization} /></div>}
            </div>
          );
        })}
      </div>
      <Pager page={page} pageSize={pageSize} filtered={data.filtered} onPage={setPage} onPageSize={setPageSize} />
    </div>
  );
}

export default function GithubAudit() {
  const { can } = useAuth();
  const toast = useToast();
  const { isSuper, organizations, org, setOrg, orgParam } = useOrgFilter();
  const canManage = can("manage:security");

  const [stats, setStats] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [visFilter, setVisFilter] = useState("");
  const [linkFilter, setLinkFilter] = useState("");

  const allOrgs = isSuper && org === "all";

  // Super-admin all-orgs roll-up.
  const [orgs, setOrgs] = useState({ rows: [], filtered: 0 });
  const [orgsLoading, setOrgsLoading] = useState(false);
  const [orgPage, setOrgPage] = useState(1);
  const [expandedOrg, setExpandedOrg] = useState(null);
  const [orgPageSize, setOrgPageSize] = useState(25);

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);
  useEffect(() => { setOrgPage(1); }, [debouncedQ, orgParam, orgPageSize]);

  const loadStats = useCallback(() => {
    api.get("/github-audit/stats" + qs({ organization: orgParam })).then(setStats).catch(() => setStats(null));
  }, [orgParam]);
  useEffect(() => { loadStats(); }, [loadStats, reloadKey]);

  const loadOrgs = useCallback(() => {
    if (!allOrgs) return;
    setOrgsLoading(true);
    api.get("/github-audit/organizations" + qs({ page: orgPage, pageSize: orgPageSize, q: debouncedQ }))
      .then((d) => setOrgs({ rows: d.rows || [], filtered: d.filtered || 0 }))
      .catch(() => setOrgs({ rows: [], filtered: 0 }))
      .finally(() => setOrgsLoading(false));
  }, [allOrgs, orgPage, orgPageSize, debouncedQ]);
  useEffect(() => { loadOrgs(); }, [loadOrgs, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const sync = async () => {
    setSyncing(true);
    try {
      const r = await api.post("/github-audit/sync" + qs({ organization: orgParam }));
      const reported = r.reported ? ` · report emailed` : "";
      toast.success("Sync complete", `${r.repos} repositor${r.repos === 1 ? "y" : "ies"} on the account · ${r.changes} change(s)${reported}.`);
      reload();
    } catch (e) { toast.error("Sync failed", e.message); } finally { setSyncing(false); }
  };

  const kpis = allOrgs ? [{ key: "organizations", label: "Organizations", icon: "globe", color: "text-brand" }, ...KPIS] : KPIS;

  return (
    <div>
      <PageHeader title="GitHub Admin Audit"
        subtitle="Organization-wide view of every connected GitHub repository, its collaborators, and their access."
        actions={<div className="flex items-center gap-2">
          {canManage && <button className="btn-primary" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <><Icon name="refresh" className="w-4 h-4" /> Sync now</>}</button>}
        </div>} />

      {/* KPI strip */}
      <div className="flex flex-wrap rounded-2xl border border-line bg-panel/50 overflow-hidden mb-5">
        {kpis.map((k, i) => (
          <div key={k.key} className={`flex-1 min-w-[120px] px-4 py-3.5 ${i < kpis.length - 1 ? "border-r border-line/70" : ""} ${k.danger ? "bg-warn/5" : ""}`}>
            <div className={`flex items-center gap-2 ${k.color}`}>
              <Icon name={k.icon} className="w-4 h-4" />
              <span className="text-[11.5px] text-dim">{k.label}</span>
            </div>
            <p className="text-2xl font-medium mt-1.5 tracking-tight text-ink">{stats ? (stats[k.key] ?? 0).toLocaleString() : "—"}</p>
          </div>
        ))}
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[160px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search repository, owner or collaborator username…"
            className="w-full bg-surface2 border border-line rounded-full pl-9 pr-4 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60" />
        </div>
        {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
        <FilterSelect icon="eye" value={visFilter} onChange={setVisFilter} options={[
          { value: "", label: "All visibility" }, { value: "public", label: "Public" }, { value: "private", label: "Private" },
        ]} />
        <FilterSelect icon="link" value={linkFilter} onChange={setLinkFilter} options={[
          { value: "", label: "All repositories" }, { value: "true", label: "Linked only" }, { value: "false", label: "Not linked" },
        ]} />
      </div>

      {/* Super-admin all-orgs: per-organization sections. Otherwise: repo list. */}
      {allOrgs ? (
        <div className="flex flex-col gap-3">
          {orgsLoading && orgs.rows.length === 0 && Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><Skeleton className="h-5 w-40 mb-2" /><Skeleton className="h-3 w-2/3" /></Card>
          ))}
          {!orgsLoading && orgs.rows.length === 0 && (
            <Card><div className="py-8 text-center text-muted text-sm">No organizations have connected GitHub repositories yet.</div></Card>
          )}
          {orgs.rows.map((o) => {
            const open = expandedOrg === o._id;
            return (
              <Card key={o._id} pad={false}>
                <button onClick={() => setExpandedOrg(open ? null : o._id)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-surface2/30 transition">
                  <span className="w-9 h-9 rounded-xl grid place-items-center text-[12px] font-semibold shrink-0 bg-brand/15 text-brand border border-brand/20">{(o.name || "?").slice(0, 2).toUpperCase()}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ink">{o.name}</span>
                      {o.owner && o.owner !== "—" && <span className="text-[11px] text-muted font-mono inline-flex items-center gap-1"><Icon name="user" className="w-3 h-3" /> {o.owner}</span>}
                    </div>
                    <div className="flex flex-wrap gap-x-3.5 gap-y-1 mt-1.5 text-[11.5px] text-dim">
                      <span className="inline-flex items-center gap-1.5"><Icon name="repo" className="w-3.5 h-3.5" /> {o.repositories} repos</span>
                      <span className="inline-flex items-center gap-1.5"><Icon name="globe" className="w-3.5 h-3.5 text-warn" /> {o.publicRepos} public</span>
                      <span className="inline-flex items-center gap-1.5"><Icon name="lock" className="w-3.5 h-3.5 text-ok" /> {o.privateRepos} private</span>
                      <span className="inline-flex items-center gap-1.5"><Icon name="users" className="w-3.5 h-3.5" /> {o.collaborators} collaborators</span>
                      <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-danger" /> {o.admins} admin</span>
                    </div>
                  </div>
                  {o.lastSyncedAt && <span className="hidden sm:inline text-[11px] text-muted">synced {relativeTime(o.lastSyncedAt)}</span>}
                  <SyncDot status={o.syncStatus} />
                  <Icon name="chevronDown" className={`w-4 h-4 text-muted transition ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                  <div className="border-t border-line">
                    <RepoList organization={o._id} q={debouncedQ} visibility={visFilter} linked={linkFilter} reloadKey={reloadKey} />
                  </div>
                )}
              </Card>
            );
          })}
          <Pager page={orgPage} pageSize={orgPageSize} filtered={orgs.filtered} onPage={setOrgPage} onPageSize={setOrgPageSize} />
        </div>
      ) : (
        <Card pad={false}>
          <RepoList organization={orgParam} q={debouncedQ} visibility={visFilter} linked={linkFilter} reloadKey={reloadKey} />
        </Card>
      )}
    </div>
  );
}
