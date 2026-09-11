import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Card, Spinner, Select } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FindingModal from "../components/FindingModal.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

// Bug severities map onto the scanner's three colour buckets, the same way the
// Bugs page does it — the modal is shared, so its tag must read the same.
const SEV_BUCKET = { critical: "danger", high: "danger", medium: "warn", low: "info", info: "info" };

// Titles are stored as "<rule name> in <file>:<line>"; the modal already shows
// the location, so the trailing half is dropped rather than repeated.
const ruleName = (b) => String(b?.title || "").replace(/\s+in\s+[^\s]+:\d+\s*$/, "");

// Bug History — a READ-ONLY record of every ISSUE raised in the organisation.
//
// One row per issue, not per bug record. Every scan re-raises what it still
// finds, so the same problem is stored once per scan — 11,959 rows for 1,346
// real issues here. The rows are collapsed and the repeat count is shown
// instead, because a history that lists the same thing sixty times is not one.
//
// Deliberately has no status control, no checkbox column and no bulk action:
// this page is for looking, and the Bugs page remains the place to act — which
// is why it reads its own endpoint and leaves GET /api/bugs untouched.
//
// Isolation is the server's, not this page's: the tenant plugin scopes every
// query to the caller's organisation, and `allowedProjectIds` confines a member
// to the projects they own or belong to. Nothing here can widen either.

const SEVERITIES = [
  ["critical", "Critical", "text-danger", "bg-danger"],
  ["high", "High", "text-warn", "bg-warn"],
  ["medium", "Medium", "text-warn", "bg-warn"],
  ["low", "Low", "text-brand", "bg-brand"],
  ["info", "Info", "text-muted", "bg-muted"],
];

const STATUSES = [
  ["open", "Open", "text-warn border-warn/30 bg-warn/10"],
  ["in_progress", "In progress", "text-brand border-brand/30 bg-brand/10"],
  ["resolved", "Resolved", "text-ok border-ok/30 bg-ok/10"],
  ["ignored", "Ignored", "text-muted border-line2 bg-surface2"],
];

const SEV_CLASS = {
  critical: "text-danger border-danger/30 bg-danger/10",
  high: "text-warn border-warn/35 bg-warn/[.12]",
  medium: "text-warn border-warn/30 bg-warn/10",
  low: "text-brand border-brand/30 bg-brand/10",
  info: "text-muted border-line2 bg-surface2",
};

// Rows are grouped by project then repository, so those two columns lead. A
// sort click re-orders WITHIN a repository rather than scattering it.
const COLUMNS = [
  ["project", "Project"],
  ["repository", "Repository"],
  ["severity", "Severity"],
  ["title", "Bug"],
  ["category", "Category"],
  ["file", "File"],
  ["createdAt", "Last seen"],
  ["status", "Status"],
];

function when(d) {
  if (!d) return "—";
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return "—";
  const p = new Intl.DateTimeFormat("en-US", {
    day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: false,
  }).formatToParts(t).reduce((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}

// Status is rendered as a badge and nothing else — there is no control here.
function StatusBadge({ value }) {
  const [, label, cls] = STATUSES.find(([k]) => k === value) || [null, value || "—", STATUSES[3][2]];
  return <span className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[11.5px] font-semibold ${cls}`}>{label}</span>;
}

function SevBadge({ value }) {
  const label = (SEVERITIES.find(([k]) => k === value) || [null, value || "—"])[1];
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${
      SEV_CLASS[value] || SEV_CLASS.info}`}>{label}</span>
  );
}

function Pill({ on, dot, label, count, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
        on ? "border-ok/40 bg-ok/10 text-ok font-semibold" : "border-line2 bg-surface2 text-dim hover:text-ink"}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />}
      {label}
      {count != null && <span className="tabular-nums opacity-75">{count}</span>}
    </button>
  );
}

function Stat({ label, value, tone = "text-ink", last }) {
  return (
    <div className={`px-4 py-3 ${last ? "" : "border-b sm:border-b-0 sm:border-r border-line"}`}>
      <div className="text-[9.5px] font-bold tracking-[.1em] uppercase text-muted">{label}</div>
      <div className={`text-[21px] font-bold tracking-tight tabular-nums mt-0.5 ${tone}`}>{value.toLocaleString()}</div>
    </div>
  );
}

