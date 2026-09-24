import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, qs } from "../api.js";
import { PageHeader, Select, Spinner, EmptyState, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import StatusPill from "../components/StatusPill.jsx";
import FindingModal from "../components/FindingModal.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { LEVEL } from "../lib/severity.jsx";

// Similar Bugs Groups (route /issue-groups; the page was named "Issue Groups"
// until renamed on request) — findings grouped so a whole group can be marked Resolved,
// Ignored or set back to Open in one action. Two scopes:
//
//   • All repositories — one row per repository with the group stats of its
//     latest completed scan (GET /api/issue-groups/repositories, paginated by
//     repository). A row expands into that repository's groups.
//   • One repository — the groups of one repository's scan
//     (GET /api/issue-groups, paginated by group). Scan Detail links here with
//     ?repository=&scan= so the page opens on the scan being read.
//
// Everything is server-side: members of an expanded group come from
// GET /api/issue-groups/members, and a group action goes to POST
// /api/issue-groups/status — the same suppressFinding Scan Detail applies per
// finding, so fingerprints, bug sync and the effect on future scans are
// identical. The client never needs every member of a group, which is what
// keeps a 300-finding group as cheap to act on as a 3-finding one.

// The same chips, in the same order, as Scan Detail's status row — and they
// count FINDINGS exactly as that row does, so the two pages agree for a scan.
// A chip lists the groups that CONTAIN such findings; a group whose members
// differ still shows "Partly" on its own row.
const STATUS_CHIPS = [
  { key: "open", label: "Open", tint: "bg-brand/15 text-brand" },
  { key: "resolved", label: "Resolved", tint: "bg-ok/15 text-ok" },
  { key: "ignored", label: "Ignored", tint: "bg-surface2 text-dim" },
  { key: "skipped", label: "Skipped", tint: "bg-warn/15 text-warn" },
  // Features the scan found in the repository. Set by the scan, not by a user.
  { key: "implemented", label: "Implemented", tint: "bg-ok/15 text-ok" },
];
const STATUS_LABEL = { open: "Open", partly: "Partly", resolved: "Resolved", ignored: "Ignored", implemented: "Implemented" };
const BAR = { open: "bg-brand", resolved: "bg-ok", ignored: "bg-muted", implemented: "bg-ok" };
const VERB = { open: "Reopen", resolved: "Mark Resolved", ignored: "Ignore" };
// Bug severities (the Bug model's enum), most serious first, in the tones the
// Bugs page uses.
const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"];
const SEVERITY_TINT = { critical: "bg-danger/15 text-danger", high: "bg-danger/15 text-danger", medium: "bg-warn/15 text-warn", low: "bg-surface2 text-dim", info: "bg-surface2 text-dim" };
const PAGE = 10; // nested tables page at ten, as the members endpoint defaults to
// The Sort box: one control, two independent choices — how the PROJECT
// headings are ordered, and how the repositories INSIDE each project are
// ordered — grouped in its menu the way the scope dropdown is. The repository
// table's column headers set the repositories choice, so the box always shows
// what the table is doing (an order a header toggle produces that is not
// listed — Name Z–A, say — is added to the box on the fly rather than leaving
// it blank).
const PROJECT_ORDERS = [
  { value: "name:asc", label: "Name — A to Z" },
  { value: "open:desc", label: "Open bugs — most first" },
  { value: "bugs:desc", label: "Tracked bugs — most first" },
  { value: "findings:desc", label: "Bugs — most first" },
  { value: "lastScan:desc", label: "Last scan — newest first" },
];
const REPO_ORDERS = [
  { value: "name:asc", label: "Name — A to Z" },
  { value: "open:desc", label: "Open bugs — most first" },
  { value: "bugs:desc", label: "Tracked bugs — most first" },
  { value: "groups:desc", label: "Groups — most first" },
  { value: "lastScan:desc", label: "Last scan — newest first" },
];
const ORDER_NAMES = { name: "Name", open: "Open bugs", bugs: "Tracked bugs", groups: "Groups", skipped: "Skipped", implemented: "Common Features", lastScan: "Last scan", findings: "Bugs" };
const sortValue = (s) => (s ? `${s.key}:${s.dir}` : "");
const parseSort = (v) => { const [key, dir] = String(v).split(":"); return { key, dir: dir === "asc" ? "asc" : "desc" }; };
const orderOptions = (list, current) => {
  const v = sortValue(current);
  if (!v || list.some((o) => o.value === v)) return list;
  return [...list, { value: v, label: `${ORDER_NAMES[current.key] || current.key} — ${current.dir === "asc" ? "ascending" : "descending"}` }];
};
// The same orders, applied on the client to the scope dropdown (the rows
// carry everything the keys need), so the dropdown and the table always read
// alike. Repositories without a scan sort last on a numeric key.
const repoValue = (r, key) => (key === "name" ? r.name.toLowerCase()
  : key === "lastScan" ? (r.scan ? new Date(r.scan.finishedAt).getTime() : -1)
  : key === "bugs" ? (r.bugs ? r.bugs.total : -1)
  : r.stats ? r.stats[key] ?? -1 : -1);
const orderRepos = (list, { key, dir }) => list.slice().sort((a, b) => {
  const x = repoValue(a, key), y = repoValue(b, key);
  if (x !== y) return (x > y ? 1 : -1) * (dir === "asc" ? 1 : -1);
  return a.name.localeCompare(b.name);
});
// A project's figure is the total of its repositories (newest scan for
// lastScan); the unassigned group always sorts last by name.
const projectValue = (g, key) => (key === "name" ? (g.id === "" ? "\uffff" : g.name.toLowerCase())
  : key === "lastScan" ? Math.max(-1, ...g.repos.map((r) => repoValue(r, "lastScan")))
  : g.repos.reduce((a, r) => a + Math.max(0, repoValue(r, key === "findings" ? "findings" : key)), 0));
const orderProjects = (groups, { key, dir }) => groups.slice().sort((a, b) => {
  const x = projectValue(a, key), y = projectValue(b, key);
  if (x !== y) return (x > y ? 1 : -1) * (dir === "asc" ? 1 : -1);
  return projectValue(a, "name") < projectValue(b, "name") ? -1 : 1;
});

// ---- Shared chip styling — the same as the Scan Detail facet rows ----
const facetLabel = "text-[10px] uppercase tracking-wider text-muted font-bold w-[58px] shrink-0";
const allCls = (active) =>
  `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border transition select-none ${active ? "bg-brand text-white border-brand shadow-sm shadow-brand/20" : "border-line text-dim hover:text-ink hover:border-line2"}`;
const dotCls = (tint, active, disabled = false) =>
  `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition select-none ring-1 ${tint} ${disabled ? "opacity-35 cursor-not-allowed ring-transparent" : active ? "ring-current shadow-sm" : "ring-transparent opacity-85 hover:opacity-100"}`;
const num = (n, active) => <span className={`tabular-nums ${active ? "opacity-90" : "opacity-55"}`}>{(n || 0).toLocaleString()}</span>;
const pagerBtn = "px-2 py-1 rounded-lg border border-line text-dim hover:text-ink disabled:opacity-40 disabled:hover:text-dim";

// The Sort box — a button whose menu holds two groups with a tick each.
function SortBox({ projectOrder, repoOrder, onProject, onRepo }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("click", onDoc); document.removeEventListener("keydown", onEsc); };
  }, [open]);
  const labelOf = (list, current) => orderOptions(list, current).find((o) => o.value === sortValue(current))?.label || "";
  const group = (title, hint, list, current, onPick) => (
    <div className="py-1">
      <div className="px-2.5 pt-1.5 pb-1">
        <div className="text-[12.5px] font-bold text-ink">{title}</div>
        <div className="text-[11px] text-muted">{hint}</div>
      </div>
      {orderOptions(list, current).map((o) => {
        const on = o.value === sortValue(current);
        return (
          <button key={o.value} type="button" role="option" aria-selected={on}
            onClick={() => { onPick(parseSort(o.value)); setOpen(false); }}
            className={`w-full flex items-center justify-between gap-3 pl-6 pr-2.5 py-1.5 rounded-lg text-[13px] text-left ${on ? "bg-brand/12 text-ink" : "text-dim hover:bg-surface2 hover:text-ink"}`}>
            {o.label}{on && <Icon name="check" className="w-3.5 h-3.5 text-brand shrink-0" />}
          </button>
        );
      })}
    </div>
  );
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}
        className={`inline-flex items-center justify-between gap-3 min-w-[330px] px-3 py-2 rounded-lg border bg-surface text-[13px] text-ink transition ${open ? "border-brand ring-2 ring-brand/20" : "border-line hover:border-line2"}`}>
        <span className="truncate">
          <b className="font-semibold">Projects:</b> {labelOf(PROJECT_ORDERS, projectOrder)}
          <span className="text-muted mx-1.5">·</span>
          <b className="font-semibold">Repos:</b> {labelOf(REPO_ORDERS, repoOrder)}
        </span>
        <Icon name="chevronDown" className={`w-3.5 h-3.5 text-muted shrink-0 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="menu-pop absolute left-0 z-30 mt-1.5 min-w-[330px]" role="listbox">
          {group("Projects", "the order of the project headings", PROJECT_ORDERS, projectOrder, onProject)}
          <div className="h-px bg-line my-1" />
          {group("Repositories", "the order inside each project", REPO_ORDERS, repoOrder, onRepo)}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone = "text-ink", last }) {
  return (
    <div className={`px-4 py-3 ${last ? "" : "border-b sm:border-b-0 sm:border-r border-line"}`}>
      <div className="text-[9.5px] font-bold tracking-[.1em] uppercase text-muted">{label}</div>
      <div className={`text-[21px] font-bold tracking-tight tabular-nums mt-0.5 ${tone}`}>{(value || 0).toLocaleString()}</div>
      {sub && <div className="text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

// Which section heading a group belongs under: its severity, or Common
// Features. A feature is not a severity, so it never shares a heading with one.
const headKey = (g) => (g.feature ? "feature" : g.level);

function LevelTag({ level, title }) {
  const l = LEVEL[level] || LEVEL.minor;
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${l.cls}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" />{l.label}
    </span>
  );
}

function Breakdown({ counts, total, width = "w-32" }) {
  const held = Object.entries(counts || {}).filter(([, n]) => n > 0);
  return (
    <div>
      <div className={`flex h-2 ${width} rounded-full overflow-hidden bg-line2`}>
        {held.map(([k, n]) => <span key={k} className={`h-full ${BAR[k]}`} style={{ width: `${(n / (total || 1)) * 100}%` }} />)}
      </div>
      <div className="text-[11px] text-muted mt-1 whitespace-nowrap">
        {held.map(([k, n], i) => <span key={k}>{i > 0 && " · "}<b className="text-dim font-medium">{n.toLocaleString()}</b> {STATUS_LABEL[k].toLowerCase()}</span>)}
      </div>
    </div>
  );
}

function StatusCell({ group, onChange }) {
  if (group.status === "implemented") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ok" title="Found in the repository by this scan. Set by the scan, not editable.">
        <Icon name="check" className="w-3.5 h-3.5" /> Implemented
      </span>
    );
  }
  // stopPropagation: changing a status from the pill must not also toggle the row.
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <StatusPill value={group.status} options={group.status === "partly" ? ["partly", "open", "resolved", "ignored"] : ["open", "resolved", "ignored"]}
        onChange={(s) => s !== "partly" && onChange(s)} />
      {group.feature && <div className="text-[10.5px] text-muted mt-1">Resets to Open on the next scan while still missing</div>}
    </div>
  );
}

// The findings inside one expanded group — its own small server-side pager.
// A member's status is changed through the existing suppressions endpoint,
// exactly as a row on Scan Detail is; the rows above are then refetched so the
// group's breakdown and status follow.
// `ownerOrg` is the repository's organisation, sent only by a super admin so a
// write lands in that tenant rather than in their cross-tenant bypass; a member
// sends nothing and is scoped by their membership (Scan Detail's `ownerOrg`).
function GroupMembers({ group, repository, scanId, groupBy, orgParam, ownerOrg, onChanged }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  // The bug open in the finding modal, as an index into this page's rows;
  // -1 when closed. Clicking a row opens it — the same FindingModal Scan
  // Detail opens, fed with the member (the members endpoint sends the
  // finding's snippet, context, column and severity, plus a scan summary).
  const [openIdx, setOpenIdx] = useState(-1);
  // Set when ‹ › steps off this page: the page turns and, once its rows are
  // in, the modal continues on the first ("first") or last ("last") of them,
  // so the table and the modal stay together.
  const pendingOpen = useRef(null);

  const load = useCallback(() => {
    api.get("/issue-groups/members" + qs({ repository, scan: scanId || undefined, groupBy, key: group.key, page, pageSize: PAGE, organization: orgParam }))
      .then((d) => {
        setData(d);
        if (pendingOpen.current) {
          setOpenIdx(pendingOpen.current === "last" ? Math.max(0, (d.rows || []).length - 1) : 0);
          pendingOpen.current = null;
        }
      })
      .catch(() => setData({ rows: [], total: 0 }));
  }, [repository, scanId, groupBy, group.key, page, orgParam]);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (m, status) => {
    try {
      await api.post("/suppressions" + qs({ organization: ownerOrg }), {
        repository, status,
        items: [{ category: m.category, file: m.file, line: m.line, match: m.match, patternId: m.patternId }],
      });
      toast.success(`1 bug marked ${STATUS_LABEL[status]}.`, status === "open" ? undefined : "Skipped in future scans.");
      load();
      onChanged?.();
    } catch (e) { toast.error("Update failed", e.message); }
  };

  if (!data) return <div className="py-4 text-center"><Spinner /></div>;
  const totalPages = Math.max(1, Math.ceil((data.total || 0) / PAGE));
  const open = openIdx >= 0 ? data.rows[openIdx] : null;
  const atFirst = page === 1 && openIdx === 0;
  const atLast = page >= totalPages && openIdx === data.rows.length - 1;
  const prevBug = () => {
    if (atFirst) return;
    if (openIdx > 0) setOpenIdx(openIdx - 1);
    else { pendingOpen.current = "last"; setPage((p) => p - 1); }
  };
  const nextBug = () => {
    if (atLast) return;
    if (openIdx < data.rows.length - 1) setOpenIdx(openIdx + 1);
    else { pendingOpen.current = "first"; setPage((p) => p + 1); }
  };
  return (
    <div className="pl-2">
      <div className="flex items-center justify-between gap-3 text-xs text-dim mb-2">
        <span><b className="text-ink">{(data.total || 0).toLocaleString()}</b> bug{(data.total || 0) === 1 ? "" : "s"} in “{group.name}”{group.feature ? "" : ` across ${group.files.toLocaleString()} file${group.files === 1 ? "" : "s"}`}<span className="text-muted"> · click a bug to open it</span></span>
        <span>Change one member and the group becomes <b className="text-warn">Partly</b>; the group control brings them back together.</span>
      </div>
      <div className="rounded-xl border border-line overflow-hidden bg-surface">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="bg-surface2 text-[10px] uppercase tracking-wider text-muted">
              <th className="text-left px-3 py-2 font-bold">{group.feature ? "Feature" : "File"}</th>
              <th className="text-left px-3 py-2 font-bold w-16">Line</th>
              <th className="text-left px-3 py-2 font-bold">Match</th>
              <th className="text-left px-3 py-2 font-bold w-44">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((m, i) => (
              // The row opens the bug (click, or Enter on the focused row); the
              // Status cell is its own control and keeps the click. The open
              // row stays tinted while the modal is up.
              <tr key={i} tabIndex={0} onClick={() => setOpenIdx(i)} onKeyDown={(e) => { if (e.key === "Enter") setOpenIdx(i); }}
                className={`border-t border-line cursor-pointer transition-colors hover:bg-brand/10 focus:outline-none focus-visible:bg-brand/10 ${openIdx === i ? "bg-brand/10" : ""}`}>
                <td className={`px-3 py-1.5 font-mono text-xs break-all ${openIdx === i ? "text-ink" : "text-muted"}`}>{m.feature ? m.patternName : m.file}</td>
                <td className="px-3 py-1.5 tabular-nums">{m.feature ? "—" : m.line}</td>
                <td className="px-3 py-1.5 font-mono text-xs text-muted break-all">
                  {m.feature ? <>{m.match}{m.marker && <span className="ml-2 opacity-70">{m.marker}</span>}</> : m.match}
                </td>
                <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  {m.status === "implemented" ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ok"><Icon name="check" className="w-3.5 h-3.5" /> Implemented</span>
                  ) : (
                    <StatusPill value={m.status} options={["open", "resolved", "ignored"]} suppressed={m.status !== "open" && !m.feature} onChange={(s) => setStatus(m, s)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-3 py-2 border-t border-line text-xs text-muted">
            <span>Page {page} of {totalPages}</span>
            <span className="flex gap-1.5">
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} className={pagerBtn}>Previous</button>
              <button disabled={page === totalPages} onClick={() => setPage((p) => p + 1)} className={pagerBtn}>Next</button>
            </span>
          </div>
        )}
      </div>
      {open && (
        <FindingModal
          finding={open}
          scan={data.scan}
          organization={ownerOrg}
          supStatus={open.status === "resolved" || open.status === "ignored" ? open.status : null}
          occurrences={group.findings}
          index={(page - 1) * PAGE + openIdx}
          total={data.total || 0}
          onPrev={prevBug}
          onNext={nextBug}
          onStatus={(s) => setStatus(open, s)}
          // An Implemented feature was decided by the code; nothing here overrides it.
          readOnly={open.status === "implemented"}
          onClose={() => setOpenIdx(-1)}
        />
      )}
    </div>
  );
}

// The groups of one repository, nested under its row in the All-repositories
// view. Paginated by the server ten at a time, with a bulk bar for the ticked
// groups of THIS repository only — a suppression belongs to one repository, so
// an action never mixes two.
//
// There is deliberately no Group (name) column here — on request. The name
// still appears where an action needs it: in the expanded findings panel and
// in the confirmation before a status change; the severity tag carries it as a
// tooltip.
function RepoGroups({ repo, groupBy, levelFilter, statusFilter, orgParam, version, applyStatus, onChanged, sort, onSortChange }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [expanded, setExpanded] = useState(new Set());

  useEffect(() => { setPage(1); setSelected(new Set()); }, [groupBy, levelFilter, statusFilter, sort.key, sort.dir]);
  useEffect(() => {
    let alive = true;
    api.get("/issue-groups" + qs({
      repository: repo._id, groupBy, level: levelFilter || undefined, status: statusFilter || undefined,
      // The page's groups sort (Sort box or a header). Severity-wise by default:
      // Critical first, then Security Risk, Major, Minor; ties by findings
      // (desc) then name, so a page reads as sections.
      page, pageSize: PAGE, sort: sort.key, dir: sort.dir, organization: orgParam,
    }))
      .then((r) => { if (alive) setData(r); })
      .catch(() => { if (alive) setData({ rows: [], total: 0, filtered: 0 }); });
    return () => { alive = false; };
  }, [repo._id, groupBy, levelFilter, statusFilter, page, orgParam, version, sort.key, sort.dir]);

  if (!data) return <div className="py-4 text-center"><Spinner /></div>;
  const rows = data.rows || [];
  const totalPages = Math.max(1, Math.ceil((data.filtered || 0) / PAGE));
  const picked = rows.filter((g) => selected.has(g.key));
  const pickedFindings = picked.reduce((a, g) => a + g.findings - (g.counts?.implemented || 0), 0);
  const toggle = (key) => setSelected((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const toggleOpen = (key) => setExpanded((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const act = (groups, status) => applyStatus(repo, groups, status, () => setSelected(new Set()));

  return (
    <div className="rounded-xl border border-line overflow-hidden bg-surface">
      <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-line bg-surface2 text-xs text-dim">
        <span><b className="text-ink">{repo.name}</b> · {(data.stats?.groups || 0).toLocaleString()} groups{data.scan?.finishedAt ? ` · latest scan ${new Date(data.scan.finishedAt).toLocaleString()}` : ""}</span>
        <span>Tick groups to act on several at once</span>
      </div>
      {picked.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-line bg-brand/8 text-xs">
          <span><b>{picked.length}</b> group{picked.length === 1 ? "" : "s"} · <b>{pickedFindings.toLocaleString()}</b> bug{pickedFindings === 1 ? "" : "s"} selected in {repo.name}</span>
          <span className="flex gap-1.5">
            <button onClick={() => act(picked, "resolved")} className="px-2.5 py-1 rounded-lg bg-ok/12 border border-ok/40 text-ok inline-flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Mark Resolved</button>
            <button onClick={() => act(picked, "ignored")} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim inline-flex items-center gap-1.5"><Icon name="x" className="w-3.5 h-3.5" /> Mark Ignored</button>
            <button onClick={() => act(picked, "open")} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim">Reopen</button>
            <button onClick={() => setSelected(new Set())} className="px-2.5 py-1 rounded-lg border border-line text-muted">Clear</button>
          </span>
        </div>
      )}
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="bg-surface2 text-[10px] uppercase tracking-wider text-muted">
            <th className="w-9 px-3 py-2"><input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4 align-middle" aria-label="Select every group on this page"
              checked={rows.length > 0 && picked.length === rows.length} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((g) => g.key)) : new Set())} /></th>
            <th className="w-8 px-1 py-2" />
            <SortTh k="level" sort={sort} onChange={onSortChange}>Severity</SortTh>
            <SortTh k="files" sort={sort} onChange={onSortChange}>Files</SortTh>
            <SortTh k="findings" sort={sort} onChange={onSortChange} title="Sort by bug count">Breakdown</SortTh>
            <SortTh k="status" sort={sort} onChange={onSortChange} className="w-52">Status</SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={6} className="px-3 py-6 text-center text-muted text-sm">No groups match this selection.</td></tr>
          )}
          {rows.map((g, i) => (
            <Fragment key={g.key}>
              {/* A heading wherever the severity changes, so the page reads as
                  Critical / Security Risk / Major / Minor sections. There is no
                  per-group Findings column here — on request — so the heading
                  carries the level's totals instead: its groups and its findings,
                  from the server's facets (the whole repository under the current
                  status chip, not just this page). */}
              {/* Feature groups head their own section rather than appearing
                  under Major and Minor, so the heading key is the level OR
                  "feature" — and its totals come from the feature facets. */}
              {sort.key === "level" && (i === 0 || headKey(rows[i - 1]) !== headKey(g)) && (() => {
                const feat = !!g.feature;
                const tint = feat ? "text-brand" : (LEVEL[g.level] || LEVEL.minor).cls.split(" ").find((c) => c.startsWith("text-")) || "";
                const label = feat ? "Common Features" : (LEVEL[g.level] || LEVEL.minor).label;
                const nGroups = feat ? data.facets?.featureGroups : data.facets?.levelGroups?.[g.level];
                const nBugs = feat ? (data.facets?.feature || 0) : (data.facets?.level?.[g.level] || 0);
                return (
                  <tr className="border-t border-line">
                    <td colSpan={6} className="px-3 py-1.5 bg-surface2/60 text-[10px] uppercase tracking-wider font-bold text-muted">
                      <span className={`inline-flex items-center gap-1.5 ${tint}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />{label}
                      </span>
                      {nGroups != null && (
                        <span className="ml-2 opacity-70 normal-case tracking-normal">
                          {nGroups.toLocaleString()} group{nGroups === 1 ? "" : "s"}
                          {" · "}<b className="text-ink font-semibold">{nBugs.toLocaleString()}</b> bug{nBugs === 1 ? "" : "s"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })()}
              <GroupRow g={g} open={expanded.has(g.key)} checked={selected.has(g.key)}
                onToggle={() => toggle(g.key)} onOpen={() => toggleOpen(g.key)} onStatus={(s) => act([g], s)}>
                <GroupMembers group={g} repository={repo._id} scanId="" groupBy={groupBy} orgParam={orgParam} ownerOrg={repo.ownerOrg} onChanged={onChanged} />
              </GroupRow>
            </Fragment>
          ))}
        </tbody>
      </table>
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-3 py-2 border-t border-line text-xs text-muted">
          <span>Page {page} of {totalPages} · {(data.filtered || 0).toLocaleString()} groups</span>
          <span className="flex gap-1.5">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} className={pagerBtn}>Previous</button>
            <button disabled={page === totalPages} onClick={() => setPage((p) => p + 1)} className={pagerBtn}>Next</button>
          </span>
        </div>
      )}
    </div>
  );
}

