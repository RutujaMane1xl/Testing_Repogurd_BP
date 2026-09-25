import { useCallback, useEffect, useRef, useState } from "react";
import { api, qs, downloadFile } from "../api.js";
import { PageHeader, Spinner, EmptyState, Skeleton, Modal, useToast, useConfirm, Menu, MenuItem, MenuLabel } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import FormAuditSchedules from "../components/FormAuditSchedules.jsx";
import RepoScanProgressModal from "../components/RepoScanProgressModal.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";

/* ---------------------------------------------------------------------------
 * Form Validation Audit — field-level, read-only comparison of the frontend
 * validation against the backend validation for every form field across the
 * organisation's connected repositories. Forms are grouped and colour-coded so
 * the fields of one form are easy to identify. Includes a manual scan panel
 * (pick a project + one or more repositories, then scan). Org-isolated: every
 * request carries the active-org header + orgParam, exactly like Bugs.jsx.
 * ------------------------------------------------------------------------- */

const MODULES = ["Authentication", "Users", "Landing", "Repositories", "Support", "Notifications"];

const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low", none: "No issue" };
const SEV_STYLE = {
  critical: "bg-danger/15 text-danger",
  high: "sev-high",
  medium: "bg-warn/15 text-warn",
  low: "sev-low",
  none: "bg-surface2 text-muted border border-line",
};
// Distinct group colours (rgb triplets) cycled per form on the page.
const PALETTE = ["99 102 241", "13 148 136", "217 119 6", "124 58 237", "225 29 72", "22 163 74"];

const num = (v) => (v ?? 0).toLocaleString();
const pid = (p) => (p && typeof p === "object" ? p._id : p);

/* small inline lightbulb (not in icons.jsx) */
function Bulb({ className = "w-4 h-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z" />
    </svg>
  );
}

/* Input-type pill — the kind of value a field accepts (email, password, url…). */
function TypePill({ type }) {
  if (!type) return null;
  return (
    <span className="inline-flex items-center gap-1.5 w-fit mt-1.5 bg-surface2 border border-line rounded-md px-2 py-0.5" title={`Input type: ${type}`}>
      <span className="text-[8.5px] font-extrabold uppercase tracking-wider text-muted">Type</span>
      <span className="font-mono text-[11px] font-bold text-ink">{type}</span>
    </span>
  );
}