export default function BugHistory() {
  // Super admins choose which organisation they are looking at, exactly as on
  // Dashboard, Bugs and Reports. Without this the request carries no
  // ?organization, so the server falls back to their home organisation — which
  // is usually the empty admin one, and the page looked broken.
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();

  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);

  const [filters, setFilters] = useState({ project: "", repository: "", severity: "", status: "" });
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [sort, setSort] = useState("project");
  const [dir, setDir] = useState("asc");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [list, setList] = useState({ rows: [], total: 0, filtered: 0 });
  const [facets, setFacets] = useState({ severity: {}, status: {}, total: 0 });
  const [loading, setLoading] = useState(true);

  // The row being read. `origin` is the code context recovered from the scan
  // that raised it — fetched lazily, and only ever read.
  const [detail, setDetail] = useState(null);
  const [origin, setOrigin] = useState(null);

  useEffect(() => {
    if (!detail?._id) { setOrigin(null); return; }
    let alive = true;
    setOrigin(null);
    api.get(`/bugs/${detail._id}/origin`)
      .then((o) => { if (alive) setOrigin(o); })
      .catch(() => {});
    return () => { alive = false; };
  }, [detail?._id]);

  // Everything the caller may see, fetched once. Both endpoints are already
  // scoped to their organisation and their projects, so a member is never
  // offered — and never even learns the name of — a project they are not on.
  // Re-fetched when the organisation changes: the scope dropdown must offer the
  // projects of the organisation being viewed, not the previous one's.
  useEffect(() => {
    api.get("/projects" + qs({ organization: orgParam })).then((r) => setProjects(r || [])).catch(() => {});
    api.get("/repositories" + qs({ organization: orgParam }))
      .then((r) => setRepos(Array.isArray(r) ? r : r?.rows || []))
      .catch(() => setRepos([]));
    // A project chosen in another organisation means nothing here.
    setFilters((f) => (f.project || f.repository ? { ...f, project: "", repository: "" } : f));
  }, [orgParam]);

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); }, [filters, debouncedQ]);

  const query = useCallback(() => ({
    organization: orgParam,
    q: debouncedQ || undefined,
    project: filters.project || undefined,
    repository: filters.repository || undefined,
    severity: filters.severity || undefined,
    status: filters.status || undefined,
  }), [filters, debouncedQ, orgParam]);

  const load = useCallback(() => {
    setLoading(true);
    const p = query();
    return Promise.all([
      api.get("/bugs/history" + qs({ ...p, page, pageSize, sort, dir })),
      api.get("/bugs/facets" + qs(p)),
    ])
      .then(([rows, f]) => {
        setList({ rows: rows.rows || [], total: rows.total || 0, filtered: rows.filtered ?? 0 });
        setFacets(f || { severity: {}, status: {}, total: 0 });
      })
      .catch(() => { setList({ rows: [], total: 0, filtered: 0 }); })
      .finally(() => setLoading(false));
  }, [query, page, sort, dir]);
  useEffect(() => { load(); }, [load]);

  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: f[k] === v ? "" : v }));

  // ── the single scope control ───────────────────────────────────────────
  //
  // One question — "what am I looking at?" — with one answer. Two dropdowns let
  // you pick a project and then a repository from a different one, which is a
  // contradiction the server silently resolves. Here a repository can only be
  // chosen under the project that owns it.
  //
  // The value carries its own kind, "p:<id>" or "r:<id>", and is split back
  // into the two query parameters the endpoint already takes — so nothing about
  // the API or the scoping changes.
  const scopeValue = filters.repository ? `r:${filters.repository}` : filters.project ? `p:${filters.project}` : "";

  const setScope = (v) => {
    const [kind, id] = v.split(":");
    setFilters((f) => ({
      ...f,
      project: kind === "p" ? id : "",
      repository: kind === "r" ? id : "",
    }));
  };

  const n = (v) => (v || 0).toLocaleString();
  const scopeOptions = [
    { value: "", label: `All projects & repositories — ${n(facets.total)}` },
    ...projects.map((p) => {
      const mine = repos.filter((r) => String(r.project?._id || r.project) === String(p._id));
      return {
        // Two organisations can name a project the same thing, so in the
        // all-organisations view the group says which one it belongs to.
        label: showOrg && p.organization?.name ? `${p.organization.name} · ${p.name}` : p.name,
        options: [
          { value: `p:${p._id}`, label: `All of ${p.name} — ${n(facets.project?.[p._id])}` },
          // Repositories with no bugs are still listed: seeing a zero is more
          // use than wondering where the repository went.
          ...mine.map((r) => ({ value: `r:${r._id}`, label: `${r.name} — ${n(facets.repository?.[r._id])}` })),
        ],
      };
    }),
  ];

  const toggleSort = (key) => {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "createdAt" ? "desc" : "asc"); }
  };

  const colCount = COLUMNS.length + (showOrg ? 1 : 0) + 1; // + the "#" column
  const filtered = list.filtered;
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const start = filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filtered);
  let sPg = Math.max(1, page - 2);
  const ePg = Math.min(totalPages, sPg + 4);
  sPg = Math.max(1, ePg - 4);
  const pageNums = Array.from({ length: ePg - sPg + 1 }, (_, i) => sPg + i);
  const pgBtn = "w-9 h-9 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 disabled:hover:text-muted text-sm";

  const st = facets.status || {};

  return (
    <div>
      <PageHeader
        title="Bug History"
        subtitle="Every issue found across your projects, grouped by project and repository, with the status it holds today. Read-only."
      />

      <div className="card grid grid-cols-2 sm:grid-cols-5 mb-4 overflow-hidden">
        <Stat label="Total" value={facets.total || 0} />
        <Stat label="Open" value={st.open || 0} tone="text-warn" />
        <Stat label="In progress" value={st.in_progress || 0} tone="text-brand" />
        <Stat label="Resolved" value={st.resolved || 0} tone="text-ok" />
        <Stat label="Ignored" value={st.ignored || 0} tone="text-muted" last />
      </div>

      <Card className="mb-4" pad={false}>
        <div className="p-4 flex flex-wrap items-center gap-2.5">
          <span className="text-[9.5px] font-bold tracking-[.1em] uppercase text-muted w-14 shrink-0">Scope</span>
          {isSuper && (
            <Select value={org} onChange={setOrg} className="w-56" options={orgFilterOptions(organizations)} />
          )}
          <Select value={scopeValue} onChange={setScope} className="w-[22rem]" options={scopeOptions} />
          <div className="relative flex-1 min-w-[200px]">
            <Icon name="search" className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, file or category…" />
          </div>
        </div>

        <div className="px-4 pb-3 pt-3 border-t border-line flex flex-wrap items-center gap-2">
          <span className="text-[9.5px] font-bold tracking-[.1em] uppercase text-muted w-14 shrink-0">Severity</span>
          <Pill on={!filters.severity} label="All" count={facets.total || 0} onClick={() => setFilter("severity", "")} />
          {SEVERITIES.map(([key, label, , dot]) => (
            <Pill key={key} on={filters.severity === key} dot={dot} label={label}
              count={facets.severity?.[key] || 0} onClick={() => setFilter("severity", key)} />
          ))}
        </div>

        <div className="px-4 pb-4 pt-3 border-t border-line flex flex-wrap items-center gap-2">
          <span className="text-[9.5px] font-bold tracking-[.1em] uppercase text-muted w-14 shrink-0">Status</span>
          <Pill on={!filters.status} label="All" count={facets.total || 0} onClick={() => setFilter("status", "")} />
          {STATUSES.map(([key, label]) => (
            <Pill key={key} on={filters.status === key} label={label}
              count={st[key] || 0} onClick={() => setFilter("status", key)} />
          ))}
        </div>
      </Card>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[1000px]">
            <thead>
              <tr className="bg-surface2">
                {/* Position on the page, not a property of the issue — so it is
                    not sortable and does not travel to the server. */}
                <th className="text-left text-[9.5px] font-bold uppercase tracking-wider text-muted px-4 py-3 w-12">
                  #
                </th>
                {showOrg && (
                  <th className="text-left text-[9.5px] font-bold uppercase tracking-wider text-muted px-4 py-3 whitespace-nowrap">
                    Organization
                  </th>
                )}
                {COLUMNS.map(([key, label]) => (
                  <th key={key} onClick={() => toggleSort(key)}
                    className={`text-left text-[9.5px] font-bold uppercase tracking-wider px-4 py-3 whitespace-nowrap cursor-pointer select-none ${
                      sort === key ? "text-ink" : "text-muted hover:text-dim"}`}>
                    {label}
                    <span className={`ml-1 ${sort === key ? "text-brand" : "text-line2"}`}>
                      {sort === key ? (dir === "asc" ? "▲" : "▼") : "⇅"}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={colCount} className="px-4 py-12 text-center"><Spinner /></td></tr>
              ) : list.rows.length === 0 ? (
                <tr><td colSpan={colCount} className="px-4 py-12 text-center text-muted text-sm">
                  No bugs match these filters.
                </td></tr>
              ) : (
                list.rows.map((b, i) => (
                  <tr key={b._id} onClick={() => setDetail(b)}
                    className="border-t border-line cursor-pointer hover:bg-surface2/60">
                    {/* Continues across pages: row 1 of page 2 is 26, not 1. */}
                    <td className="px-4 py-3 text-muted tabular-nums whitespace-nowrap">
                      {(page - 1) * pageSize + i + 1}
                    </td>
                    {showOrg && (
                      <td className="px-4 py-3 text-dim whitespace-nowrap">{b.organization?.name || "—"}</td>
                    )}
                    <td className="px-4 py-3 text-dim whitespace-nowrap">{b.project?.name || "—"}</td>
                    <td className="px-4 py-3 text-dim whitespace-nowrap">{b.repository?.name || "—"}</td>
                    <td className="px-4 py-3"><SevBadge value={b.severity} /></td>
                    <td className="px-4 py-3 text-ink">{b.title}</td>
                    <td className="px-4 py-3 text-dim">{b.category || "—"}</td>
                    <td className="px-4 py-3 font-mono text-[11.5px] text-dim whitespace-nowrap">
                      {b.file ? `${b.file}${b.line ? `:${b.line}` : ""}` : "—"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-mono text-[11.5px] text-dim">{when(b.lastSeen || b.createdAt)}</span>
                      {/* How often this same issue has come back. One scan is
                          unremarkable; twenty means it keeps being found. */}
                      {b.occurrences > 1 && (
                        <span className="ml-2 inline-flex items-center rounded-md border border-line2 bg-surface2
                                         px-1.5 py-0.5 text-[10.5px] text-muted tabular-nums"
                          title={`Found in ${b.occurrences} scans · first seen ${when(b.firstSeen)}`}>
                          ×{b.occurrences}
                        </span>
                      )}
                    </td>
                    {/* A label, never a control. */}
                    <td className="px-4 py-3"><StatusBadge value={b.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-line">
          <span className="text-xs text-muted">
            {filtered === 0 ? "No results" : `Showing ${start.toLocaleString()}–${end.toLocaleString()} of ${filtered.toLocaleString()}`}
          </span>
          <div className="flex gap-1.5">
            <button className={pgBtn} onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>‹</button>
            {pageNums.map((n) => (
              <button key={n} onClick={() => setPage(n)}
                className={`w-9 h-9 grid place-items-center rounded-lg border text-sm ${
                  n === page ? "border-brand bg-brand text-white font-semibold" : "border-line text-muted hover:text-ink"}`}>
                {n}
              </button>
            ))}
            <button className={pgBtn} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>›</button>
          </div>
        </div>
      </div>

      {detail && (() => {
        const idx = list.rows.findIndex((r) => r._id === detail._id);
        const go = (i) => { if (i >= 0 && i < list.rows.length) setDetail(list.rows[i]); };
        return (
          <FindingModal
            // No onStatus is passed at all — with readOnly there is nothing to
            // call it, and leaving it out means an accidental control could not
            // change anything even if one appeared.
            readOnly
            finding={{
              patternId: detail.patternId || origin?.patternId || "",
              patternName: ruleName(detail),
              category: detail.category,
              severity: SEV_BUCKET[detail.severity] || "info",
              level: detail.severity,
              file: detail.file,
              line: detail.line,
              match: detail.evidence,
              context: origin?.context || detail.evidence || "",
              snippet: origin?.snippet || null,
            }}
            scan={{ repository: detail.repository, project: detail.project, createdAt: detail.lastSeen || detail.createdAt }}
            index={idx < 0 ? 0 : idx}
            total={list.rows.length || 1}
            onPrev={() => go(idx - 1)}
            onNext={() => go(idx + 1)}
            onClose={() => setDetail(null)}
            recordSections={[
              { title: "Issue", rows: [
                ["Status", <StatusBadge value={detail.status} />],
                ["Severity", detail.severity],
                ["Category", detail.category || "—"],
                ["Times found", detail.occurrences > 1
                  ? `${detail.occurrences} scans` : "1 scan"],
                ["First seen", when(detail.firstSeen)],
                ["Last seen", when(detail.lastSeen || detail.createdAt)],
                ["File", <span className="font-mono text-[11.5px] break-all">{detail.file}:{detail.line}</span>, true],
                ["Evidence", <span className="font-mono text-[11.5px] break-all">{detail.evidence || "—"}</span>, true],
              ] },
              { title: "Origin", rows: [
                ["Repository", detail.repository?.name || "—"],
                ["Project", detail.project?.name || "—"],
                ["Rule", ruleName(detail)],
              ] },
            ]}
          />
        );
      })()}

      <p className="text-[11.5px] text-muted mt-3 leading-relaxed">
        One row per issue: a problem found by twenty scans is one line marked <b className="text-ink font-semibold">×20</b>,
        not twenty lines. Status is shown, not set — no status control, no selection, no bulk action. You see only
        your own organisation, and only the projects you own or belong to.
      </p>
    </div>
  );
}