// A clickable header for the nested table, in the DataTable convention: ⇅ when
// inactive, the direction arrow when active; a second click flips it.
function SortTh({ k, sort, onChange, children, className = "", title }) {
  const active = sort.key === k;
  return (
    <th className={`text-left px-3 py-2 font-bold select-none cursor-pointer hover:text-ink ${active ? "text-brand" : ""} ${className}`} title={title}
      onClick={() => onChange(active ? { key: k, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "name" || k === "status" ? "asc" : "desc" })}>
      {children}<span className={`ml-1 text-[10px] ${active ? "" : "opacity-40"}`}>{active ? (sort.dir === "asc" ? "↑" : "↓") : "⇅"}</span>
    </th>
  );
}

function GroupRow({ g, open, checked, onToggle, onOpen, onStatus, children }) {
  return (
    <>
      <tr className="border-t border-line">
        <td className="px-3 py-2"><input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4 align-middle" checked={checked} onChange={onToggle} aria-label={`Select ${g.name}`} /></td>
        <td className="px-1 py-2">
          <button onClick={onOpen} title={open ? "Hide bugs" : `Show the bugs in “${g.name}”`} aria-label={open ? "Hide bugs" : "Show bugs"}
            className="w-6 h-6 grid place-items-center rounded-md text-muted hover:text-ink hover:bg-surface2">
            <Icon name="chevronDown" className={`w-3.5 h-3.5 transition ${open ? "" : "-rotate-90"}`} />
          </button>
        </td>
        {/* A feature group is not a severity, and the heading above already
            says Common Features — so one tag, not a severity plus a badge. */}
        <td className="px-3 py-2">{g.feature
          ? <span title={g.name} className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand/15 text-brand"><span className="w-1.5 h-1.5 rounded-full bg-current" />Common Feature</span>
          : <LevelTag level={g.level} title={g.name} />}</td>
        <td className="px-3 py-2 tabular-nums">{g.feature ? <span className="text-muted">—</span> : g.files.toLocaleString()}</td>
        <td className="px-3 py-2"><Breakdown counts={g.counts} total={g.findings} width="w-28" /></td>
        <td className="px-3 py-2"><StatusCell group={g} onChange={onStatus} /></td>
      </tr>
      {open && <tr className="border-t border-line"><td colSpan={6} className="px-3 py-3 bg-bg">{children}</td></tr>}
    </>
  );
}