function LibBadge({ library, side }) {
  const has = library && library !== "None";
  if (!has) return <span className="inline-flex w-fit items-center text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-surface2 text-muted border border-line">None</span>;
  return <span className={`inline-flex w-fit items-center text-[10.5px] font-bold px-2 py-0.5 rounded-md ${side === "fe" ? "lib-fe" : "lib-be"}`}>{library}</span>;
}
/* Header library pill labelled with its side — [FRONTEND] Zod / [BACKEND] Joi. */
function LibPill({ present, library, side }) {
  const fe = side === "fe";
  if (!present) return <span className="inline-flex items-center bg-surface2 border border-line rounded-md px-2 py-0.5 text-[11px] font-bold text-muted">{fe ? "No frontend" : "No backend"}</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md pl-0.5 pr-2 py-0.5 text-[11px] font-bold ${fe ? "lib-fe" : "lib-be"}`}>
      <span className={`sidetag ${fe ? "tag-fe" : "tag-be"}`}>{fe ? "Frontend" : "Backend"}</span>
      {library}
    </span>
  );
}
/* Labelled source pill — which side, then its own repository / file. */
function SrcPill({ side, repositoryName, file }) {
  const fe = side === "fe";
  if (!file && !repositoryName) return null;
  const label = fe ? "Frontend" : "Backend";
  return (
    <span className={`inline-flex items-center gap-1.5 border rounded-md pl-0.5 pr-2 py-0.5 max-w-[340px] ${fe ? "srcpill-fe" : "srcpill-be"}`}
      title={`${label} validation found in repository “${repositoryName || "—"}”, file ${file || "—"}`}>
      <span className={`sidetag ${fe ? "tag-fe" : "tag-be"}`}>{label}</span>
      <Icon name="file" className="w-3 h-3 shrink-0 text-muted" />
      <span className="truncate font-mono text-[10.5px] font-semibold text-dim">{repositoryName ? <><b className="text-ink font-bold">{repositoryName}</b>{file ? " / " : ""}</> : null}{file}</span>
    </span>
  );
}
/* One rule per line — Required in red, everything else with a green tick. */
function RuleLine({ rule }) {
  const isReq = /^required$/i.test(rule);
  const m = rule.match(/^(.+?):\s*(.+)$/);
  return (
    <div className="flex items-start gap-1.5 py-0.5 text-[12.5px] font-semibold text-ink">
      <Icon name={isReq ? "plus" : "check"} className={`w-3.5 h-3.5 mt-[2px] shrink-0 ${isReq ? "text-danger" : "text-ok"}`} />
      <span>{m ? <>{m[1]}: <span className="text-dim">{m[2]}</span></> : rule}</span>
    </div>
  );
}
/* Frontend/backend comparison panel for one field. A missing backend side is a
 * dashed warning box so validation gaps jump out; a missing frontend side is a
 * neutral box (backend-only model fields are normal, not a problem). */
function SidePanel({ v, side }) {
  const s = v || {};
  const fe = side === "fe";
  if (!s.present) {
    return fe ? (
      <div className="rounded-xl border border-dashed border-line px-3 py-2.5 flex flex-col justify-center gap-0.5">
        <span className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-muted"><Icon name="ban" className="w-3.5 h-3.5" /> No frontend field</span>
        <span className="text-[11px] text-muted ml-5">This field exists on the backend only.</span>
      </div>
    ) : (
      <div className="rounded-xl border border-dashed border-warn/50 bg-warn/5 px-3 py-2.5 flex flex-col justify-center gap-0.5">
        <span className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-warn"><Icon name="alert" className="w-3.5 h-3.5" /> No backend validation</span>
        <span className="text-[11px] text-muted ml-5">This field is not validated on the backend.</span>
      </div>
    );
  }
  const rules = s.rules || [];
  const msgs = s.messages || [];
  return (
    <div className={`rounded-xl border border-line px-3 py-2.5 ${fe ? "panel-fe" : "panel-be"}`}>
      <div className="flex items-center gap-2 mb-1.5">
        <span className={`text-[10px] font-extrabold uppercase tracking-wider ${fe ? "th-fe" : "th-be"}`}>{fe ? "Frontend" : "Backend"}</span>
        <LibBadge library={s.library} side={side} />
      </div>
      {rules.length === 0 && <p className="text-[12px] text-muted italic py-0.5">— No rules —</p>}
      {rules.map((r, i) => <RuleLine key={i} rule={r} />)}
      {msgs.length > 0 ? (
        <div className="flex flex-col gap-0.5 mt-1">
          {msgs.map((m, i) => (
            <span key={i} className="flex items-start gap-1.5 ml-5 text-[11px] text-muted italic leading-snug">
              <Icon name="mail" className="w-3 h-3 mt-0.5 shrink-0 opacity-70" />“{m}”
            </span>
          ))}
        </div>
      ) : s.hasValidation ? (
        <span className="block ml-5 mt-1 text-[10.5px] text-muted italic opacity-70">No custom message.</span>
      ) : null}
    </div>
  );
}
/* Severity badge for a field. */
function SeverityBadge({ value }) {
  const v = value || "none";
  return <span className={`inline-flex items-center gap-1 text-[10.5px] font-bold px-2.5 py-1 rounded-md shrink-0 ${SEV_STYLE[v] || SEV_STYLE.none}`}>{SEVERITY[v] || "No issue"}</span>;
}
const SEV_BOX = {
  critical: { wrap: "border-danger/30 bg-danger/8", ic: "bg-danger/15 text-danger" },
  high: { wrap: "sev-box-high", ic: "sev-high" },
  medium: { wrap: "border-warn/30 bg-warn/8", ic: "bg-warn/15 text-warn" },
  low: { wrap: "sev-box-low", ic: "sev-low" },
  none: { wrap: "border-ok/30 bg-ok/8", ic: "bg-ok/15 text-ok" },
};
/* The per-field improvement. When the field doesn't meet the standard for its
 * input type, it leads with one clear instruction ("apply the standard on both
 * sides") and splits the standard into "Add these" vs "Already there" (plain
 * words, not colour only), with a full-sentence note that these rules go into
 * the AI fix prompt. Otherwise it shows the frontend/backend sync suggestion. */
function ImprovementBox({ severity, suggestion, standard }) {
  const sev = severity || "none";
  const s = suggestion || {};
  const add = s.addRules || [];
  const box = SEV_BOX[sev] || SEV_BOX.none;
  const kind = standard?.kind;
  const stdRules = standard?.rules || [];
  const missing = stdRules.filter((r) => !r.have);
  const present = stdRules.filter((r) => r.have);
  // The field falls short of the standard — lead with the standard, not the
  // frontend/backend copy text (which could otherwise recommend a weak value).
  const standardNotMet = sev !== "none" && missing.length > 0;
  const mainText = standardNotMet
    ? `This ${kind} field does not yet meet the standard. Apply the standard ${kind} rules on both the frontend and the backend.`
    : (s.text || "—");
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${box.wrap}`}>
      <span className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${box.ic}`}>
        {sev === "none" ? <Icon name="check" className="w-4 h-4" /> : (sev === "low" || sev === "medium") ? <Bulb className="w-4 h-4" /> : <Icon name="alert" className="w-4 h-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wide text-muted">Improvement</span>
          <SeverityBadge value={sev} />
        </div>
        <p className="text-[12.5px] text-dim leading-snug">{mainText}</p>

        {/* Frontend/backend sync rules — only when the standard is already met. */}
        {!standardNotMet && add.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {add.map((r, i) => <span key={i} className="inline-flex items-center text-[10.5px] font-bold px-2 py-0.5 rounded-md lib-be">+ {r}</span>)}
          </div>
        )}

        {/* Standard for the input type — split into "Add these" and "Already there". */}
        {standardNotMet && (
          <div className="mt-2 rounded-lg border border-line bg-surface px-2.5 py-2">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="text-[9.5px] font-extrabold uppercase tracking-wide text-muted">Standard for a</span>
              <span className="font-mono text-[10px] font-bold text-ink bg-surface2 border border-line rounded px-1.5 py-0.5">{kind}</span>
              <span className="text-[9.5px] font-extrabold uppercase tracking-wide text-muted">field</span>
            </div>
            {missing.length > 0 && (
              <div className="flex items-start gap-2.5 py-0.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wide text-ok w-[84px] shrink-0 pt-1">Add these</span>
                <div className="flex flex-wrap gap-1.5">
                  {missing.map((r, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-md border border-ok/30 bg-ok/10 text-ok">
                      <Icon name="plus" className="w-3 h-3" /> {r.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {present.length > 0 && (
              <div className="flex items-start gap-2.5 py-0.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wide text-muted w-[84px] shrink-0 pt-1">Already there</span>
                <div className="flex flex-wrap gap-1.5">
                  {present.map((r, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-0.5 rounded-md border border-line bg-surface2 text-muted">
                      <Icon name="check" className="w-3 h-3" /> {r.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-start gap-2 mt-2 pt-2 border-t border-dashed border-line">
              <span className="w-5 h-5 rounded-md bg-brand/10 text-brand grid place-items-center shrink-0"><Bulb className="w-3 h-3" /></span>
              <span className="text-[11px] text-dim leading-snug">These standard rules are <b className="text-ink">included in the AI fix prompt</b> — the text you copy and give to Claude. You don't need to type them yourself.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
const STAT_TONES = { brand: "bg-brand/12 text-brand", ok: "bg-ok/12 text-ok", warn: "bg-warn/12 text-warn", danger: "bg-danger/12 text-danger", fe: "ic-fe", be: "ic-be" };
function StatCard({ icon, value, label, tone = "brand", onClick, unit, extra }) {
  return (
    <div onClick={onClick} className={`card card-pad card-hover ${onClick ? "cursor-pointer" : ""}`}>
      <div className={`w-9 h-9 grid place-items-center rounded-lg mb-3 ${STAT_TONES[tone] || STAT_TONES.brand}`}>{icon}</div>
      <p className="text-[24px] font-bold text-ink leading-none tracking-tight">{value}</p>
      <p className="text-[12px] text-muted font-medium mt-1.5">{label}</p>
      {unit && <p className="text-[10px] font-bold uppercase tracking-wide text-muted mt-0.5">{unit}</p>}
      {extra}
    </div>
  );
}

const PAGE_STYLE = `
.fva-page{ --fva-fe: 8 145 178; --fva-be: 124 58 237; --fva-high: 234 88 12; --fva-low: 59 130 246; }
:root[data-theme="dark"] .fva-page{ --fva-fe: 56 189 248; --fva-be: 167 139 250; --fva-high: 251 146 60; --fva-low: 96 165 250; }
.fva-page .sev-high{ background: rgb(var(--fva-high) / .16); color: rgb(var(--fva-high)); }
.fva-page .sev-low{ background: rgb(var(--fva-low) / .16); color: rgb(var(--fva-low)); }
.fva-page .sev-box-high{ border-color: rgb(var(--fva-high) / .32); background: rgb(var(--fva-high) / .08); }
.fva-page .sev-box-low{ border-color: rgb(var(--fva-low) / .32); background: rgb(var(--fva-low) / .08); }
.fva-page .lib-fe{ background: rgb(var(--fva-fe) / .14); color: rgb(var(--fva-fe)); border:1px solid rgb(var(--fva-fe) / .28); }
.fva-page .lib-be{ background: rgb(var(--fva-be) / .14); color: rgb(var(--fva-be)); border:1px solid rgb(var(--fva-be) / .28); }
.fva-page .ic-fe{ background: rgb(var(--fva-fe) / .14); color: rgb(var(--fva-fe)); }
.fva-page .ic-be{ background: rgb(var(--fva-be) / .14); color: rgb(var(--fva-be)); }
.fva-page .th-fe{ color: rgb(var(--fva-fe)); }
.fva-page .th-be{ color: rgb(var(--fva-be)); }
.fva-page .gdot{ background: rgb(var(--gc)); }
.fva-page .gtype{ background: rgb(var(--gc) / .16); color: rgb(var(--gc)); border:1px solid rgb(var(--gc) / .3); }
.fva-page .gcheck{ accent-color: rgb(var(--gc)); }
.fva-page .fcard{ border-left: 4px solid rgb(var(--gc)); }
.fva-page .fcard.selcard{ box-shadow: inset 0 0 0 2px rgb(var(--gc)); }
.fva-page .fhead, .fva-page .fsub{ background: rgb(var(--gc) / .10); }
.fva-page .fvrow{ background: rgb(var(--gc) / .03); }
.fva-page .fvrow:hover{ background: rgb(var(--gc) / .07); }
.fva-page .panel-fe{ border-left: 3px solid rgb(var(--fva-fe)); background: rgb(var(--fva-fe) / .05); }
.fva-page .panel-be{ border-left: 3px solid rgb(var(--fva-be)); background: rgb(var(--fva-be) / .07); }
.fva-page .fchev svg{ transition: transform .18s; }
.fva-page .fcard.closed .fchev svg{ transform: rotate(-90deg); }
.fva-page .sidetag{ font-size: 8.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; padding: 2px 6px; border-radius: 5px; color: #fff; }
.fva-page .tag-fe{ background: rgb(var(--fva-fe)); }
.fva-page .tag-be{ background: rgb(var(--fva-be)); }
.fva-page .srcpill-fe{ border-color: rgb(var(--fva-fe) / .30); background: rgb(var(--fva-fe) / .06); }
.fva-page .srcpill-be{ border-color: rgb(var(--fva-be) / .30); background: rgb(var(--fva-be) / .07); }
.fva-page .lgd-fe{ background: rgb(var(--fva-fe)); }
.fva-page .lgd-be{ background: rgb(var(--fva-be)); }
`;


export default function FormValidationAudit() {
  const toast = useToast();
  const confirmDialog = useConfirm();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  // Real customer organisations only — exclude the platform "Super Admin" home
  // org (isDefault), which holds no forms and shouldn't be a viewing target.
  const orgOptions = orgFilterOptions((organizations || []).filter((o) => !o.isDefault));

  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ project: "", module: "", severity: "" });
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState({ rows: [], total: 0, filtered: 0 });
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [picked, setPicked] = useState(new Set()); // selected form ids — kept across pages, cleared when the result set changes
  const [pickedFields, setPickedFields] = useState(null); // field total of a "Select all N forms" selection (the rows are not all loaded)
  const [selectingAll, setSelectingAll] = useState(false);
  const [confirm, setConfirm] = useState(null); // { ids, forms } while the delete dialog is open
  const [ai, setAi] = useState(null); // AI fix-prompt dialog state
  const [collapsed, setCollapsed] = useState(new Set()); // collapsed form card ids
  const [statusFilter, setStatusFilter] = useState("open"); // open | resolved | ignored | all

  // Manual scan state.
  const [scanProject, setScanProject] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [dropOpen, setDropOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  // The progress modal. `scanStatus` is the poll's own reply, kept so the modal
  // can show it; the poll itself is unchanged. Closing the modal only hides it —
  // the scan and its completion toast carry on regardless.
  const [scanOpen, setScanOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState(null);
  const [scanStartedAt, setScanStartedAt] = useState(null);
  const [scanRepoList, setScanRepoList] = useState([]); // what was selected, for the progress list
  const [scanResult, setScanResult] = useState(null); // last scan's per-repo result (failures / truncation)
  const pollRef = useRef(null);
  const dropRef = useRef(null);
  // What the running scan covers, captured on the click. The poll reads it when
  // the scan finishes to point the toolbar at what was just scanned; a ref, not
  // state, because `poll` is a useCallback and would otherwise close over a
  // stale value.
  const scanScopeRef = useRef(null);
  // Toolbar repository filter (multi-select, scoped to the chosen project).
  const [repoPick, setRepoPick] = useState(new Set());
  const [repoDropOpen, setRepoDropOpen] = useState(false);
  const repoDropRef = useRef(null);

  useEffect(() => { api.get("/projects").then((r) => setProjects(r?.rows || r || [])).catch(() => {}); }, []);
  useEffect(() => { api.get("/repositories").then((r) => setRepos(r?.rows || r || [])).catch(() => {}); }, []);

  // debounce search
  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);
  // reset to page 1 when anything that changes the result set changes
  useEffect(() => { setPage(1); }, [filters, repoPick, statusFilter, debouncedQ, pageSize, orgParam]);
  // the selection is kept while paging; it is cleared whenever the result set itself changes
  useEffect(() => { setPicked(new Set()); setPickedFields(null); }, [debouncedQ, filters, repoPick, statusFilter, orgParam, reloadKey]);

  // summary
  useEffect(() => {
    api.get("/form-audit/summary" + qs({ project: filters.project, organization: orgParam })).then(setSummary).catch(() => setSummary(null));
  }, [filters.project, orgParam, reloadKey]);

  // forms (grouped) — race-safe
  const reqId = useRef(0);
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    api.get("/form-audit/forms" + qs({
      page, pageSize, q: debouncedQ, status: statusFilter,
      project: filters.project, repositories: [...repoPick].join(","), module: filters.module, severity: filters.severity,
      organization: orgParam,
    }))
      .then((res) => { if (id === reqId.current) setData({ rows: res?.rows || [], total: res?.total || 0, filtered: res?.filtered ?? 0 }); })
      .catch(() => { if (id === reqId.current) setData({ rows: [], total: 0, filtered: 0 }); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [page, pageSize, debouncedQ, filters, repoPick, statusFilter, orgParam, reloadKey]);

  // close the repo dropdown on outside click
  useEffect(() => {
    const onDoc = (e) => {
      if (dropRef.current && !dropRef.current.contains(e.target)) setDropOpen(false);
      if (repoDropRef.current && !repoDropRef.current.contains(e.target)) setRepoDropOpen(false);
    };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);
  // stop polling on unmount
  useEffect(() => () => clearTimeout(pollRef.current), []);

  const setFilter = (patch) => setFilters((f) => ({ ...f, ...patch }));

  // ---- card collapse ----
  const toggleCollapse = (id) => setCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(data.rows.map((f) => f.id)));

  // ---- bulk selection + delete ----
  const toggleForm = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOnPage = data.rows.length > 0 && data.rows.every((f) => picked.has(f.id));
  const someOnPage = data.rows.some((f) => picked.has(f.id));
  const clearSel = () => { setPicked(new Set()); setPickedFields(null); };
  // "Select all N forms": every id matching the current filters, across pages (one read-only request)
  const selectAllMatching = async () => {
    setSelectingAll(true);
    try {
      const r = await api.get("/form-audit/forms" + qs({ idsOnly: 1, q: debouncedQ, status: statusFilter, project: filters.project, repositories: [...repoPick].join(","), module: filters.module, severity: filters.severity, organization: orgParam }));
      setPicked(new Set(r.ids || [])); setPickedFields(r.fields ?? null);
    } catch (e) { toast.error("Could not select all forms", e.message); }
    finally { setSelectingAll(false); }
  };
  const invertOnPage = () => setPicked((s) => { const n = new Set(s); data.rows.forEach((f) => (n.has(f.id) ? n.delete(f.id) : n.add(f.id))); return n; });
  const toggleAll = () => setPicked((s) => { const n = new Set(s); if (allOnPage) data.rows.forEach((f) => n.delete(f.id)); else data.rows.forEach((f) => n.add(f.id)); return n; });
  const selOnPage = data.rows.filter((f) => picked.has(f.id));
  const rowIds = new Set(data.rows.map((f) => f.id));
  const offPageIds = [...picked].filter((id) => !rowIds.has(id)); // selected on another page (ids only)
  const selForms = [...selOnPage, ...offPageIds.map((id) => ({ id, formName: "(on another page)", fields: [], fieldCount: 0, status: "open", offPage: true }))];
  const selFields = pickedFields != null && offPageIds.length ? pickedFields : selOnPage.reduce((a, f) => a + (f.fieldCount || f.fields.length), 0);
  // the bulk bar: the per-form status actions for every selected form at once —
  // each button says how many of the selection it applies to
  const selBy = { open: selForms.filter((f) => (f.status || "open") === "open"), resolved: selForms.filter((f) => f.status === "resolved"), ignored: selForms.filter((f) => f.status === "ignored") };
  const toResolve = selForms.filter((f) => f.status !== "resolved"), toIgnore = selForms.filter((f) => f.status !== "ignored"), toReopen = [...selBy.resolved, ...selBy.ignored];
  const fieldsOf = (forms) => forms.reduce((a, f) => a + (f.fieldCount || f.fields.length), 0);
  const listOf = (forms) => { const here = forms.filter((f) => !f.offPage), off = forms.length - here.length; return here.slice(0, 5).map((f) => `${f.formName} · ${f.fieldCount || f.fields.length} field${(f.fieldCount || f.fields.length) === 1 ? "" : "s"}`).join(" · ") + (here.length > 5 ? ` · … and ${here.length - 5} more` : "") + (off ? `${here.length ? " · " : ""}${off} on other page${off === 1 ? "" : "s"}` : ""); };
  const bulkStatus = async (forms, status) => {
    if (!forms.length) return;
    const n = forms.length, what = `${n} form${n === 1 ? "" : "s"}`;
    const copy = status === "resolved"
      ? { title: `Mark ${what} as resolved?`, message: `They move to the Resolved view and drop out of Open; you can reopen them later. ${fieldsOf(forms)} field${fieldsOf(forms) === 1 ? "" : "s"} in total. Forms: ${listOf(forms)}.`, confirmText: `Mark ${n} resolved`, icon: "check" }
      : status === "ignored"
        ? { title: `Ignore ${what}?`, message: `They are excluded from future scans and move to the Ignored view; Restore brings them back. Forms: ${listOf(forms)}.`, confirmText: `Ignore ${n}`, icon: "ban" }
        : { title: `Reopen ${what}?`, message: `They return to the Open view and are checked again on the next scan. Forms: ${listOf(forms)}.`, confirmText: `Reopen ${n}`, icon: "refresh" };
    if (await confirmDialog(copy)) await setFormStatus(forms, status);
  };
  const exportSelected = async (format) => {
    try {
      await downloadFile("/form-audit/export" + qs({ format, ids: selForms.map((f) => f.id).join(","), organization: orgParam }), `form-validation-audit-selected.${format}`);
      toast.success(`Exported ${selForms.length} form${selForms.length === 1 ? "" : "s"} as ${format.toUpperCase()}`);
    } catch (e) { toast.error("Export failed", e.message); }
  };
  const askDelete = (forms) => setConfirm({ ids: forms.map((f) => f.id), forms });
  const doDelete = async () => {
    const ids = confirm.ids;
    try {
      await api.post("/form-audit/bulk-delete" + qs({ organization: orgParam }), { ids });
      toast.success(`${ids.length} form${ids.length > 1 ? "s" : ""} deleted`, "Removed from the audit report.");
    } catch (e) { toast.error("Delete failed", e.message); }
    setConfirm(null); clearSel(); setReloadKey((k) => k + 1);
  };

  // ---- per-form status: resolved (validation added) / ignored (skip in scans) ----
  const setFormStatus = async (forms, status) => {
    try {
      await api.post("/form-audit/status" + qs({ organization: orgParam }), { ids: forms.map((f) => f.id), status });
      toast.success(status === "resolved" ? "Marked as resolved" : status === "ignored" ? "Ignored — excluded from future scans" : status === "open" ? "Reopened" : "Updated");
      clearSel(); setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // ---- AI fix prompt (read-only suggestion; never edits code) ----
  const genAiPrompt = async (forms) => {
    const title = forms.length === 1 ? forms[0].formName : `${forms.length} forms`;
    setAi({ loading: true, title });
    try {
      const res = await api.post("/form-audit/ai-prompt" + qs({ organization: orgParam }), { ids: forms.map((f) => f.id) });
      const filename = forms.length === 1 ? (res.forms?.[0]?.filename || "form-fix.md") : "form-validation-fixes.md";
      setAi({ loading: false, title, markdown: res.markdown || "", refined: !!res.refined, filename });
    } catch (e) {
      setAi({ loading: false, title, error: e.message });
    }
  };
  const copyAi = async () => {
    try { await navigator.clipboard.writeText(ai.markdown); toast.success("Prompt copied to clipboard."); }
    catch { toast.error("Copy failed", "Select the text and copy it manually."); }
  };
  const downloadAi = () => {
    const url = URL.createObjectURL(new Blob([ai.markdown], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = ai.filename || "form-fix.md"; a.click(); URL.revokeObjectURL(url);
    toast.success(`Downloaded ${ai.filename}.`);
  };

  // repositories available for the chosen scan project
  const scanRepos = scanProject ? repos.filter((r) => String(pid(r.project)) === String(scanProject)) : repos;
  const toggleRepo = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const onScanProject = (v) => { setScanProject(v); setSelected(new Set()); };

  // Toolbar repository filter — repos scoped to the selected project.
  const filterRepoList = filters.project ? repos.filter((r) => String(pid(r.project)) === String(filters.project)) : repos;
  const toggleFilterRepo = (id) => setRepoPick((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const poll = useCallback(() => {
    api.get("/form-audit/status" + qs({ organization: orgParam })).then((s) => {
      setScanStatus(s || null); // feeds the progress modal; nothing below changes
      if (s?.running) { pollRef.current = setTimeout(poll, 2500); }
      else {
        setScanning(false);
        setScanResult(s || null);
        if (s?.error) toast.error("Scan failed", s.error);
        else if (s?.failed?.length) toast.error("Scan finished with problems", `${s.failed.length} repositor${s.failed.length === 1 ? "y" : "ies"} could not be scanned — your existing data was kept.`);
        else toast.success("Scan complete", `${num(s?.forms)} forms, ${num(s?.fields)} fields detected.${s?.truncated?.length ? " Some large repos were partially scanned." : ""}`);
        // Point the table at what was just scanned. Without this the toolbar
        // stays on "All projects" and the new forms are spread through every
        // page of the whole organisation, which reads as "the scan showed
        // nothing". Only the two filters move; the status filter, the search
        // box and the sort are left exactly as the user had them.
        const scope = scanScopeRef.current;
        if (scope && !s?.error) {
          if (scope.project) setFilter({ project: scope.project });
          setRepoPick(new Set(scope.repositories));
        }
        scanScopeRef.current = null;
        setReloadKey((k) => k + 1);
      }
    }).catch(() => setScanning(false));
  }, [orgParam, toast]);

  const runScan = async () => {
    if (!selected.size) return;
    try {
      await api.post("/form-audit/rescan", { project: scanProject || undefined, repositories: [...selected] });
      setScanning(true);
      setScanResult(null); // clear any previous result panel
      // Open the progress modal on the same click. The repositories are captured
      // now because the picker can be changed while the scan runs.
      const scanned = repos.filter((r) => selected.has(r._id));
      setScanRepoList(scanned);
      // The project to filter by once it finishes: the one picked above, or —
      // when the repositories were chosen without picking a project — the one
      // they all belong to. Repositories from two projects leave the project
      // filter alone, since no single value is right.
      const owners = new Set(scanned.map((r) => String(pid(r.project))));
      scanScopeRef.current = {
        project: scanProject || (owners.size === 1 ? [...owners][0] : ""),
        repositories: [...selected],
      };
      setScanStatus({ running: true, message: "Starting…", repos: 0 });
      setScanStartedAt(Date.now());
      setScanOpen(true);
      toast.success("Scan started", "Scanning the selected repositories; this may take a minute.");
      pollRef.current = setTimeout(poll, 2500);
    } catch (e) { toast.error("Scan failed", e.message); }
  };

  // Server-side export (PDF / Excel / CSV) — respects the current filters and org
  // scope. Each format is generated properly on the server.
  const exportAs = async (format) => {
    try {
      await downloadFile("/form-audit/export" + qs({
        format, q: debouncedQ,
        project: filters.project, repositories: [...repoPick].join(","), module: filters.module, severity: filters.severity,
        organization: orgParam,
      }), `form-validation-audit.${format}`);
      toast.success(`Exported as ${format.toUpperCase()}`);
    } catch (e) { toast.error("Export failed", e.message); }
  };

  const totalPages = Math.max(1, Math.ceil(data.filtered / pageSize));
  const start = data.filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, data.filtered);

  return (
    <div className="fva-page">
      <style>{PAGE_STYLE}</style>

      <PageHeader
        title="Form Validation Audit"
        subtitle={isSuper
          ? "Platform oversight — browse every organisation's frontend vs backend validation. Read-only: you cannot scan, delete or modify."
          : "Read-only audit comparing frontend vs backend validation for every form field, grouped by form for easy identification."}
        actions={
          <div className="flex items-center gap-2">
            {isSuper && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brand bg-brand/10 border border-brand/25 rounded-lg px-2.5 py-1.5" title="Super admins have read-only access to organisation workspaces.">
                <Icon name="shield" className="w-3.5 h-3.5" /> Read-only
              </span>
            )}
            <Menu trigger={
              <button className="btn-ghost"><Icon name="download" className="w-4 h-4" /> Export <Icon name="chevronDown" className="w-3.5 h-3.5" /></button>
            }>
              <MenuLabel>Export as</MenuLabel>
              <MenuItem onClick={() => exportAs("pdf")}><Icon name="printer" className="w-4 h-4" /> PDF document</MenuItem>
              <MenuItem onClick={() => exportAs("xlsx")}><Icon name="reports" className="w-4 h-4" /> Excel (.xlsx)</MenuItem>
              <MenuItem onClick={() => exportAs("csv")}><Icon name="braces" className="w-4 h-4" /> CSV</MenuItem>
            </Menu>
          </div>
        }
      />

      {/* ---------- Super-admin organisation selector (read-only) ---------- */}
      {isSuper && (
        <div className="mb-5">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted mb-2.5">Choose an organisation — data is shown one organisation at a time</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
            {orgOptions.map((o) => {
              const on = String(org || "") === String(o.value || "");
              return (
                <button key={o.value || "all"} type="button" onClick={() => setOrg(o.value)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${on ? "border-brand ring-1 ring-brand bg-brand/5" : "border-line bg-surface hover:border-line2"}`}>
                  <span className="w-7 h-7 rounded-lg grid place-items-center text-[11px] font-extrabold text-white shrink-0 bg-brand">
                    {o.value === "all" ? <Icon name="globe" className="w-3.5 h-3.5" /> : (o.label || "?").trim()[0]?.toUpperCase()}
                  </span>
                  <span className="text-[13px] font-bold text-ink truncate">{o.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ---------- Manual scan panel (organisation users only) ---------- */}
      {!isSuper && (
      <div className="card card-pad mb-5">
        <div className="flex items-center gap-2 text-[13.5px] font-bold text-ink"><Icon name="scan" className="w-4 h-4 text-brand" /> Manual scan</div>
        <p className="text-xs text-muted mt-0.5 mb-3.5">Select a project, choose one or more repositories, then run the scan. Only the selected repositories are scanned.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="label">Project</label>
            <select className="input !w-52" value={scanProject} onChange={(e) => onScanProject(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 flex-1 min-w-[280px]" ref={dropRef}>
            <label className="label">Repositories (select one or more)</label>
            <div className="relative">
              <div onClick={() => setDropOpen((o) => !o)}
                className={`min-h-[42px] flex flex-wrap items-center gap-1.5 bg-surface2 border rounded-lg px-2.5 py-1.5 cursor-pointer ${dropOpen ? "border-brand" : "border-line"}`}>
                {selected.size === 0 && <span className="text-muted text-sm">Select repositories…</span>}
                {[...selected].map((id) => {
                  const r = repos.find((x) => x._id === id);
                  return (
                    <span key={id} className="inline-flex items-center gap-1.5 bg-brand/12 border border-brand/30 text-brand rounded-md px-2 py-0.5 text-xs font-semibold">
                      <Icon name="repo" className="w-3 h-3" />{r?.name || id}
                      <button onClick={(e) => { e.stopPropagation(); toggleRepo(id); }} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
                    </span>
                  );
                })}
                <Icon name="chevronDown" className={`w-4 h-4 text-muted ml-auto transition ${dropOpen ? "rotate-180" : ""}`} />
              </div>
              {dropOpen && (
                <div className="absolute z-40 top-[calc(100%+6px)] left-0 right-0 max-h-56 overflow-auto bg-surface border border-line rounded-xl shadow-xl p-1.5">
                  {scanRepos.length === 0 && <p className="px-2 py-3 text-sm text-muted">No repositories in this project.</p>}
                  {scanRepos.map((r) => (
                    <label key={r._id} className="flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-surface2 cursor-pointer text-sm" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={selected.has(r._id)} onChange={() => toggleRepo(r._id)} />
                      <Icon name="repo" className="w-3.5 h-3.5 text-muted" />
                      <span className="text-ink">{r.name}</span>
                      <span className="ml-auto text-[10.5px] text-muted">{r.visibility || ""}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          <button onClick={runScan} disabled={!selected.size || scanning} className="btn-primary h-[42px]">
            {scanning ? <Spinner className="w-4 h-4" /> : <Icon name="scan" className="w-4 h-4" />}
            {scanning ? "Scanning…" : selected.size ? `Scan ${selected.size} ${selected.size === 1 ? "repository" : "repositories"}` : "Scan repositories"}
          </button>
        </div>
      </div>
      )}

      {/* ---------- Scan result — per-repo outcome + data-safety notice ---------- */}
      {!isSuper && scanResult && (scanResult.failed?.length || scanResult.truncated?.length) ? (
        scanResult.failed?.length ? (
          <div className="card card-pad mb-5" style={{ borderLeft: "3px solid rgb(var(--c-warn))" }}>
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg grid place-items-center bg-warn/20 text-warn font-black shrink-0">!</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-ink text-[13.5px]">
                  Scan finished with problems — {scanResult.scanned?.length || 0} of {(scanResult.scanned?.length || 0) + scanResult.failed.length} repositories scanned
                </p>
                <div className="mt-2 flex flex-col gap-1.5">
                  {(scanResult.scanned || []).map((n) => (
                    <div key={n} className="flex items-center gap-2 text-[12.5px]"><span className="text-ok font-bold">✓</span><b className="text-ink">{n}</b><span className="text-muted">scanned</span></div>
                  ))}
                  {scanResult.failed.map((f) => (
                    <div key={f.name} className="flex items-center gap-2 text-[12.5px]"><span className="text-danger font-bold">✕</span><b className="text-ink">{f.name}</b><span className="text-danger">{f.error}</span></div>
                  ))}
                </div>
                {scanResult.keptProjects?.length ? (
                  <div className="mt-2.5 flex items-start gap-2 bg-ok/8 border border-ok/25 rounded-lg px-3 py-2 text-[12px] text-dim">
                    <Icon name="lock" className="w-4 h-4 text-ok shrink-0 mt-0.5" />
                    <span>Your existing audit for <b className="text-ink">{scanResult.keptProjects.join(", ")}</b> was kept — RepoGuard did not overwrite it with a partial result. Fix the repository access and rescan.</span>
                  </div>
                ) : null}
                {scanResult.truncated?.length ? (
                  <p className="mt-2 text-[12px] text-warn">Large repository: only the first 6,000 files were scanned for {scanResult.truncated.join(", ")} — a few forms may be missing.</p>
                ) : null}
              </div>
              <button onClick={() => setScanResult(null)} className="text-muted hover:text-ink shrink-0" title="Dismiss"><Icon name="x" className="w-4 h-4" /></button>
            </div>
          </div>
        ) : (
          <div className="card card-pad mb-5 flex items-start gap-3" style={{ borderLeft: "3px solid rgb(var(--c-warn))" }}>
            <div className="w-7 h-7 rounded-lg grid place-items-center bg-warn/20 text-warn font-black shrink-0">!</div>
            <p className="flex-1 text-[12.5px] text-dim"><b className="text-ink">Scan complete — with a note.</b> {scanResult.truncated.join(", ")} {scanResult.truncated.length === 1 ? "is" : "are"} large: only the first 6,000 code files were scanned, so a few forms may be missing. Narrow the scan to fewer repositories if needed.</p>
            <button onClick={() => setScanResult(null)} className="text-muted hover:text-ink shrink-0" title="Dismiss"><Icon name="x" className="w-4 h-4" /></button>
          </div>
        )
      ) : null}

      {/* ---------- Scheduled audits (recurring) ---------- */}
      <FormAuditSchedules projects={projects} repos={repos} orgParam={orgParam} isSuper={isSuper} />

      {/* ---------- Summary cards ---------- */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 mb-5">
        <StatCard tone="be" icon={<Icon name="projects" className="w-[18px] h-[18px]" />} value={num(summary?.projects)} label="Total Projects" />
        <StatCard tone="brand" icon={<Icon name="columns" className="w-[18px] h-[18px]" />} value={num(summary?.forms)} label="Total Forms"
          extra={
            <div className="flex gap-3 mt-2 pt-2 border-t border-line text-[11px] font-bold">
              <span className="inline-flex items-center gap-1.5 th-fe"><i className="w-2 h-2 rounded lgd-fe" />{num(summary?.frontendForms)} frontend</span>
              <span className="inline-flex items-center gap-1.5 th-be"><i className="w-2 h-2 rounded lgd-be" />{num(summary?.backendForms)} backend</span>
            </div>
          } />
        <StatCard tone="brand" icon={<Icon name="sliders" className="w-[18px] h-[18px]" />} value={num(summary?.fields)} label="Total Fields" />
        <StatCard tone="fe" icon={<Icon name="check" className="w-[18px] h-[18px]" />} value={num(summary?.frontendValidated)} label="Frontend Validated" unit="fields" />
        <StatCard tone="be" icon={<Icon name="check" className="w-[18px] h-[18px]" />} value={num(summary?.backendValidated)} label="Backend Validated" unit="fields" />
        <StatCard tone="warn" icon={<Icon name="alert" className="w-[18px] h-[18px]" />} value={num(summary?.mismatches)} label="Frontend ↔ Backend Mismatches" unit="fields" />
        <StatCard tone="warn" icon={<Bulb className="w-[18px] h-[18px]" />} value={num(summary?.suggestions)} label="Improvement Suggestions" unit="fields" />
      </div>

      {/* ---------- Severity breakdown (click to filter) ---------- */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5">
        {[["critical", "Critical"], ["high", "High"], ["medium", "Medium"], ["low", "Low"], ["none", "No issue"]].map(([k, lab]) => (
          <button key={k} type="button" onClick={() => setFilter({ severity: filters.severity === k ? "" : k })}
            className={`card card-pad card-hover flex items-center gap-3 text-left ${filters.severity === k ? "ring-2 ring-brand/50" : ""}`}>
            <span className={`w-8 h-8 rounded-lg grid place-items-center text-[11px] font-extrabold ${SEV_STYLE[k]}`}>{lab[0]}</span>
            <div>
              <div className="text-[18px] font-bold text-ink leading-none">{num(summary?.severity?.[k])}</div>
              <div className="text-[11px] text-muted mt-0.5">{lab}</div>
            </div>
          </button>
        ))}
      </div>

      {/* ---------- Form cards ---------- */}
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {/* status filter — Open is the default view; resolved & ignored drop out of the way */}
        <div className="inline-flex bg-surface2 border border-line rounded-lg p-0.5">
          {[["open", "Open"], ["all", "All"], ["resolved", "Resolved"], ["ignored", "Ignored"]].map(([k, lab]) => (
            <button key={k} type="button" onClick={() => setStatusFilter(k)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition ${statusFilter === k ? "bg-brand text-white" : "text-dim hover:text-ink"}`}>{lab}</button>
          ))}
        </div>
        {summary?.resolved > 0 && <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ok bg-ok/10 border border-ok/25 rounded-full px-2.5 py-1"><Icon name="check" className="w-3 h-3" />{num(summary.resolved)} resolved</span>}
        {summary?.ignored > 0 && <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted bg-surface2 border border-line rounded-full px-2.5 py-1"><Icon name="ban" className="w-3 h-3" />{num(summary.ignored)} ignored</span>}
        {!isSuper && (
          <span className="inline-flex items-center rounded-lg border border-line bg-surface">
            <label className="inline-flex items-center gap-2 pl-2.5 pr-2 py-1.5 text-[12.5px] font-semibold text-dim cursor-pointer select-none" title="Select every form on this page">
              <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))] cursor-pointer" checked={allOnPage}
                ref={(el) => { if (el) el.indeterminate = !allOnPage && someOnPage; }} onChange={toggleAll} />
              Select all
            </label>
            <Menu trigger={<button type="button" className="h-8 w-7 grid place-items-center border-l border-line text-muted hover:text-ink" title="More ways to select"><Icon name="chevronDown" className="w-3.5 h-3.5" /></button>}>
              <MenuLabel>Select</MenuLabel>
              <MenuItem onClick={() => { if (!allOnPage) toggleAll(); }}>This page <span className="ml-auto text-xs text-muted">{data.rows.length} form{data.rows.length === 1 ? "" : "s"}</span></MenuItem>
              <MenuItem onClick={selectAllMatching}>All forms matching the filters <span className="ml-auto text-xs text-muted">{num(data.filtered)}</span></MenuItem>
              <MenuItem onClick={invertOnPage}>Invert selection on this page</MenuItem>
              <MenuItem onClick={clearSel}>Clear selection</MenuItem>
            </Menu>
          </span>
        )}
        <div className="relative">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search form or field…"
            className="w-56 bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 transition" />
        </div>
        {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgOptions} />}
        <FilterSelect icon="projects" value={filters.project} onChange={(v) => { setFilter({ project: v }); setRepoPick(new Set()); }}
          options={[{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
        {/* Repository filter — multi-select checkboxes, scoped to the selected project. */}
        <div className="relative" ref={repoDropRef}>
          <button type="button" onClick={() => setRepoDropOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-sm transition ${repoPick.size > 0 ? "border-brand bg-brand/8 text-ink" : "border-line bg-surface text-dim hover:border-line2 hover:text-ink"}`}>
            <Icon name="repo" className="w-4 h-4 text-muted" />
            <span className="truncate max-w-[150px]">{repoPick.size === 0 ? "All repositories" : `${repoPick.size} ${repoPick.size === 1 ? "repository" : "repositories"}`}</span>
            <Icon name="chevronDown" className="w-3.5 h-3.5 opacity-50" />
          </button>
          {repoDropOpen && (
            <div className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[240px] menu-pop max-h-72 overflow-auto">
              {filterRepoList.length === 0 && <p className="px-2.5 py-3 text-sm text-muted">No repositories{filters.project ? " in this project" : ""}.</p>}
              {repoPick.size > 0 && (
                <button type="button" onClick={() => setRepoPick(new Set())}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-brand hover:bg-surface2">
                  <Icon name="x" className="w-3.5 h-3.5" /> Clear ({repoPick.size})
                </button>
              )}
              {filterRepoList.map((r) => (
                <label key={r._id} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-dim hover:bg-surface2 cursor-pointer" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={repoPick.has(r._id)} onChange={() => toggleFilterRepo(r._id)} />
                  <Icon name="repo" className="w-3.5 h-3.5 text-muted shrink-0" />
                  <span className="truncate text-ink">{r.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <FilterSelect icon="folderOpen" value={filters.module} onChange={(v) => setFilter({ module: v })}
          options={[{ value: "", label: "All modules" }, ...MODULES.map((m) => ({ value: m, label: m }))]} />
        <FilterSelect icon="alert" value={filters.severity} onChange={(v) => setFilter({ severity: v })}
          options={[{ value: "", label: "All severities" }, ...["critical", "high", "medium", "low", "none"].map((s) => ({ value: s, label: SEVERITY[s] }))]} />
        <button onClick={expandAll} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Expand all</button>
        <button onClick={collapseAll} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Collapse all</button>
        <div className="flex-1" />
        <span className="text-xs text-muted">Showing <b className="text-ink">{num(data.filtered)}</b> of {num(data.total)} forms</span>
      </div>

      {/* colour legend */}
      <div className="flex items-center gap-4 flex-wrap text-[12px] text-dim mb-3.5">
        <b className="font-extrabold text-ink">Legend:</b>
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded lgd-fe" />Frontend — validation in the user's form (browser)</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded lgd-be" />Backend — validation on the server (API)</span>
      </div>

      {/* bulk action bar — one form or many: the per-form actions applied to the whole selection */}
      {!isSuper && picked.size > 0 && (
        <div className="flex items-center gap-3 flex-wrap px-3 py-2.5 mb-3.5 rounded-xl border border-brand/25 bg-brand/8">
          <span className="text-[13px] font-bold text-ink">
            {selForms.length} form{selForms.length > 1 ? "s" : ""} selected
            <span className="text-muted font-medium"> · {selFields} field{selFields !== 1 ? "s" : ""}</span>
          </span>
          {offPageIds.length > 0 && <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface2 border border-line text-dim">{selOnPage.length} on this page · {offPageIds.length} on other page{offPageIds.length === 1 ? "" : "s"}</span>}
          {picked.size < data.filtered && (
            <span className="inline-flex items-center gap-2 text-[12px]">
              {!allOnPage && data.rows.length > selOnPage.length && <button type="button" onClick={toggleAll} className="text-brand font-semibold underline underline-offset-2 hover:opacity-80">Select all {data.rows.length} on this page</button>}
              <button type="button" onClick={selectAllMatching} disabled={selectingAll} className="text-brand font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-50">{selectingAll ? "Selecting…" : `Select all ${num(data.filtered)} forms`}</button>
            </span>
          )}
          {picked.size >= data.filtered && data.filtered > data.rows.length && <span className="text-[12px] text-ok font-semibold">All {num(data.filtered)} forms selected</span>}
          <span className="inline-flex items-center gap-1.5">
            {selBy.open.length > 0 && <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface2 border border-line text-dim">● {selBy.open.length} open</span>}
            {selBy.resolved.length > 0 && <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-ok/10 text-ok">✓ {selBy.resolved.length} resolved</span>}
            {selBy.ignored.length > 0 && <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface2 border border-line text-muted">⊘ {selBy.ignored.length} ignored</span>}
          </span>
          <div className="ml-auto flex items-center gap-1.5 flex-wrap">
            <button onClick={clearSel} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Clear</button>
            <span className="w-px h-6 bg-line mx-0.5" />
            <button onClick={() => bulkStatus(toResolve, "resolved")} disabled={!toResolve.length} title={toResolve.length ? `Mark ${toResolve.length} form${toResolve.length === 1 ? "" : "s"} as resolved — validation added` : "Every selected form is already resolved"}
              className="px-3 py-1.5 rounded-lg bg-surface border border-ok/40 text-ok text-xs font-bold inline-flex items-center gap-1.5 hover:bg-ok/10 disabled:opacity-40 disabled:cursor-not-allowed">
              <Icon name="check" className="w-3.5 h-3.5" /> Mark resolved{selForms.length > 1 && <span className="font-semibold opacity-75">({toResolve.length})</span>}
            </button>
            <button onClick={() => bulkStatus(toIgnore, "ignored")} disabled={!toIgnore.length} title={toIgnore.length ? `Ignore ${toIgnore.length} form${toIgnore.length === 1 ? "" : "s"} — excluded from future scans` : "Every selected form is already ignored"}
              className="px-3 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-bold inline-flex items-center gap-1.5 hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed">
              <Icon name="ban" className="w-3.5 h-3.5" /> Ignore / skip{selForms.length > 1 && <span className="font-semibold opacity-75">({toIgnore.length})</span>}
            </button>
            {toReopen.length > 0 && (
              <button onClick={() => bulkStatus(toReopen, "open")} title={`Reopen ${toReopen.length} resolved or ignored form${toReopen.length === 1 ? "" : "s"}`}
                className="px-3 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-bold inline-flex items-center gap-1.5 hover:text-ink">
                <Icon name="refresh" className="w-3.5 h-3.5" /> Reopen{selForms.length > 1 && <span className="font-semibold opacity-75">({toReopen.length})</span>}
              </button>
            )}
            <span className="w-px h-6 bg-line mx-0.5" />
            <button onClick={() => genAiPrompt(selForms)} className="px-3 py-1.5 rounded-lg bg-surface border border-brand/40 text-brand text-xs font-bold inline-flex items-center gap-1.5 hover:bg-brand/10">
              <Bulb className="w-3.5 h-3.5" /> AI fix prompt{selForms.length > 1 && <span className="font-semibold opacity-75">({selForms.length})</span>}
            </button>
            <Menu trigger={<button className="px-3 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-bold inline-flex items-center gap-1.5 hover:text-ink" title="Export only the selected forms"><Icon name="download" className="w-3.5 h-3.5" /> Export <Icon name="chevronDown" className="w-3 h-3" /></button>}>
              <MenuLabel>Export the {selForms.length} selected form{selForms.length === 1 ? "" : "s"} as</MenuLabel>
              <MenuItem onClick={() => exportSelected("pdf")}><Icon name="printer" className="w-4 h-4" /> PDF document</MenuItem>
              <MenuItem onClick={() => exportSelected("xlsx")}><Icon name="download" className="w-4 h-4" /> Excel workbook</MenuItem>
              <MenuItem onClick={() => exportSelected("csv")}><Icon name="file" className="w-4 h-4" /> CSV file</MenuItem>
            </Menu>
            <span className="w-px h-6 bg-line mx-0.5" />
            <button onClick={() => askDelete(selForms)} className="px-3 py-1.5 rounded-lg bg-danger text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-105">
              <Icon name="trash" className="w-3.5 h-3.5" /> Delete selected{selForms.length > 1 && <span className="font-semibold opacity-90">({selForms.length})</span>}
            </button>
          </div>
        </div>
      )}

      {loading && Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="card card-pad mb-3.5">
          <Skeleton className="h-5 w-1/3 mb-3" />
          <Skeleton className="h-14 w-full" />
        </div>
      ))}

      {!loading && data.rows.map((form, gi) => {
        const closed = collapsed.has(form.id);
        // Resolved → green, ignored → slate; otherwise the cycling palette colour.
        const gc = form.status === "resolved" ? "34 197 94" : form.status === "ignored" ? "148 163 184" : PALETTE[gi % PALETTE.length];
        return (
          <div key={form.id} className={`fcard card mb-3.5 overflow-hidden${picked.has(form.id) ? " selcard" : ""}${closed ? " closed" : ""}${form.status === "ignored" ? " opacity-75" : ""}`}
            style={{ "--gc": gc, padding: 0 }}>
            {/* card header */}
            <div className="fhead flex items-center gap-3 px-4 py-3 cursor-pointer flex-wrap" onClick={() => toggleCollapse(form.id)}>
              {!isSuper && (
                <input type="checkbox" className="gcheck w-4 h-4 shrink-0 cursor-pointer" checked={picked.has(form.id)}
                  onClick={(e) => e.stopPropagation()} onChange={() => toggleForm(form.id)} title="Select this form" />
              )}
              <span className="gdot w-2.5 h-2.5 rounded-full shrink-0" />
              {isSuper && form.organization?.name && (
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold bg-brand/10 text-brand border border-brand/25 rounded-md px-2 py-0.5 shrink-0" title="Organisation">
                  <Icon name="globe" className="w-3 h-3" />{form.organization.name}
                </span>
              )}
              {form.status === "resolved" && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-ok bg-ok/12 border border-ok/30 rounded-md px-2 py-0.5 shrink-0"><Icon name="check" className="w-3 h-3" />Resolved</span>
              )}
              {form.status === "ignored" && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-muted bg-surface2 border border-line rounded-md px-2 py-0.5 shrink-0"><Icon name="ban" className="w-3 h-3" />Ignored</span>
              )}
              <span className={`text-[15px] font-extrabold whitespace-nowrap ${form.status === "ignored" ? "text-dim line-through" : form.status === "resolved" ? "text-dim" : "text-ink"}`}>{form.formName}</span>
              {form.formType && <span className="gtype text-[10.5px] font-extrabold px-2 py-0.5 rounded-full">{form.formType}</span>}
              <LibPill present={!!form.frontend?.present} library={form.frontend?.library} side="fe" />
              <LibPill present={!!form.backend?.present} library={form.backend?.library} side="be" />
              <span className="ml-auto text-[11.5px] font-bold text-dim whitespace-nowrap">{form.fieldCount} {form.fieldCount === 1 ? "field" : "fields"}</span>
              {!isSuper && (
                <>
                  {/* status menu — wrapped so its clicks don't toggle the card. */}
                  <span onClick={(e) => e.stopPropagation()} className="shrink-0">
                    <Menu trigger={
                      <button title="Set status" className="w-7 h-7 grid place-items-center rounded-lg border border-line bg-surface text-muted hover:text-ink">
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="5" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="12" cy="19" r=".6"/></svg>
                      </button>
                    }>
                      <MenuLabel>Status</MenuLabel>
                      {form.status === "open" ? (
                        <>
                          <MenuItem onClick={() => setFormStatus([form], "resolved")}><Icon name="check" className="w-4 h-4 text-ok" /> Mark resolved</MenuItem>
                          <MenuItem onClick={() => setFormStatus([form], "ignored")}><Icon name="ban" className="w-4 h-4 text-muted" /> Ignore / skip</MenuItem>
                        </>
                      ) : (
                        <MenuItem onClick={() => setFormStatus([form], "open")}><Icon name="refresh" className="w-4 h-4" /> {form.status === "resolved" ? "Reopen" : "Restore"}</MenuItem>
                      )}
                    </Menu>
                  </span>
                  <button onClick={(e) => { e.stopPropagation(); genAiPrompt([form]); }} title="Generate an AI fix prompt for this form"
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-brand/40 bg-surface text-brand text-[11px] font-bold hover:bg-brand/10 shrink-0">
                    <Bulb className="w-3.5 h-3.5" /> AI fix prompt
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); askDelete([form]); }} title="Delete this form"
                    className="w-7 h-7 grid place-items-center rounded-lg border border-line bg-surface text-muted hover:text-danger hover:border-danger/40 shrink-0">
                    <Icon name="trash" className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <span className="fchev w-7 h-7 grid place-items-center rounded-lg border border-line bg-surface text-muted shrink-0">
                <Icon name="chevronDown" className="w-3.5 h-3.5" />
              </span>
            </div>
            {/* card sub-line — project + module, then one labelled source pill per side */}
            <div className="fsub flex items-center gap-2 flex-wrap px-4 pb-3 text-[11.5px] text-dim">
              <span className="inline-flex items-center gap-1.5 bg-surface border border-line rounded-md px-2 py-0.5 font-semibold"><Icon name="projects" className="w-3 h-3 text-muted" />{form.projectName || form.project?.name || "—"}</span>
              <span className="inline-flex items-center bg-surface border border-line rounded-md px-2 py-0.5 font-semibold">{form.module}</span>
              {form.frontend?.present && <SrcPill side="fe" repositoryName={form.frontend.repositoryName} file={form.frontend.file} />}
              {form.backend?.present && <SrcPill side="be" repositoryName={form.backend.repositoryName} file={form.backend.file} />}
            </div>
            {/* status banner — resolved / ignored forms show this instead of the field detail */}
            {form.status !== "open" && (
              <div className={`flex items-center gap-2.5 px-4 py-2.5 border-t text-[12px] ${form.status === "resolved" ? "border-ok/25 bg-ok/8 text-ok" : "border-line bg-surface2 text-muted"}`}>
                <Icon name={form.status === "resolved" ? "check" : "ban"} className="w-4 h-4 shrink-0" />
                <span className="font-bold">{form.status === "resolved" ? "Resolved — validation added." : "Ignored — excluded from future scans; it won't be re-detected."}</span>
                {form.statusBy && <span className="text-muted font-medium">· {form.statusBy}</span>}
                {!isSuper && (
                  <button onClick={(e) => { e.stopPropagation(); setFormStatus([form], "open"); }}
                    className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-surface text-dim text-[11px] font-bold hover:text-ink shrink-0">
                    <Icon name="refresh" className="w-3.5 h-3.5" /> {form.status === "resolved" ? "Reopen" : "Restore"}
                  </button>
                )}
              </div>
            )}
            {/* fields — frontend vs backend side by side (open forms only) */}
            {!closed && form.status === "open" && (
              <div className="border-t border-line">
                <div className="hidden lg:grid grid-cols-[180px_1fr_1fr] gap-x-3.5 px-4 py-2 border-b border-line bg-surface2/60">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Field</span>
                  <span className="th-fe text-[10.5px] font-extrabold uppercase tracking-wide">Frontend validation</span>
                  <span className="th-be text-[10.5px] font-extrabold uppercase tracking-wide">Backend validation</span>
                </div>
                {form.fields.map((f, fi) => (
                  <div key={fi} className="fvrow grid grid-cols-1 lg:grid-cols-[180px_1fr_1fr] gap-3 lg:gap-x-3.5 px-4 py-3 border-b border-line/60 last:border-b-0">
                    <div className="flex flex-col gap-0.5 pt-0.5">
                      <span className="font-mono text-[13px] font-bold text-ink break-words">{f.fieldName}</span>
                      {f.label && f.label !== f.fieldName && <span className="text-[11.5px] text-muted">{f.label}</span>}
                      <TypePill type={f.type} />
                    </div>
                    <SidePanel v={f.frontend} side="fe" />
                    <SidePanel v={f.backend} side="be" />
                    {/* per-field improvement (severity + recommendation + rules to add + type standard) */}
                    <div className="lg:col-span-3">
                      <ImprovementBox severity={f.severity} suggestion={f.suggestion} standard={f.standard} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {!loading && data.rows.length === 0 && (
        <EmptyState icon="🔎" title="No form fields found" hint="Run a manual scan above to detect forms across your connected repositories." />
      )}

      {/* pagination */}
      {data.filtered > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-2 text-sm">
          <div className="flex items-center gap-2 text-muted">
            <span>Rows per page</span>
            <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
              {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <span className="hidden sm:inline">· Showing {num(start)}–{num(end)} of {num(data.filtered)} forms</span>
          </div>
          <div className="flex items-center gap-1">
            <button disabled={page === 1} onClick={() => setPage(1)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">«</button>
            <button disabled={page === 1} onClick={() => setPage(page - 1)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">‹</button>
            <span className="px-2 text-muted">Page {page} of {totalPages}</span>
            <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">›</button>
            <button disabled={page >= totalPages} onClick={() => setPage(totalPages)} className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">»</button>
          </div>
        </div>
      )}

      {/* delete confirmation */}
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title="Delete forms from the audit?">
        {confirm && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-danger/12 text-danger grid place-items-center shrink-0"><Icon name="trash" className="w-5 h-5" /></div>
              <p className="text-sm text-dim">
                You're about to remove <b className="text-ink">{confirm.ids.length} form{confirm.ids.length > 1 ? "s" : ""}</b> from this audit report. This only removes them from the report — a rescan will re-detect them if they still exist in the code.
              </p>
            </div>
            <div className="max-h-40 overflow-auto rounded-lg border border-line bg-bg p-2.5 text-sm">
              {confirm.forms.filter((f) => !f.offPage).map((f) => (
                <div key={f.id} className="flex justify-between gap-3 py-0.5">
                  <span className="text-ink font-medium truncate">{f.formName}</span>
                  <span className="text-muted text-xs shrink-0">{f.fieldCount || f.fields.length} fields</span>
                </div>
              ))}
              {confirm.forms.some((f) => f.offPage) && <div className="py-0.5 text-muted text-xs">… and {confirm.forms.filter((f) => f.offPage).length} form{confirm.forms.filter((f) => f.offPage).length === 1 ? "" : "s"} selected on other pages</div>}
            </div>
            <div className="flex justify-end gap-2.5 pt-1">
              <button onClick={() => setConfirm(null)} className="px-4 py-2 rounded-lg bg-surface2 border border-line text-dim text-sm font-semibold hover:text-ink">Cancel</button>
              <button onClick={doDelete} className="px-4 py-2 rounded-lg bg-danger text-white text-sm font-bold inline-flex items-center gap-2 hover:brightness-105">
                <Icon name="trash" className="w-4 h-4" /> Delete {confirm.ids.length} form{confirm.ids.length > 1 ? "s" : ""}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* AI fix prompt */}
      <Modal open={!!ai} onClose={() => setAi(null)} wide title="AI fix prompt">
        {ai && (ai.loading ? (
          <div className="py-10 flex flex-col items-center gap-3 text-muted"><Spinner /><span className="text-sm">Generating fix prompt for {ai.title}…</span></div>
        ) : ai.error ? (
          <p className="text-sm text-danger py-4">Could not generate the prompt: {ai.error}</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-brand/10 text-brand font-semibold"><Bulb className="w-3.5 h-3.5" /> {ai.title}</span>
              <span className="text-muted">{ai.refined ? "Refined by AI" : "Generated locally — AI not applied"}</span>
            </div>
            <div className="flex items-start gap-2 text-[12px] text-muted rounded-lg bg-surface2 border border-line px-3 py-2">
              <Icon name="shield" className="w-3.5 h-3.5 mt-0.5 text-ok shrink-0" />
              Suggestion only — this prompt does not change your code, and its rules forbid altering business logic.
            </div>
            <pre className="max-h-[52vh] overflow-auto rounded-xl border border-line bg-bg p-4 text-[12px] font-mono text-ink whitespace-pre-wrap break-words">{ai.markdown}</pre>
            <div className="flex justify-end gap-2.5">
              <button onClick={copyAi} className="btn-ghost inline-flex items-center gap-2">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/></svg>
                Copy prompt
              </button>
              <button onClick={downloadAi} className="btn-primary inline-flex items-center gap-2"><Icon name="download" className="w-4 h-4" /> Download .md</button>
            </div>
          </div>
        ))}
      </Modal>

      <RepoScanProgressModal
        open={scanOpen}
        status={scanStatus}
        repositories={scanRepoList}
        startedAt={scanStartedAt}
        onClose={() => setScanOpen(false)}
        onRetry={() => { setScanOpen(false); runScan(); }}
        metrics={(s) => [{ label: "forms", value: s.forms }, { label: "fields", value: s.fields }]}
      />
    </div>
  );
}
