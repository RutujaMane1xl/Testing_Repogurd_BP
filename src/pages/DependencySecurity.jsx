import { useCallback, useEffect, useRef, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Skeleton, Modal, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import RepoScanProgressModal from "../components/RepoScanProgressModal.jsx";
import DependencySchedules from "../components/DependencySchedules.jsx";
import { useOrgFilter } from "../components/orgColumn.jsx";

/* ---------------------------------------------------------------------------
 * Dependency Security — what the packages in a project's connected repositories
 * are exposed to. Reads package.json and the lockfile, checks every package
 * against the GitHub Advisory Database and the npm registry.
 *
 * Org-isolated: every request carries the organisation and the server scopes it
 * with the same tenant plugin the scans and bugs use. The advisory SOURCE
 * (token, cache, which checks run) is a platform setting a super admin owns —
 * it is not readable from this page.
 * ------------------------------------------------------------------------- */

const num = (v) => (v ?? 0).toLocaleString();
const pid = (p) => (p && typeof p === "object" ? p._id : p);

const KIND_TABS = [
  ["vulnerable", "Vulnerable"],
  ["outdated", "Outdated"],
  ["unused", "Unused"],
  ["suspicious", "Suspicious"],
  ["confusion", "Confusion risk"],
];
const STATUS_TABS = [["open", "Open"], ["all", "All"], ["resolved", "Resolved"], ["ignored", "Ignored"]];

const SEV = {
  critical: { cls: "bg-danger/15 text-danger", label: "Critical" },
  high: { cls: "bg-warn/15 text-warn", label: "High" },
  // `info` is not one of this project's Tailwind colours, so it rendered as an
  // unstyled badge — the brand accent is the one that exists.
  medium: { cls: "bg-brand/15 text-brand", label: "Medium" },
  low: { cls: "bg-surface2 text-dim border border-line", label: "Low" },
  none: { cls: "bg-surface2 text-muted border border-line", label: "None" },
};
const sevOf = (s) => SEV[s] || SEV.low;

const when = (d) => (d ? new Date(d).toLocaleString() : "never");

const KIND_LABEL = {
  vulnerable: "Vulnerable", outdated: "Outdated", unused: "Unused",
  suspicious: "Suspicious", confusion: "Confusion risk",
};

// How to install the fix. Shown to be copied — this page never runs anything.
function commandFor(f) {
  const dev = f.section && f.section !== "dependencies";
  const flag = dev ? " --save-dev" : "";
  if (f.kind === "vulnerable" && f.fixedIn) return `npm install${flag} ${f.name}@^${f.fixedIn}`;
  if (f.kind === "outdated" && f.latestVersion) return `npm install${flag} ${f.name}@${f.latestVersion}`;
  if (f.kind === "unused") return `npm uninstall ${f.name}`;
  if (f.kind === "confusion") {
    const scope = f.name.startsWith("@") ? f.name.split("/")[0] : "@your-scope";
    return `${scope}:registry=https://your-registry.example.com`;
  }
  return "";
}

// What could actually happen. Written from the finding's own numbers — nothing
// is stored for this, and nothing is invented: where there is no real danger it
// says so, because dressing up 63 outdated packages as danger is how the seven
// that matter get ignored.
function riskOf(f) {
  const dev = f.section && f.section !== "dependencies";
  if (f.kind === "vulnerable") {
    return {
      tone: f.severity === "critical" || f.severity === "high" ? "bad" : "info",
      body: [
        `A published advisory covers ${f.name} ${f.installedVersion}${f.vulnerableRange ? ` (${f.vulnerableRange})` : ""}. ${f.detail || ""}`.trim(),
        f.depth === "direct"
          ? `This is a direct dependency, so it is yours to upgrade.${f.fixedIn ? " A fix already exists, which is why it is worth acting on now." : ""}`
          : `It arrives through another package, so upgrading whatever depends on it — or adding an override — is what clears it.${f.fixedIn ? ` The fix is in ${f.fixedIn}.` : ""}`,
        dev ? "It sits in devDependencies, so it affects your build and tooling rather than production traffic." : "",
      ].filter(Boolean),
    };
  }
  if (f.kind === "outdated") {
    return {
      tone: "info",
      body: [
        "Being behind is not itself a vulnerability — no advisory matches this version. The risk is that the gap keeps growing: the further behind you fall, the harder the eventual upgrade becomes, and a future security fix will land on a version you cannot easily move to.",
        f.behind === "major"
          ? "This is a major version behind, so the upgrade may contain breaking changes — read the changelog before taking it."
          : "This is a minor or patch gap, so the upgrade should be routine.",
        dev ? "It is a devDependency, so it never ships to production — it affects your editor and build only." : "",
      ].filter(Boolean),
    };
  }
  if (f.kind === "unused") {
    return {
      tone: "info",
      body: [
        "Nothing imports this package, so it is installed, downloaded and trusted for no benefit. Every unused dependency is extra code you would have to audit if it were ever compromised.",
        "Low risk on its own — the reason to remove it is a smaller install and a smaller attack surface.",
      ],
    };
  }
  if (f.kind === "suspicious") {
    return {
      tone: f.severity === "high" || f.severity === "critical" ? "bad" : "info",
      body: [
        "This package shows a pattern worth a second look before it is trusted.",
        (f.reasons || []).some((r) => /install script|postinstall|preinstall/i.test(r))
          ? "An install script runs automatically on npm install, on developer machines and in CI. That is the usual route a malicious package takes."
          : "",
        (f.reasons || []).some((r) => /one character|typosquat/i.test(r))
          ? "A name one edit away from a far more popular package is the signature of typosquatting — check you meant this one."
          : "",
      ].filter(Boolean),
    };
  }
  if (f.kind === "confusion") {
    return {
      tone: "bad",
      body: [
        "The wrong package can be installed. With no registry mapped for this scope, npm resolves the name against the public registry — so whoever publishes it publicly can have their code installed in place of yours, and install scripts run automatically.",
        "This is the mechanism behind real supply-chain breaches, which is why it is rated highly even though nothing has gone wrong yet.",
      ],
    };
  }
  return { tone: "info", body: [f.detail || f.title] };
}

// What to do about it.
function suggestionOf(f) {
  if (f.kind === "vulnerable") {
    if (!f.fixedIn) return ["No patched version has been published yet. Track the advisory, and consider whether the vulnerable code path is one your application actually reaches."];
    const samefMajor = String(f.installedVersion).split(".")[0] === String(f.fixedIn).split(".")[0];
    return [
      `Upgrade to ${f.fixedIn} or later.${samefMajor ? " It is on the same major version, so no API changes are expected." : " It crosses a major version, so check the changelog first."}`,
      "Then commit the updated lockfile — the lockfile is what this check reads, so the finding clears on the next run.",
    ];
  }
  if (f.kind === "outdated") {
    return [
      f.behind === "major"
        ? `${f.installedVersion} → ${f.latestVersion} crosses a major version. Read the changelog and upgrade deliberately rather than all at once.`
        : `${f.installedVersion} → ${f.latestVersion} should be a routine upgrade.`,
      "If you have decided to stay on this version on purpose, mark the finding Ignored so it stops appearing.",
    ];
  }
  if (f.kind === "unused") {
    return [
      "Remove it if nothing needs it — but check first for a dynamic require, a config file that names it as a string, or a script in package.json, since none of those look like an import.",
      "If it is needed but never imported, add it to the allowlist in Dependency Settings so it stops being reported.",
    ];
  }
  if (f.kind === "suspicious") {
    return [
      "Confirm this is the package you meant, and look at who publishes it and when it was last updated.",
      "If it is legitimate for your project, mark the finding Ignored — it will stay ignored on the next check.",
    ];
  }
  if (f.kind === "confusion") {
    return [
      "Map the scope to your private registry so the public one is never consulted for it. Add the line below to the repository's .npmrc and commit it.",
      "Also consider claiming the name on the public registry so nobody else can take it.",
    ];
  }
  return [];
}

export default function DependencySecurity() {
  const toast = useToast();
  const { isSuper, organizations, org, setOrg } = useOrgFilter();
  // Super admins look at one organisation at a time — there is no mixed
  // all-organisations view here, so nothing of one tenant's can appear beside
  // another's.
  const orgList = (organizations || []).filter((o) => !o.isDefault);
  const orgParam = isSuper ? (org !== "all" ? org : orgList[0]?._id) : undefined;

  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const [kind, setKind] = useState("vulnerable");
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("open");
  const [severity, setSeverity] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [sort, setSort] = useState("sev_high");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [picked, setPicked] = useState(new Set());
  // Index of the row whose detail modal is open, or null. An index rather than
  // the row itself, so Previous / Next can walk the page without reopening.
  const [openIdx, setOpenIdx] = useState(null);

  // check panel
  const [scanProject, setScanProject] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [dropOpen, setDropOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState(null);
  const [scanStartedAt, setScanStartedAt] = useState(null);
  const [scanRepoList, setScanRepoList] = useState([]);
  // True when the last check could not reach the advisory database at all, so
  // "0 vulnerable" must not be read as "nothing is wrong".
  const [noToken, setNoToken] = useState(false);
  // The "How the checks are made" window, opened from the guide panel.
  const [howOpen, setHowOpen] = useState(false);
  const dropRef = useRef(null);
  const pollRef = useRef(null);
  // What the running check covers, captured on the click. The poll reads it
  // when the check finishes to point the toolbar at what was just checked; a
  // ref, not state, because `poll` is a useCallback and would otherwise close
  // over a stale value.
  const scanScopeRef = useRef(null);

  useEffect(() => { api.get("/projects").then((r) => setProjects(r?.rows || r || [])).catch(() => {}); }, []);
  useEffect(() => { api.get("/repositories").then((r) => setRepos(r?.rows || r || [])).catch(() => {}); }, []);
  useEffect(() => { const f = (e) => { if (dropRef.current && !dropRef.current.contains(e.target)) setDropOpen(false); }; document.addEventListener("click", f); return () => document.removeEventListener("click", f); }, []);
  useEffect(() => () => clearTimeout(pollRef.current), []);
  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);

  useEffect(() => { setPage(1); }, [kind, statusFilter, projectFilter, severity, debouncedQ, sort, pageSize, orgParam]);
  useEffect(() => { setPicked(new Set()); }, [kind, statusFilter, projectFilter, severity, debouncedQ, sort, page, pageSize, orgParam, reloadKey]);
  // The open row belongs to the page that was loaded; close it when that changes.
  useEffect(() => { setOpenIdx(null); }, [kind, statusFilter, projectFilter, severity, debouncedQ, sort, page, pageSize, orgParam]);

  // summary
  useEffect(() => {
    api.get("/dependency-audit/summary" + qs({ project: projectFilter, organization: orgParam }))
      .then(setSummary).catch(() => setSummary(null));
  }, [projectFilter, orgParam, reloadKey]);

  // findings — server-side pagination, race-safe
  const reqId = useRef(0);
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    api.get("/dependency-audit/findings" + qs({
      kind, status: statusFilter, severity: severity || undefined, q: debouncedQ,
      sort, project: projectFilter, page, pageSize, organization: orgParam,
    }))
      .then((r) => { if (id === reqId.current) { setRows(r?.rows || []); setTotal(r?.total || 0); } })
      .catch(() => { if (id === reqId.current) { setRows([]); setTotal(0); } })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [kind, statusFilter, severity, debouncedQ, projectFilter, sort, page, pageSize, orgParam, reloadKey]);

  const setStatus = async (ids, status) => {
    if (!ids.length) return;
    try {
      await api.post("/dependency-audit/status" + qs({ organization: orgParam }), { ids, status });
      toast.success(status === "resolved" ? "Marked resolved" : status === "ignored" ? "Ignored — it stays ignored on the next check" : "Reopened");
      setPicked(new Set()); setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // ---- selection ----
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (idv) => setPicked((s) => { const n = new Set(s); n.has(idv) ? n.delete(idv) : n.add(idv); return n; });
  const toggleAll = () => setPicked((s) => { const n = new Set(s); if (allOnPage) rows.forEach((r) => n.delete(r.id)); else rows.forEach((r) => n.add(r.id)); return n; });

  // ---- the check ----
  const scanRepos = scanProject ? repos.filter((r) => String(pid(r.project)) === String(scanProject)) : repos;
  const toggleRepo = (idv) => setSelected((s) => { const n = new Set(s); n.has(idv) ? n.delete(idv) : n.add(idv); return n; });
  const onScanProject = (v) => { setScanProject(v); setSelected(new Set()); };

  const poll = useCallback(() => {
    api.get("/dependency-audit/status" + qs({ organization: orgParam })).then((s) => {
      setScanStatus(s || null);
      if (s?.running) { pollRef.current = setTimeout(poll, 2500); }
      else {
        setScanning(false);
        if (s?.error) toast.error("Check failed", s.error);
        else if (s?.failed?.length) toast.error("Check finished with problems", `${s.failed.length} repositor${s.failed.length === 1 ? "y" : "ies"} could not be read — your existing findings were kept.`);
        else if (s?.advisoriesSkipped) toast.error("Vulnerabilities were not checked", "No GitHub token is configured, and GitHub's advisory API refuses unauthenticated requests. A super admin can add one in Dependency Settings.");
        else toast.success("Check complete", `${num(s?.packages)} packages checked · ${num(s?.findings)} findings.`);
        setNoToken(!!s?.advisoriesSkipped);
        // Point the table at what was just checked. Without this the toolbar
        // stays on "All projects" and the new findings are spread through every
        // page of the whole organisation, which reads as "the check showed
        // nothing". Only the project filter moves; the kind tab, the status,
        // the search box and the sort are left as the user had them.
        const scope = scanScopeRef.current;
        if (scope?.project && !s?.error) setProjectFilter(scope.project);
        scanScopeRef.current = null;
        setReloadKey((k) => k + 1);
      }
    }).catch(() => setScanning(false));
  }, [orgParam, toast]);

  const runCheck = async () => {
    if (!selected.size) return;
    try {
      await api.post("/dependency-audit/rescan", { project: scanProject || undefined, repositories: [...selected] });
      setScanning(true);
      const checked = repos.filter((r) => selected.has(r._id));
      setScanRepoList(checked);
      // The project to filter by once it finishes: the one picked above, or —
      // when repositories were chosen without picking a project — the one they
      // all belong to. Repositories from two projects leave the filter alone,
      // since no single value would be right.
      const owners = new Set(checked.map((r) => String(pid(r.project))));
      scanScopeRef.current = { project: scanProject || (owners.size === 1 ? [...owners][0] : "") };
      setScanStatus({ running: true, message: "Starting…", repos: 0 });
      setScanStartedAt(Date.now());
      setScanOpen(true);
      toast.success("Check started", "Reading the manifests and asking the advisory database; this may take a minute.");
      pollRef.current = setTimeout(poll, 2500);
    } catch (e) { toast.error("Check failed", e.message); }
  };

  const t = summary || {};
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pageWindow = () => { const out = []; const from = Math.max(1, page - 2), to = Math.min(totalPages, from + 4); for (let i = from; i <= to; i++) out.push(i); return out; };

  const Tile = ({ label, value, sub, tone = "" }) => (
    <div className="card card-pad">
      <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{label}</p>
      <p className={`text-2xl font-extrabold mt-1 ${tone || "text-ink"}`}>{num(value)}</p>
      {sub && <p className="text-[11.5px] text-muted mt-0.5">{sub}</p>}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Dependency Security"
        subtitle={isSuper
          ? "Platform oversight — view each organisation's dependency findings, one organisation at a time. You cannot run a check or change a status."
          : "What the packages in your connected repositories are exposed to. Read-only: a shallow clone is read and deleted, nothing is installed or executed."}
        actions={isSuper ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-brand bg-brand/10 border border-brand/25 rounded-lg px-2.5 py-1.5">
            <Icon name="shield" className="w-3.5 h-3.5" /> Read-only
          </span>
        ) : null}
        guideAction={{ label: "How the checks are made", icon: "info", onClick: () => setHowOpen(true) }} />

      {/* plain-words help */}
      <div className="card card-pad mb-4 flex items-start gap-3 border-brand/25">
        <div className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0">📦</div>
        <div className="text-[12.5px] text-dim">
          <b className="text-ink">In plain words.</b> Your code depends on packages other people wrote. We read your <b className="text-ink">package.json</b> and your <b className="text-ink">lockfile</b> — the lockfile is what holds the exact installed version — then ask the <b className="text-ink">GitHub Advisory Database</b> which of those versions have known security holes, and the npm registry what else is worth knowing.
        </div>
      </div>

      {/* super-admin org selector */}
      {isSuper && (
        <div className="mb-5">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted mb-2.5">Choose an organisation — data is shown one organisation at a time</p>
          {orgList.length === 0 ? (
            <p className="text-sm text-muted">No organisations to show yet.</p>
          ) : (
            <FilterSelect icon="users" value={orgParam || ""} onChange={setOrg} width="min-w-[260px]"
              options={orgList.map((o) => ({ value: o._id, label: o.name }))} />
          )}
        </div>
      )}

      {/* the check panel */}
      {!isSuper && (
        <div className="card card-pad mb-5">
          <div className="flex items-center gap-2 text-[13.5px] font-bold text-ink"><Icon name="scan" className="w-4 h-4 text-brand" /> Check your repositories</div>
          <p className="text-xs text-muted mt-0.5 mb-3">Choose a project and its repositories, then run the check. Only the repositories you pick are read.</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="label">Project</label>
              <select className="input !w-52" value={scanProject} onChange={(e) => onScanProject(e.target.value)}>
                <option value="">All projects</option>
                {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5 relative" ref={dropRef}>
              <label className="label">Repositories (select one or more)</label>
              <button type="button" className="input !w-[340px] text-left flex items-center justify-between gap-2"
                onClick={(e) => { e.stopPropagation(); setDropOpen((v) => !v); }}>
                <span className="truncate">{selected.size === 0 ? "Select repositories…" : `${selected.size} selected`}</span>
                <Icon name="chevron-down" className="w-4 h-4 text-muted shrink-0" />
              </button>
              {dropOpen && (
                <div className="absolute z-20 top-full mt-1 w-[340px] max-h-64 overflow-auto card p-1.5" onClick={(e) => e.stopPropagation()}>
                  {scanRepos.length === 0 && <p className="text-xs text-muted px-2 py-1.5">No connected repositories.</p>}
                  {scanRepos.map((r) => (
                    <label key={r._id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface2 cursor-pointer text-[12.5px]">
                      <input type="checkbox" checked={selected.has(r._id)} onChange={() => toggleRepo(r._id)} />
                      <span className="truncate">{r.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <button className="btn-primary h-[42px]" disabled={!selected.size || scanning} onClick={runCheck}>
              <Icon name="scan" className="w-4 h-4" />
              {scanning ? "Checking…" : selected.size ? `Check ${selected.size} ${selected.size === 1 ? "repository" : "repositories"}` : "Check repositories"}
            </button>
          </div>
          {t.lastCheckedAt && <p className="text-[11.5px] text-muted mt-3">Last checked {when(t.lastCheckedAt)}.</p>}
        </div>
      )}

      {/* Recurring checks — advisories are published constantly, so a weekly
          run finds things no code change would trigger. */}
      <DependencySchedules projects={projects} repos={repos} orgParam={orgParam} isSuper={isSuper} />

      {noToken && (
        <div className="card card-pad mb-5 flex items-start gap-3 border-warn/40 bg-warn/5">
          <Icon name="alert" className="w-5 h-5 text-warn shrink-0 mt-0.5" />
          <div className="text-[12.5px] text-dim">
            <b className="text-ink">Vulnerabilities were not checked.</b> GitHub's advisory API refuses unauthenticated requests, and no token is configured — so the other checks ran, but <b className="text-ink">0 vulnerable does not mean none</b>. A super admin can add a token in Dependency Settings; it needs no scopes.
          </div>
        </div>
      )}

      {/* tiles */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <Tile label="Packages" value={t.packages} sub="with an open finding" />
        <Tile label="Vulnerable" value={t.vulnerable} sub={`${num(t.critical)} critical · ${num(t.high)} high`} tone="text-danger" />
        <Tile label="Outdated" value={t.outdated} sub="behind the latest release" tone="text-warn" />
        <Tile label="Unused" value={t.unused} sub="declared, never imported" />
        <Tile label="Suspicious" value={t.suspicious} sub="install script · deprecated" tone="text-warn" />
        <Tile label="Confusion risk" value={t.confusion} sub="internal name on public npm" tone="text-danger" />
      </div>

      {/* kind tabs */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        {KIND_TABS.map(([k, label]) => (
          <button key={k} onClick={() => setKind(k)}
            className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold border transition ${kind === k ? "bg-brand text-white border-brand" : "border-line text-dim hover:text-ink"}`}>
            {label} <span className="opacity-70 ml-1">{num(t[k])}</span>
          </button>
        ))}
      </div>

      {/* filters */}
      <div className="card card-pad mb-4 flex flex-wrap items-center gap-2.5">
        <FilterSelect icon="projects" value={projectFilter} onChange={setProjectFilter} width="min-w-[190px]"
          options={[{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
        <FilterSelect icon="alert" value={severity} onChange={setSeverity} width="min-w-[150px]"
          options={[{ value: "", label: "All severities" }, ...["critical", "high", "medium", "low"].map((s) => ({ value: s, label: SEV[s].label }))]} />
        <FilterSelect icon="columns" value={sort} onChange={setSort} width="min-w-[170px]"
          options={[{ value: "sev_high", label: "Worst first" }, { value: "sev_low", label: "Least severe first" }, { value: "name", label: "Package A–Z" }, { value: "newest", label: "Newest" }]} />
        <label className="relative flex-1 min-w-[200px]">
          <Icon name="search" className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input className="input !pl-9" placeholder="Search package, GHSA or CVE…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="flex gap-1">
          {STATUS_TABS.map(([s, label]) => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`px-2.5 py-1.5 rounded-lg text-[12px] font-semibold transition ${statusFilter === s ? "bg-surface2 text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      </div>

      {/* bulk bar */}
      {!isSuper && picked.size > 0 && (
        <div className="card card-pad mb-3 flex items-center gap-2.5">
          <b className="text-[12.5px]">{picked.size} selected</b>
          <span className="flex-1" />
          <button className="btn-ghost" onClick={() => setStatus([...picked], "resolved")}><Icon name="check" className="w-3.5 h-3.5" /> Mark resolved</button>
          <button className="btn-ghost" onClick={() => setStatus([...picked], "ignored")}><Icon name="pause" className="w-3.5 h-3.5" /> Ignore</button>
          <button className="btn-ghost" onClick={() => setStatus([...picked], "open")}><Icon name="refresh" className="w-3.5 h-3.5" /> Reopen</button>
          <button className="btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}

      {/* table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-surface2 text-muted text-[11px] uppercase tracking-wide">
                {!isSuper && <th className="px-3 py-2.5 w-8"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select all rows on this page" /></th>}
                <th className="text-left px-3 py-2.5">SR. No.</th>
                <th className="text-left px-3 py-2.5">Package</th>
                <th className="text-left px-3 py-2.5">Installed</th>
                {kind === "vulnerable" && <th className="text-left px-3 py-2.5">Vulnerable range</th>}
                {kind === "vulnerable" && <th className="text-left px-3 py-2.5">Fixed in</th>}
                {kind === "vulnerable" && <th className="text-left px-3 py-2.5">Advisory</th>}
                {kind === "outdated" && <th className="text-left px-3 py-2.5">Latest</th>}
                {kind === "outdated" && <th className="text-left px-3 py-2.5">Behind</th>}
                {(kind === "unused" || kind === "suspicious" || kind === "confusion") && <th className="text-left px-3 py-2.5">Why</th>}
                <th className="text-left px-3 py-2.5">Severity</th>
                <th className="text-left px-3 py-2.5">Repository</th>
                <th className="text-left px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && Array.from({ length: 5 }).map((_, i) => (
                <tr key={`s${i}`} className="border-t border-line"><td colSpan={11} className="px-3 py-3"><Skeleton className="h-4 w-full" /></td></tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={11} className="px-3 py-10 text-center text-muted">
                  No {KIND_TABS.find(([k]) => k === kind)?.[1].toLowerCase()} findings in this scope.
                  {!isSuper && " Run a check to look."}
                </td></tr>
              )}
              {!loading && rows.map((r, i) => (
                <tr key={r.id} className="border-t border-line hover:bg-surface2/40 cursor-pointer"
                  onClick={() => setOpenIdx(i)} title="Open the finding">
                  {/* The tick box selects; it must not also open the row. */}
                  {!isSuper && <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} /></td>}
                  <td className="px-3 py-2.5 text-muted">{start + i}</td>
                  <td className="px-3 py-2.5"><code className="font-mono text-[11.5px] text-ink">{r.name}</code>
                    {r.section && r.section !== "dependencies" && <span className="ml-2 text-[10.5px] text-muted">{r.section}</span>}</td>
                  <td className="px-3 py-2.5 font-mono text-[11.5px] text-dim">{r.installedVersion || "—"}</td>
                  {kind === "vulnerable" && <td className="px-3 py-2.5 font-mono text-[11.5px] text-muted">{r.vulnerableRange || "—"}</td>}
                  {kind === "vulnerable" && <td className="px-3 py-2.5 font-mono text-[11.5px] text-ok">{r.fixedIn || "not fixed yet"}</td>}
                  {kind === "vulnerable" && <td className="px-3 py-2.5">
                    {r.advisoryUrl
                      ? <a href={r.advisoryUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-brand hover:underline">{r.advisoryId || "advisory"}</a>
                      : <span className="text-muted">{r.advisoryId || "—"}</span>}
                    {r.cve && <span className="ml-2 text-[10.5px] text-muted">{r.cve}</span>}
                  </td>}
                  {kind === "outdated" && <td className="px-3 py-2.5 font-mono text-[11.5px] text-dim">{r.latestVersion || "—"}</td>}
                  {kind === "outdated" && <td className="px-3 py-2.5 text-dim">{r.behind || "—"}</td>}
                  {(kind === "unused" || kind === "suspicious" || kind === "confusion") && (
                    <td className="px-3 py-2.5 text-dim max-w-[360px]"><span className="line-clamp-2">{r.detail || r.title}</span></td>
                  )}
                  <td className="px-3 py-2.5"><span className={`inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold ${sevOf(r.severity).cls}`}>{sevOf(r.severity).label}</span></td>
                  <td className="px-3 py-2.5 text-dim">{r.repository || "—"}</td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold ${r.status === "resolved" ? "bg-ok/15 text-ok" : r.status === "ignored" ? "bg-surface2 text-muted border border-line" : "bg-surface2 text-dim border border-line"}`}>
                      {r.status === "resolved" ? "Resolved" : r.status === "ignored" ? "Ignored" : "Open"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* pager */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-t border-line text-[11.5px] text-muted">
          <div className="flex items-center gap-2">
            <span>Rows per page</span>
            <select className="input !h-8 !w-20 !py-0" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <span>· Showing {num(start)}–{num(end)} of {num(total)}</span>
          </div>
          <div className="flex items-center gap-1">
            <button className="px-2 py-1 rounded-lg border border-line disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(1)}>«</button>
            <button className="px-2 py-1 rounded-lg border border-line disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
            {pageWindow().map((p) => (
              <button key={p} onClick={() => setPage(p)} aria-current={p === page ? "page" : undefined}
                className={`px-2.5 py-1 rounded-lg border ${p === page ? "bg-brand text-white border-brand" : "border-line"}`}>{p}</button>
            ))}
            <button className="px-2 py-1 rounded-lg border border-line disabled:opacity-40" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>›</button>
            <button className="px-2 py-1 rounded-lg border border-line disabled:opacity-40" disabled={page >= totalPages} onClick={() => setPage(totalPages)}>»</button>
          </div>
        </div>
      </div>

      <HowItIsChecked open={howOpen} onClose={() => setHowOpen(false)} />

      <FindingModal
        finding={openIdx == null ? null : rows[openIdx]}
        index={openIdx} count={rows.length}
        readOnly={isSuper}
        onClose={() => setOpenIdx(null)}
        onPrev={() => setOpenIdx((i) => Math.max(0, (i ?? 0) - 1))}
        onNext={() => setOpenIdx((i) => Math.min(rows.length - 1, (i ?? 0) + 1))}
        onStatus={(id, s) => { setStatus([id], s); setOpenIdx(null); }}
        onCopy={(text) => navigator.clipboard.writeText(text)
          .then(() => toast.success("Copied"), () => toast.error("Copy failed", "Select the text and copy it manually."))}
      />

      <RepoScanProgressModal
        open={scanOpen}
        status={scanStatus}
        repositories={scanRepoList}
        startedAt={scanStartedAt}
        verb="Checking"
        onClose={() => setScanOpen(false)}
        onRetry={() => { setScanOpen(false); runCheck(); }}
      />
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * "How the checks are made" — the detail behind the guide panel's button. It
 * holds what would swamp the panel: the pipeline, which source decides which
 * check, what the severities mean, the words used on the page, and where the
 * data lives.
 * ------------------------------------------------------------------------- */
const HOW_STEPS = [
  ["Step 1", "Clone", "A shallow clone of each selected repository, using that repository's own access token. Deleted as soon as it has been read."],
  ["Step 2", "Read", "package.json for what is declared, the lockfile for the exact installed version of every package — direct and transitive."],
  ["Step 3", "Advisories", "The GitHub Advisory Database is asked about every package, 25 per request."],
  ["Step 4", "Registry", "The npm registry supplies the latest version, deprecation notices, publish dates and maintainer counts."],
  ["Step 5", "Report", "Findings are written against your organisation, and the report is emailed with a PDF attached."],
];
const HOW_SOURCES = [
  ["Vulnerable", "GitHub Advisory Database", "The lockfile version is tested against the advisory's affected range — 4.17.20 falls inside < 4.17.21. Exact, not a guess."],
  ["Outdated", "npm registry", "Installed version compared with the registry's latest. Direct dependencies only — a transitive package is not yours to upgrade."],
  ["Unused", "Your own code", "Every name in dependencies that no file imports or requires. Build-only packages are excluded by an allowlist."],
  ["Suspicious", "npm registry + manifest", "Install scripts, deprecation, first publish under 30 days, a single maintainer on a widely used package, or a look-alike name."],
  ["Confusion risk", "npm registry + .npmrc", "An internal scope that resolves publicly, or a scope with no registry mapped."],
];
const HOW_SEVERITIES = [
  ["critical", "GitHub rates the advisory critical, or an internal package name is claimable on the public registry. Act on these first."],
  ["high", "A high-severity advisory, or a package name one character from a popular one."],
  ["medium", "A moderate advisory, a major version behind, or a suspicious signal such as a deprecated package."],
  ["low", "A minor gap, or an unused dependency. Worth tidying, not worth an alarm."],
];
const HOW_TERMS = [
  ["Lockfile", "package-lock.json, yarn.lock or pnpm-lock.yaml — the file that records the exact version installed. Without one, vulnerabilities cannot be matched, and the repository is reported as unchecked rather than clean."],
  ["Direct / transitive", "Direct is named in your package.json. Transitive came in because something else needed it."],
  ["Behind", "major (5.1.1 → 6.0.0) may break things · minor adds features · patch fixes bugs."],
  ["GHSA / CVE", "The advisory's ids. GHSA is GitHub's; CVE is the industry-wide one. Both link to the published write-up."],
  ["Fixed in", "The first released version that is no longer affected."],
];

function HowItIsChecked({ open, onClose }) {
  if (!open) return null;
  const Sec = ({ children }) => (
    <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-brand mt-6 first:mt-0 mb-2.5">{children}</p>
  );
  const Rows = ({ rows, first = "w-1/4" }) => (
    <table className="w-full text-[12.5px]">
      <tbody>
        {rows.map(([a, b, c], i) => (
          <tr key={i} className="border-b border-line last:border-0">
            <td className={`py-2.5 pr-3 align-top font-semibold text-ink ${first}`}>{a}</td>
            {c !== undefined && <td className="py-2.5 pr-3 align-top text-dim w-1/4">{b}</td>}
            <td className="py-2.5 align-top text-dim leading-relaxed">{c !== undefined ? c : b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <Modal open onClose={onClose} size="xl" title="How the checks are made">
      <Sec>End to end</Sec>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5">
        {HOW_STEPS.map(([n, h, t]) => (
          <div key={n} className="bg-surface2 border border-line rounded-xl p-3">
            <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-brand">{n}</p>
            <p className="text-[12.5px] font-semibold mt-1.5">{h}</p>
            <p className="text-[11.5px] text-muted leading-relaxed mt-1">{t}</p>
          </div>
        ))}
      </div>

      <Sec>Where each answer comes from</Sec>
      <Rows rows={HOW_SOURCES} />

      <Sec>What the severities mean here</Sec>
      <table className="w-full text-[12.5px]">
        <tbody>
          {HOW_SEVERITIES.map(([s, t]) => (
            <tr key={s} className="border-b border-line last:border-0">
              <td className="py-2.5 pr-3 align-top w-1/4">
                <span className={`inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold ${sevOf(s).cls}`}>{sevOf(s).label}</span>
              </td>
              <td className="py-2.5 align-top text-dim leading-relaxed">{t}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Sec>Words used on this page</Sec>
      <Rows rows={HOW_TERMS} />

      <Sec>Privacy and isolation</Sec>
      <div className="border-l-[3px] border-ok bg-ok/5 rounded-r-xl px-4 py-3.5 text-[12.5px] text-dim leading-relaxed space-y-3">
        <p><b className="text-ink">Your findings are yours.</b> They are stored against your organisation and scoped on every read, exactly as your scans and bugs are — no other organisation can see them.</p>
        <p><b className="text-ink">The advisory data is shared, and holds nothing of yours.</b> "lodash 4.17.20 has GHSA-35jh" is public and identical for everyone, so it is cached once for the whole platform. That cache records no repository, project or organisation.</p>
        <p><b className="text-ink">Your repository token is used for one thing only</b> — cloning your own repository. Every lookup to GitHub or npm uses the platform's own credentials, so nothing of yours reaches a third party.</p>
      </div>

      <p className="text-[12px] text-muted mt-4 pt-3 border-t border-dashed border-line">
        <b className="text-ink">Nothing here is executed.</b> The commands shown on a finding are there to copy. RepoGuard does not install, update, remove or run any package — the clone is read and deleted.
      </p>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------
 * One finding, opened from a row: the facts, what the risk actually is, and the
 * suggestion for fixing it.
 *
 * Every fact here is already on the finding — nothing new is fetched and no new
 * field is stored. Risk and Suggestion are written from the finding's own
 * numbers by riskOf() / suggestionOf() above.
 * ------------------------------------------------------------------------- */
function FindingModal({ finding: f, index, count, readOnly, onClose, onPrev, onNext, onStatus, onCopy }) {
  if (!f) return null;
  const risk = riskOf(f);
  const tips = suggestionOf(f);
  const cmd = commandFor(f);
  const dev = f.section && f.section !== "dependencies";

  const Fact = ({ k, v, tone = "" }) => (
    <div className="bg-surface p-3">
      <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-muted">{k}</p>
      <p className={`text-[13px] font-semibold mt-1 ${tone}`}>{v}</p>
    </div>
  );
  const Panel = ({ tone, title, children }) => (
    <div className={`rounded-lg px-4 py-3.5 mb-3.5 border-l-[3px] ${tone}`}>
      <p className="text-[11px] font-extrabold uppercase tracking-wider mb-1.5">{title}</p>
      {children}
    </div>
  );

  return (
    <Modal open onClose={onClose} wide title={
      <span className="flex items-center gap-2.5 flex-wrap">
        <code className="font-mono text-[14px] text-ink">{f.name}</code>
        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-brand/15 text-brand">{KIND_LABEL[f.kind] || f.kind}</span>
        <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${sevOf(f.severity).cls}`}>{sevOf(f.severity).label}</span>
        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-surface2 text-dim border border-line">
          {f.status === "resolved" ? "Resolved" : f.status === "ignored" ? "Ignored" : "Open"}
        </span>
      </span>
    } footer={
      <div className="flex items-center gap-2 flex-wrap w-full">
        <button className="btn-ghost" onClick={onPrev} disabled={index <= 0}>← Previous</button>
        <button className="btn-ghost" onClick={onNext} disabled={index >= count - 1}>Next →</button>
        <span className="text-[11.5px] text-muted">{index + 1} of {count} on this page</span>
        <span className="flex-1" />
        {f.advisoryUrl && (
          <a className="btn-ghost" href={f.advisoryUrl} target="_blank" rel="noreferrer">Open advisory ↗</a>
        )}
        {!readOnly && f.status !== "ignored" && (
          <button className="btn-ghost" onClick={() => onStatus(f.id, "ignored")}>Ignore</button>
        )}
        {!readOnly && f.status === "open" && (
          <button className="btn-primary" onClick={() => onStatus(f.id, "resolved")}>
            <Icon name="check" className="w-4 h-4" /> Mark resolved
          </button>
        )}
        {!readOnly && f.status !== "open" && (
          <button className="btn-ghost" onClick={() => onStatus(f.id, "open")}>
            <Icon name="refresh" className="w-3.5 h-3.5" /> Reopen
          </button>
        )}
      </div>
    }>
      <p className="text-[12px] text-muted mb-3.5">
        {f.repository || "—"} · {f.section || "dependencies"} · {f.depth} dependency
        {f.manifestFile && <> · declared in <code className="font-mono text-[11px]">{f.manifestFile}</code></>}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line border border-line rounded-xl overflow-hidden mb-4">
        <Fact k="Installed" v={f.installedVersion || "—"} tone={f.kind === "vulnerable" ? "text-danger font-mono" : "font-mono"} />
        {f.kind === "vulnerable"
          ? <Fact k="Vulnerable range" v={f.vulnerableRange || "—"} tone="font-mono" />
          : <Fact k="Latest" v={f.latestVersion || "—"} tone="font-mono text-ok" />}
        {f.kind === "vulnerable"
          ? <Fact k="Fixed in" v={f.fixedIn || "not fixed yet"} tone={f.fixedIn ? "font-mono text-ok" : "font-mono text-muted"} />
          : <Fact k="Behind" v={f.behind ? `one ${f.behind} version` : "—"} />}
        <Fact k={f.kind === "vulnerable" ? "Advisory" : "Scope"} v={
          f.kind === "vulnerable"
            ? (f.advisoryId ? <>{f.advisoryId}{f.cve && <span className="block text-[11px] text-muted font-normal">{f.cve}</span>}</> : "—")
            : (f.name.startsWith("@") ? f.name.split("/")[0] : dev ? "devDependency" : "dependency")
        } />
      </div>

      {!!(f.reasons || []).length && (
        <Panel tone="border-warn bg-warn/5" title={<span className="text-warn">Why this fired</span>}>
          <ul className="list-disc pl-4 text-[12.5px] text-dim space-y-1">
            {f.reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </Panel>
      )}

      {/* `info` is not a colour in this project's Tailwind config, so the
          non-urgent tone uses the brand accent rather than silently rendering
          an unstyled box. */}
      <Panel tone={risk.tone === "bad" ? "border-danger bg-danger/5" : "border-brand bg-brand/5"}
        title={<span className={risk.tone === "bad" ? "text-danger" : "text-brand"}>⚠ Risk</span>}>
        {risk.body.map((p, i) => <p key={i} className="text-[13px] text-dim leading-relaxed mt-1 first:mt-0">{p}</p>)}
      </Panel>

      <Panel tone="border-ok bg-ok/5" title={<span className="text-ok">✓ Suggestion</span>}>
        {tips.map((p, i) => <p key={i} className="text-[13px] text-dim leading-relaxed mt-1 first:mt-0">{p}</p>)}
        {cmd && (
          <>
            <div className="flex items-center gap-2.5 bg-bg border border-line2 rounded-lg px-3 py-2.5 mt-2.5">
              <code className="flex-1 font-mono text-[12px] text-ink break-all">{cmd}</code>
              <button className="btn-ghost !py-1 !px-2.5 text-[11px]" onClick={() => onCopy(cmd)}>Copy</button>
            </div>
            <p className="text-[11.5px] text-muted mt-2">
              <b className="text-ink">RepoGuard will not run this.</b> The command is here to copy — nothing is installed, updated or changed by this page.
            </p>
          </>
        )}
      </Panel>

      <div className="flex flex-wrap gap-4 text-[11.5px] text-muted border-t border-dashed border-line pt-3">
        <span><b className="text-dim">Project:</b> {f.project?.name || "—"}</span>
        <span><b className="text-dim">Repository:</b> {f.repository || "—"}</span>
        <span><b className="text-dim">Last checked:</b> {when(f.lastCheckedAt)}</span>
        {f.statusAt && <span><b className="text-dim">Status set:</b> {when(f.statusAt)}{f.statusBy ? ` by ${f.statusBy}` : ""}</span>}
      </div>
    </Modal>
  );
}