export default function IssueGroups() {
  const toast = useToast();
  const confirm = useConfirm();
  const [search] = useSearchParams();
  // Super admins choose which organisation they are looking at, exactly as on
  // Bug History; tenants never see the control.
  const { isSuper, organizations, org, setOrg, orgParam } = useOrgFilter();

  // ONE scope control, as on Bug History: "" = every repository, "p:<id>" =
  // one project's repositories, "r:<id>" = one repository's groups. Scan
  // Detail links here with ?repository=&scan= so the page opens on the scan
  // the user was reading; Reports links with ?project= (and a tile's
  // ?status= / ?level=) so a project's report opens on that project's
  // repositories only; from the sidebar it opens on every repository.
  const [scopeValue, setScopeValue] = useState(search.get("repository") ? `r:${search.get("repository")}` : search.get("project") ? `p:${search.get("project")}` : "");
  const scope = scopeValue.startsWith("r:") ? "one" : "all";
  const repository = scope === "one" ? scopeValue.slice(2) : "";
  const project = scopeValue.startsWith("p:") ? scopeValue.slice(2) : "";
  const [scanId, setScanId] = useState(search.get("scan") || "");
  // Every repository the caller may see, with its project and latest-scan
  // bugs, for the scope dropdown's groups and counts.
  const [scopeRepos, setScopeRepos] = useState(null);
  // Groups are always formed by rule. The page used to offer "Rule + match"
  // and "File" as well; the switch was removed on request. The server still
  // accepts every mode (`groupBy` on each endpoint), so this is the one place
  // to change if a mode is ever wanted back.
  const groupBy = "rule";
  // Sort state shared by the Sort boxes and every table's headers.
  // Newest scan first by default, for the project headings and the rows inside
  // each project alike (it was name A-Z; changed on request). The Sort box and
  // the column headers still offer every other order.
  const [projectOrder, setProjectOrder] = useState({ key: "lastScan", dir: "desc" }); // the project headings
  const [repoOrder, setRepoOrder] = useState({ key: "lastScan", dir: "desc" }); // inside each project
  const [groupSort, setGroupSort] = useState({ key: "level", dir: "desc" }); // set by the groups tables' headers
  // The chips, pre-set from the URL when Reports linked here from a tile.
  const [levelFilter, setLevelFilter] = useState(Object.keys(LEVEL).includes(search.get("level")) ? search.get("level") : null);
  const [statusFilter, setStatusFilter] = useState(STATUS_CHIPS.some((s) => s.key === search.get("status")) ? search.get("status") : null);
  const [featureFilter, setFeatureFilter] = useState(false);
  const [version, setVersion] = useState(0); // bump → refetch the current page in place
  const [meta, setMeta] = useState({}); // scan / stats / facets / totals from the last list response
  // Every group row the single-repository table has fetched, by key. Its bulk
  // bar only hands back keys, and a user can only select rows they have seen,
  // so this is enough to name the groups and count their findings.
  const seen = useRef(new Map());

  // The repositories endpoint computes every repository in scope (it has to,
  // to sort by a computed number) and sends that list back as `scope` with
  // every page of the table — so in the all-repositories view opening the
  // page is one request, and the dropdown's counts follow every status
  // change. Only the single-repository view, which has no table, asks for
  // the list on its own (a one-row page: the list rides along whatever the
  // page size).
  useEffect(() => { setScopeRepos(null); }, [orgParam]);
  useEffect(() => {
    if (scope !== "one" || scopeRepos) return;
    let alive = true;
    api.get("/issue-groups/repositories" + qs({ pageSize: 1, organization: orgParam }))
      .then((r) => { if (alive) setScopeRepos(r.scope || []); })
      .catch(() => { if (alive) setScopeRepos([]); });
    return () => { alive = false; };
  }, [scope, scopeRepos, orgParam]);
  // A repository or project chosen in another organisation means nothing
  // here (nor does a project with no repositories): back to every repository.
  useEffect(() => {
    if (!scopeRepos || (!repository && !project)) return;
    const known = repository ? scopeRepos.some((r) => String(r._id) === repository) : scopeRepos.some((r) => String(r.project?._id) === project);
    if (!known) { setScopeValue(""); setScanId(""); setMeta({}); }
  }, [scopeRepos]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickScope = (v) => { setScopeValue(v); setScanId(""); setLevelFilter(null); setStatusFilter(null); setFeatureFilter(false); setMeta({}); };

  // Dropdown: every project as a group, with "All of <project>" and each of its
  // repositories; counts are each repository's bugs from its latest scan — the
  // same number as its row — summed per project. Repositories with no scan
  // stay listed at 0, as on Bug History.
  const bugsOf = (r) => r.stats?.findings || 0;
  const fmtN = (v) => (v || 0).toLocaleString();
  const scopeOptions = (() => {
    const list = scopeRepos || [];
    const byProject = new Map();
    for (const r of list) {
      const key = r.project?._id || "";
      if (!byProject.has(key)) byProject.set(key, { id: key, name: r.project?.name || "Unassigned", repos: [] });
      byProject.get(key).repos.push(r);
    }
    const groups = orderProjects([...byProject.values()], projectOrder);
    return [
      { value: "", label: `All projects & repositories — ${fmtN(list.reduce((a, r) => a + bugsOf(r), 0))}` },
      ...groups.map((g) => ({
        label: g.name,
        options: [
          ...(g.id ? [{ value: `p:${g.id}`, label: `All of ${g.name} — ${fmtN(g.repos.reduce((a, r) => a + bugsOf(r), 0))}` }] : []),
          ...orderRepos(g.repos, repoOrder).map((r) => ({ value: `r:${r._id}`, label: `${r.name} — ${fmtN(bugsOf(r))}` })),
        ],
      })),
    ];
  })();

  // One status for every member of the given groups of ONE repository —
  // confirmed first, because a single click can touch hundreds of findings.
  const applyStatus = async (repo, groups, status, clear) => {
    if (!groups.length) return;
    const names = groups.length === 1 ? `“${groups[0].name}”` : `${groups.length} groups`;
    const count = groups.reduce((a, g) => a + (g.findings - (g.counts?.implemented || 0)), 0);
    const ok = await confirm({
      title: `${VERB[status]} ${count.toLocaleString()} bug${count === 1 ? "" : "s"} in ${names}?`,
      message: status === "open"
        ? `They will be Open again and reported by ${repo.name}'s future scans.`
        : `They will be marked ${STATUS_LABEL[status]} and skipped on ${repo.name}'s future scans. Set the group back to Open to un-suppress.` +
          (groups.some((g) => g.feature) ? " Common Features still missing at the next scan come back as Open regardless." : ""),
      confirmText: `${VERB[status]} ${count.toLocaleString()} bug${count === 1 ? "" : "s"}`,
      danger: status === "ignored",
    });
    if (!ok) return;
    try {
      // Writes go to the repository's OWN organisation (see GroupMembers).
      const r = await api.post("/issue-groups/status" + qs({ organization: repo.ownerOrg }), {
        repository: repo._id, scan: repo.scanId || undefined, groupBy, keys: groups.map((g) => g.key), status,
      });
      toast.success(`${(r.count || count).toLocaleString()} bug${(r.count || count) === 1 ? "" : "s"} marked ${STATUS_LABEL[status]}.`, status === "open" ? undefined : "Skipped in future scans.");
      clear?.();
      setVersion((v) => v + 1);
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // ---- fetchers (DataTable server mode) ----
  const fetchGroups = async (p) => {
    if (!repository) return { rows: [], total: 0, filtered: 0 };
    try {
      const r = await api.get("/issue-groups" + qs({
        repository, scan: scanId || undefined, groupBy,
        level: levelFilter || undefined, status: statusFilter || undefined, feature: featureFilter ? 1 : undefined,
        page: p.page, pageSize: p.pageSize, sort: p.sort || "findings", dir: p.dir, q: p.q,
        organization: orgParam,
      }));
      (r.rows || []).forEach((g) => seen.current.set(g.key, g));
      setMeta({ scan: r.scan, stats: r.stats, facets: r.facets, error: "" });
      return r;
    } catch (e) {
      setMeta({ error: e.message });
      return { rows: [], total: 0, filtered: 0 };
    }
  };
  const fetchRepositories = async (p) => {
    try {
      const r = await api.get("/issue-groups/repositories" + qs({
        groupBy, project: project || undefined, projectSort: sortValue(projectOrder),
        level: levelFilter || undefined, status: statusFilter || undefined,
        page: p.page, pageSize: p.pageSize, sort: p.sort || "open", dir: p.dir, q: p.q,
        organization: orgParam,
      }));
      setMeta({ totals: r.totals, facets: r.facets, error: "" });
      if (Array.isArray(r.scope)) setScopeRepos(r.scope);
      return r;
    } catch (e) {
      setMeta({ error: e.message });
      return { rows: [], total: 0, filtered: 0 };
    }
  };

  // Finding counts, straight from the server (Scan Detail's rules); "All" on
  // each strip is the findings under the OTHER strip's selection.
  const facets = meta.facets || { level: {}, status: {}, feature: 0, levelAll: 0, statusAll: 0 };
  const levelTotal = facets.levelAll || 0;
  const statusTotal = facets.statusAll || 0;

  const Chips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Severity</span>
      <button onClick={() => setLevelFilter(null)} className={allCls(levelFilter === null)}>All {num(levelTotal, levelFilter === null)}</button>
      {Object.values(LEVEL).reverse().map((l) => {
        const n = facets.level?.[l.key] || 0;
        const active = levelFilter === l.key;
        return (
          <button key={l.key} disabled={!n && !active} onClick={() => setLevelFilter(active ? null : l.key)} className={dotCls(l.cls, active, !n && !active)}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" /> {l.label} {num(n, active)}
          </button>
        );
      })}
      {/* Shown wherever the scope actually has features — it used to appear
          only after picking a single repository, so the all-projects view had
          no way to separate them at all. */}
      {(facets.feature > 0 || featureFilter) && (
        <button disabled={!facets.feature && !featureFilter} onClick={() => setFeatureFilter((v) => !v)}
          className={dotCls("bg-brand/15 text-brand", featureFilter, !facets.feature && !featureFilter)}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> Common Features {num(facets.feature, featureFilter)}
        </button>
      )}
    </div>
  );
  const StatusChips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Status</span>
      <button onClick={() => setStatusFilter(null)} className={allCls(statusFilter === null)}>All {num(statusTotal, statusFilter === null)}</button>
      {STATUS_CHIPS.map((s) => {
        const n = facets.status?.[s.key] || 0;
        const active = statusFilter === s.key;
        return (
          <button key={s.key} disabled={!n && !active} onClick={() => setStatusFilter(active ? null : s.key)} className={dotCls(s.tint, active, !n && !active)}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" /> {s.label} {num(n, active)}
          </button>
        );
      })}
    </div>
  );
  const facetsBox = (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface2/40 px-3 py-2.5">
      <Chips />
      <div className="h-px bg-line/70" />
      <StatusChips />
      <p className="text-[11px] text-muted">Counts are bugs; a chip lists the groups that contain them{scope === "all" ? " — a repository row then says how many of its groups still match" : ""}.</p>
    </div>
  );

  const groupColumns = [
    { key: "name", header: "Group", sortable: true, hideable: false,
      render: (g) => (
        <div className="min-w-[220px]">
          <div className="flex items-center gap-2 flex-wrap">
            {g.feature && <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-brand/15 text-brand">Common Feature</span>}
            <span className="font-semibold text-ink">{g.name}</span>
          </div>
          <div className="text-[11px] text-muted mt-0.5">{g.category}</div>
        </div>
      ) },
    { key: "level", header: "Severity", sortable: true, exportValue: (g) => LEVEL[g.level]?.label || g.level, render: (g) => <LevelTag level={g.level} /> },
    { key: "findings", header: "Bugs", sortable: true, className: "tabular-nums font-semibold" },
    { key: "files", header: "Files", sortable: true, exportValue: (g) => (g.feature ? "" : g.files),
      render: (g) => (g.feature ? <span className="text-muted">—</span> : <span className="tabular-nums">{g.files}</span>) },
    { key: "breakdown", header: "Breakdown", hideable: true,
      exportValue: (g) => Object.entries(g.counts || {}).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(" · "),
      render: (g) => <Breakdown counts={g.counts} total={g.findings} /> },
    { key: "status", header: "Status", sortable: true, exportValue: (g) => STATUS_LABEL[g.status] || g.status,
      render: (g) => <StatusCell group={g} onChange={(s) => applyStatus({ _id: repository, name: meta.scan?.repository?.name || "this repository", scanId, ownerOrg: isSuper ? meta.scan?.repository?.organization : undefined }, [g], s)} /> },
  ];

  const repoColumns = [
    { key: "name", header: "Repository", sortable: true,
      render: (r) => (
        <div className="min-w-[180px]">
          <div className="font-semibold text-ink">{r.name}</div>
          <div className="text-[11px] text-muted">{r.project?.name || "Unassigned"}</div>
        </div>
      ) },
    { key: "lastScan", header: "Last scan", sortable: true, exportValue: (r) => (r.scan ? new Date(r.scan.finishedAt).toLocaleString() : ""),
      render: (r) => (r.scan
        ? <span className="text-xs text-dim tabular-nums">{new Date(r.scan.finishedAt).toLocaleString()}</span>
        : <span className="text-xs text-muted">No completed scan yet — run one to see its bugs grouped here.</span>) },
    { key: "open", header: "Open", sortable: true, exportValue: (r) => r.stats?.open ?? "",
      render: (r) => (r.stats ? <span className={`tabular-nums font-semibold ${r.stats.open ? "text-warn" : ""}`}>{r.stats.open.toLocaleString()}</span> : <span className="text-muted">—</span>) },
    // Bugs raised by the latest scan — replaces the Findings column on request.
    // Total, how many are still open, and the severity split as small tags.
    // "Tracked bugs" — Bug records, what the Bugs page lists — because every
    // finding on this page is called a bug too, and "Bugs 161" beside
    // "Open 1,065 bugs" would read as a contradiction.
    { key: "bugs", header: "Tracked bugs", sortable: true, exportValue: (r) => r.bugs?.total ?? "",
      render: (r) => (r.bugs ? (
        <div>
          <span className="tabular-nums font-semibold text-sm">{r.bugs.total.toLocaleString()}</span>
          <div className="text-[11px] text-muted whitespace-nowrap"><b className="text-dim font-medium">{r.bugs.open.toLocaleString()}</b> open</div>
          {r.bugs.total > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {SEVERITY_ORDER.filter((s) => r.bugs.bySeverity?.[s]).map((s) => (
                <span key={s} className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${SEVERITY_TINT[s]}`}>{s} {r.bugs.bySeverity[s].toLocaleString()}</span>
              ))}
            </div>
          )}
        </div>
      ) : <span className="text-muted">—</span>) },
    { key: "groups", header: "Groups", sortable: true, exportValue: (r) => r.stats?.groups ?? "",
      render: (r) => (r.stats ? (
        <span className="tabular-nums">{r.stats.groups.toLocaleString()}
          {(levelFilter || statusFilter) && <span className="block text-[10.5px] text-muted">{r.matchingGroups} match</span>}
        </span>
      ) : <span className="text-muted">—</span>) },
    { key: "skipped", header: "Skipped", sortable: true, exportValue: (r) => r.stats?.skipped ?? "",
      render: (r) => (r.stats ? <span className="tabular-nums">{r.stats.skipped.toLocaleString()}</span> : <span className="text-muted">—</span>) },
    // The Common Features the repository has implemented (the "Exists" rows).
    { key: "implemented", header: "Common Features", sortable: true, exportValue: (r) => r.stats?.implemented ?? "",
      render: (r) => (r.stats ? <span className={`tabular-nums ${r.stats.implemented ? "text-ok font-semibold" : ""}`}>{r.stats.implemented.toLocaleString()}</span> : <span className="text-muted">—</span>) },
    { key: "breakdown", header: "Breakdown", hideable: true,
      exportValue: (r) => Object.entries(r.counts || {}).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(" · "),
      render: (r) => (r.stats ? <Breakdown counts={r.counts} total={r.stats.findings} width="w-36" /> : null) },
  ];

  const stats = meta.stats || {};
  const totals = meta.totals || {};
  const finished = meta.scan?.finishedAt ? new Date(meta.scan.finishedAt).toLocaleString() : null;
  const sortControl = (
    <div className="flex items-center gap-2 flex-wrap">
      <span className={facetLabel}>Sort</span>
      <SortBox projectOrder={projectOrder} repoOrder={repoOrder} onProject={setProjectOrder} onRepo={setRepoOrder} />
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Similar Bugs Groups"
        subtitle="Similar bugs grouped so they can be resolved, ignored or reopened together — for every repository, or one."
        actions={
          <>
            {isSuper && <Select value={org} onChange={setOrg} className="w-56" options={orgFilterOptions(organizations)} />}
            <Select value={scopeValue} onChange={pickScope} className="w-80" options={scopeOptions} />
          </>
        }
      />

      {scopeRepos && !scopeRepos.length ? (
        <EmptyState icon="🗂️" title="No repositories" hint="Connect a repository and run a scan to see its bugs grouped here." />
      ) : meta.error ? (
        <EmptyState icon="🔍" title="Nothing to group yet" hint={meta.error} />
      ) : scope === "all" ? (
        <>
          <div className="card grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 mb-4 overflow-hidden">
            <Stat label="Repositories" value={totals.repositories} sub={totals.repositories != null ? `${totals.scanned || 0} scanned` : undefined} />
            <Stat label="Groups" value={totals.groups} />
            <Stat label="Tracked bugs" value={totals.bugs} sub={totals.bugs != null ? `${(totals.bugsOpen || 0).toLocaleString()} open` : undefined} />
            <Stat label="Open" value={totals.open} tone="text-warn" sub="bugs" />
            <Stat label="Skipped" value={totals.skipped} tone="text-dim" sub="resolved + ignored" />
            <Stat label="Common Features" value={totals.implemented} tone="text-ok" sub="implemented" last />
          </div>
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3 text-sm">{sortControl}</div>
          <DataTable
            columns={repoColumns}
            getId={(r) => r._id}
            fetcher={fetchRepositories}
            filterDeps={[project, groupBy, levelFilter, statusFilter, orgParam, sortValue(projectOrder)]}
            refreshKey={version}
            sort={repoOrder}
            onSortChange={setRepoOrder}
            // Always project-wise: a heading per project with its repositories
            // under it, as in the scope dropdown. The server keeps projects A–Z
            // and applies the chosen order inside each one, so a heading never
            // moves and a column header re-orders within the project.
            sectionKey={(r) => r.project?._id || ""}
            renderSection={(r) => (
              <span className="inline-flex items-center gap-2 normal-case tracking-normal">
                <span className="text-[12px] font-bold text-ink">{r.project?.name || "Unassigned"}</span>
                <span className="opacity-70">{(scopeRepos || []).filter((x) => (x.project?._id || "") === (r.project?._id || "")).length} repositories · {((scopeRepos || []).filter((x) => (x.project?._id || "") === (r.project?._id || "")).reduce((a, x) => a + bugsOf(x), 0)).toLocaleString()} bugs</span>
              </span>
            )}
            pageSize={10}
            exportName="issue-groups-by-repository"
            searchPlaceholder="Search repositories…"
            emptyIcon="🗂️"
            emptyTitle="No repositories"
            emptyHint="No repository matches this selection."
            facets={facetsBox}
            // A repository without a completed scan has nothing to expand.
            renderExpanded={(r) => (r.scan
              ? <RepoGroups repo={{ _id: r._id, name: r.name, ownerOrg: isSuper ? r.organization : undefined }} groupBy={groupBy} levelFilter={levelFilter} statusFilter={statusFilter} orgParam={orgParam} version={version} applyStatus={applyStatus} onChanged={() => setVersion((v) => v + 1)} sort={groupSort} onSortChange={setGroupSort} />
              : <p className="text-sm text-muted px-2 py-1">No completed scan yet.</p>)}
          />
        </>
      ) : (
        <>
          <div className="card grid grid-cols-2 sm:grid-cols-5 mb-4 overflow-hidden">
            <Stat label="Groups" value={stats.groups} />
            <Stat label="Bugs" value={stats.findings} />
            <Stat label="Open" value={stats.open} tone="text-warn" />
            <Stat label="Skipped" value={stats.skipped} tone="text-dim" />
            <Stat label="Common Features" value={stats.implemented} tone="text-ok" sub="implemented" last />
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap mb-3 text-sm">
            <div />
            {finished && (
              <span className="text-xs text-muted">
                {scanId ? "Scan" : "Latest scan"} · {finished}
                {scanId && <button className="ml-2 text-brand font-semibold" onClick={() => setScanId("")}>Use latest</button>}
              </span>
            )}
          </div>

          <DataTable
            columns={groupColumns}
            getId={(g) => g.key}
            fetcher={fetchGroups}
            filterDeps={[repository, scanId, groupBy, levelFilter, statusFilter, featureFilter, orgParam]}
            refreshKey={version}
            sort={groupSort}
            onSortChange={setGroupSort}
            pageSize={25}
            selectable
            exportName={`${meta.scan?.repository?.name || "repository"}-issue-groups`}
            searchPlaceholder="Search groups…"
            emptyIcon="🗂️"
            emptyTitle="No groups"
            emptyHint="No bugs match this selection."
            facets={facetsBox}
            renderExpanded={(g) => (
              <GroupMembers group={g} repository={repository} scanId={scanId} groupBy={groupBy} orgParam={orgParam} ownerOrg={isSuper ? meta.scan?.repository?.organization : undefined} onChanged={() => setVersion((v) => v + 1)} />
            )}
            bulkActions={(keys, clear) => {
              const picked = keys.map((k) => seen.current.get(k)).filter(Boolean);
              const repo = { _id: repository, name: meta.scan?.repository?.name || "this repository", scanId, ownerOrg: isSuper ? meta.scan?.repository?.organization : undefined };
              return (
                <>
                  <button onClick={() => applyStatus(repo, picked, "resolved", clear)} className="px-2.5 py-1 rounded-lg bg-ok/12 border border-ok/40 text-ok text-xs inline-flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Mark Resolved</button>
                  <button onClick={() => applyStatus(repo, picked, "ignored", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs inline-flex items-center gap-1.5"><Icon name="x" className="w-3.5 h-3.5" /> Mark Ignored</button>
                  <button onClick={() => applyStatus(repo, picked, "open", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs">Reopen</button>
                </>
              );
            }}
          />
        </>
      )}
    </div>
  );
}
