import { useCallback, useEffect, useRef, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Spinner, Skeleton, Modal, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import DbAdvisorSchedules from "../components/DbAdvisorSchedules.jsx";
import RepoScanProgressModal from "../components/RepoScanProgressModal.jsx";
import { useOrgFilter } from "../components/orgColumn.jsx";

/* ---------------------------------------------------------------------------
 * Database Advisor — index suggestions from a project's connected repositories'
 * code (Mongoose + PostgreSQL/SQL). Read-only, org-isolated. Mark resolved /
 * skip (skipped = excluded from the next scan), server-side pagination + bulk.
 * ------------------------------------------------------------------------- */

const num = (v) => (v ?? 0).toLocaleString();
const pid = (p) => (p && typeof p === "object" ? p._id : p);
const STATUS_TABS = [["open", "Open"], ["all", "All"], ["resolved", "Resolved"], ["skipped", "Skipped"]];
const engineOf = (cmd) => (String(cmd || "").trim().toUpperCase().startsWith("CREATE INDEX") ? "PostgreSQL" : "MongoDB");
const impact = (sev) => (sev === "high" || sev === "critical" ? { cls: "bg-danger/15 text-danger", label: "High impact", bar: "danger" } : sev === "medium" ? { cls: "bg-warn/15 text-warn", label: "Medium", bar: "warn" } : { cls: "bg-surface2 text-dim border border-line", label: "Low", bar: "muted" });

function Copy({ text }) {
  const toast = useToast();
  return <button className="btn-ghost !py-1 !px-2.5 text-[12px]" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Copy failed"))}><Icon name="columns" className="w-3.5 h-3.5" /> Copy</button>;
}

export default function DatabaseAdvisor() {
  const toast = useToast();
  const confirm = useConfirm();
  const { isSuper, organizations, org, setOrg } = useOrgFilter();
  // Super admins view one organisation at a time (data stays isolated) — no
  // mixed "all organisations" view here. Default to the first organisation.
  const orgList = (organizations || []).filter((o) => !o.isDefault);
  const orgParam = isSuper ? (org !== "all" ? org : orgList[0]?._id) : undefined;

  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("open");
  const [sort, setSort] = useState("sev_high");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [picked, setPicked] = useState(new Set());
  const [ai, setAi] = useState(null); // AI fix-prompt dialog state

  // scan panel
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
  const [scanResult, setScanResult] = useState(null);
  const dropRef = useRef(null);
  const pollRef = useRef(null);

  useEffect(() => { api.get("/projects").then((r) => setProjects(r?.rows || r || [])).catch(() => {}); }, []);
  useEffect(() => { api.get("/repositories").then((r) => setRepos(r?.rows || r || [])).catch(() => {}); }, []);
  useEffect(() => { const f = (e) => { if (dropRef.current && !dropRef.current.contains(e.target)) setDropOpen(false); }; document.addEventListener("click", f); return () => document.removeEventListener("click", f); }, []);
  useEffect(() => () => clearTimeout(pollRef.current), []);

  // reset page + selection when filters change
  useEffect(() => { setPage(1); }, [statusFilter, projectFilter, sort, pageSize, orgParam]);
  useEffect(() => { setPicked(new Set()); }, [statusFilter, projectFilter, sort, page, pageSize, orgParam, reloadKey]);

  // summary
  useEffect(() => {
    api.get("/db-advisor/summary" + qs({ project: projectFilter, organization: orgParam })).then(setSummary).catch(() => setSummary(null));
  }, [projectFilter, orgParam, reloadKey]);

  // findings (index suggestions) — server-side pagination
  const reqId = useRef(0);
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    api.get("/db-advisor/findings" + qs({ kind: "index", status: statusFilter, sort, project: projectFilter, page, pageSize, organization: orgParam }))
      .then((r) => { if (id === reqId.current) { setRows(r?.rows || []); setTotal(r?.total || 0); } })
      .catch(() => { if (id === reqId.current) { setRows([]); setTotal(0); } })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [statusFilter, projectFilter, sort, page, pageSize, orgParam, reloadKey]);

  // ---- status changes (single + bulk) ----
  const setStatus = async (ids, status) => {
    if (!ids.length) return;
    try {
      await api.post("/db-advisor/status" + qs({ organization: orgParam }), { ids, status });
      toast.success(status === "resolved" ? "Marked resolved" : status === "skipped" ? "Skipped — excluded from the next scan" : "Reopened");
      setPicked(new Set()); setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // ---- AI Assistance (asks this org's own AI; falls back to the plain prompt) ----
  const genAiPrompt = async (ids, title) => {
    if (!ids.length) return;
    setAi({ loading: true, title });
    try {
      const res = await api.post("/db-advisor/ai-prompt" + qs({ organization: orgParam }), { ids });
      setAi({ loading: false, title, markdown: res.markdown || "", answer: res.answer || "", aiUsed: !!res.aiUsed, model: res.model || "", filename: res.filename || "add-index.md", count: res.count || ids.length });
    } catch (e) { setAi({ loading: false, title, error: e.message }); }
  };
  // ---- delete (single + bulk) ----
  const removeFindings = async (ids) => {
    if (!ids.length) return;
    const ok = await confirm({ title: `Delete ${ids.length} suggestion${ids.length > 1 ? "s" : ""}?`, message: "This removes the record now. A fresh scan will find it again — use Skip if you want it excluded for good.", danger: true, confirmText: "Delete" });
    if (!ok) return;
    try {
      await api.post("/db-advisor/bulk-delete" + qs({ organization: orgParam }), { ids });
      toast.success(`Deleted ${ids.length} suggestion${ids.length > 1 ? "s" : ""}`);
      setPicked(new Set()); setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Delete failed", e.message); }
  };

  // Copy/download the AI answer when present, otherwise the plain prompt.
  const aiText = () => (ai?.aiUsed && ai?.answer ? ai.answer : ai?.markdown) || "";
  const copyAi = () => navigator.clipboard.writeText(aiText()).then(() => toast.success(ai?.aiUsed ? "Answer copied" : "Prompt copied"), () => toast.error("Copy failed"));
  const downloadAi = () => {
    const url = URL.createObjectURL(new Blob([aiText()], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = ai.filename || "add-index.md"; a.click(); URL.revokeObjectURL(url);
    toast.success(`Downloaded ${ai.filename}`);
  };

  // ---- selection ----
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (idv) => setPicked((s) => { const n = new Set(s); n.has(idv) ? n.delete(idv) : n.add(idv); return n; });
  const toggleAll = () => setPicked((s) => { const n = new Set(s); if (allOnPage) rows.forEach((r) => n.delete(r.id)); else rows.forEach((r) => n.add(r.id)); return n; });

  // ---- scan ----
  const scanRepos = scanProject ? repos.filter((r) => String(pid(r.project)) === String(scanProject)) : repos;
  const toggleRepo = (idv) => setSelected((s) => { const n = new Set(s); n.has(idv) ? n.delete(idv) : n.add(idv); return n; });
  const onScanProject = (v) => { setScanProject(v); setSelected(new Set()); };
  const poll = useCallback(() => {
    api.get("/db-advisor/status" + qs({ organization: orgParam })).then((s) => {
      setScanStatus(s || null); // feeds the progress modal; nothing below changes
      if (s?.running) { pollRef.current = setTimeout(poll, 2500); }
      else {
        setScanning(false); setScanResult(s || null);
        if (s?.error) toast.error("Scan failed", s.error);
        else if (s?.failed?.length) toast.error("Scan finished with problems", `${s.failed.length} repositor${s.failed.length === 1 ? "y" : "ies"} could not be scanned — your existing findings were kept.`);
        else toast.success("Scan complete", `${num(s?.suggestions)} index suggestions found.`);
        setReloadKey((k) => k + 1);
      }
    }).catch(() => setScanning(false));
  }, [orgParam, toast]);
  const runScan = async () => {
    if (!selected.size) return;
    try {
      await api.post("/db-advisor/rescan", { project: scanProject || undefined, repositories: [...selected] });
      setScanning(true); setScanResult(null);
      // Open the progress modal on the same click. The repositories are captured
      // now because the picker can be changed while the scan runs.
      setScanRepoList(repos.filter((r) => selected.has(r._id)));
      setScanStatus({ running: true, message: "Starting…", repos: 0 });
      setScanStartedAt(Date.now());
      setScanOpen(true);
      toast.success("Scan started", "Analysing the selected repositories; this may take a minute.");
      pollRef.current = setTimeout(poll, 2500);
    } catch (e) { toast.error("Scan failed", e.message); }
  };

  const t = summary || {};
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pageWindow = () => { const out = []; const from = Math.max(1, page - 2), to = Math.min(totalPages, from + 4); for (let i = from; i <= to; i++) out.push(i); return out; };

  return (
    <div>
      <style>{SEG_STYLE}</style>
      <PageHeader
        title="Database Advisor"
        subtitle={isSuper
          ? "Platform oversight — view each organisation's index suggestions, one organisation at a time. You cannot scan, resolve, skip or delete."
          : "Index suggestions from your connected repositories' code (MongoDB + PostgreSQL / SQL). Read-only — it never touches your live database."}
        actions={isSuper ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-brand bg-brand/10 border border-brand/25 rounded-lg px-2.5 py-1.5">
            <Icon name="shield" className="w-3.5 h-3.5" /> Read-only
          </span>
        ) : null} />

      {/* plain-words help */}
      <div className="card card-pad mb-4 flex items-start gap-3 border-brand/25">
        <div className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0">💡</div>
        <div className="text-[12.5px] text-dim">
          <b className="text-ink">In plain words.</b> An <b className="text-ink">index</b> is a shortcut that lets the database find data fast — without one it reads every row (slow). We read your code, find searches with no matching shortcut, and give you the exact index to add. We only <b className="text-ink">suggest</b> — nothing is changed.
        </div>
      </div>

      {/* super-admin org selector (dropdown — one organisation at a time) */}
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

      {/* manual scan panel */}
      {!isSuper && (
        <div className="card card-pad mb-5">
          <div className="flex items-center gap-2 text-[13.5px] font-bold text-ink"><Icon name="scan" className="w-4 h-4 text-brand" /> Scan your repositories</div>
          <p className="text-xs text-muted mt-0.5 mb-2.5">Choose a project and its repositories, then scan. Only the repositories you pick are read.</p>
          <div className="flex items-start gap-2 mb-3.5 text-[12px] text-dim bg-info/8 border border-info/25 rounded-lg px-3 py-2">
            <Icon name="alert" className="w-4 h-4 text-info shrink-0 mt-0.5" />
            <span>Select only your <b className="text-ink">backend / API</b> repositories (where the database queries live). Don't pick frontend repositories — they have no database queries to analyse.</span>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="label">Project</label>
              <select className="input !w-52" value={scanProject} onChange={(e) => onScanProject(e.target.value)}><option value="">All projects</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
            </div>
            <div className="flex flex-col gap-1.5 flex-1 min-w-[280px]" ref={dropRef}>
              <label className="label">Repositories (select one or more)</label>
              <div className="relative">
                <div onClick={() => setDropOpen((o) => !o)} className={`min-h-[42px] flex flex-wrap items-center gap-1.5 bg-surface2 border rounded-lg px-2.5 py-1.5 cursor-pointer ${dropOpen ? "border-brand" : "border-line"}`}>
                  {selected.size === 0 && <span className="text-muted text-sm">Select repositories…</span>}
                  {[...selected].map((idv) => { const r = repos.find((x) => x._id === idv); return (<span key={idv} className="inline-flex items-center gap-1.5 bg-brand/12 border border-brand/30 text-brand rounded-md px-2 py-0.5 text-xs font-semibold"><Icon name="repo" className="w-3 h-3" />{r?.name || idv}<button onClick={(e) => { e.stopPropagation(); toggleRepo(idv); }} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button></span>); })}
                  <Icon name="chevronDown" className={`w-4 h-4 text-muted ml-auto transition ${dropOpen ? "rotate-180" : ""}`} />
                </div>
                {dropOpen && (
                  <div className="absolute z-40 top-[calc(100%+6px)] left-0 right-0 max-h-56 overflow-auto bg-surface border border-line rounded-xl shadow-xl p-1.5">
                    {scanRepos.length === 0 && <p className="px-2 py-3 text-sm text-muted">No repositories in this project.</p>}
                    {scanRepos.map((r) => (<label key={r._id} className="flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-surface2 cursor-pointer text-sm" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={selected.has(r._id)} onChange={() => toggleRepo(r._id)} /><Icon name="repo" className="w-3.5 h-3.5 text-muted" /><span className="text-ink">{r.name}</span></label>))}
                  </div>
                )}
              </div>
            </div>
            <button onClick={runScan} disabled={!selected.size || scanning} className="btn-primary h-[42px]">{scanning ? <Spinner className="w-4 h-4" /> : <Icon name="scan" className="w-4 h-4" />}{scanning ? "Analysing…" : selected.size ? `Scan ${selected.size} ${selected.size === 1 ? "repository" : "repositories"}` : "Scan repositories"}</button>
          </div>
        </div>
      )}

      {/* scan-result panel (failed repos → data kept) */}
      {!isSuper && scanResult?.failed?.length ? (
        <div className="card card-pad mb-5" style={{ borderLeft: "3px solid rgb(var(--c-warn))" }}>
          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-lg grid place-items-center bg-warn/20 text-warn font-black shrink-0">!</div>
            <div className="flex-1">
              <p className="font-bold text-ink text-[13.5px]">Scan finished with problems — {scanResult.scanned?.length || 0} of {(scanResult.scanned?.length || 0) + scanResult.failed.length} repositories scanned</p>
              <div className="mt-2 flex flex-col gap-1.5">
                {(scanResult.scanned || []).map((n) => <div key={n} className="flex items-center gap-2 text-[12.5px]"><span className="text-ok font-bold">✓</span><b className="text-ink">{n}</b><span className="text-muted">scanned</span></div>)}
                {scanResult.failed.map((f) => <div key={f.name} className="flex items-center gap-2 text-[12.5px]"><span className="text-danger font-bold">✕</span><b className="text-ink">{f.name}</b><span className="text-danger">{f.error}</span></div>)}
              </div>
              {scanResult.keptProjects?.length ? <p className="mt-2 text-[12px] text-dim">Existing findings for <b className="text-ink">{scanResult.keptProjects.join(", ")}</b> were kept — nothing was overwritten.</p> : null}
            </div>
            <button onClick={() => setScanResult(null)} className="text-muted hover:text-ink"><Icon name="x" className="w-4 h-4" /></button>
          </div>
        </div>
      ) : null}

      {/* Scheduled scans (recurring) */}
      <DbAdvisorSchedules projects={projects} repos={repos} orgParam={orgParam} isSuper={isSuper} />

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        {loading && !summary ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="card card-pad"><Skeleton className="h-4 w-20" /><Skeleton className="h-7 w-16 mt-3" /></div>) : (
          <>
            <Kpi label="Repositories scanned" value={num(t.repositories)} />
            <Kpi label="Tables & collections" value={num(t.collections)} />
            <Kpi label="Indexes to add" value={num(t.open)} tone="text-brand" />
            <Kpi label="High impact" value={num(t.high)} tone="text-danger" />
          </>
        )}
      </div>

      {/* toolbar: select-all + status filter + counts */}
      <div className="flex items-center gap-3 flex-wrap mb-2">
        {!isSuper && <label className="inline-flex items-center gap-2 text-[12.5px] text-dim font-medium"><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={allOnPage} onChange={toggleAll} /> Select all</label>}
        <div className="seg-tabs">{STATUS_TABS.map(([v, l]) => <button key={v} onClick={() => setStatusFilter(v)} className={statusFilter === v ? "on" : ""}>{l}</button>)}</div>
        <FilterSelect icon="sortArrows" value={sort} onChange={setSort} width="min-w-[190px]"
          options={[{ value: "sev_high", label: "Severity — high first" }, { value: "sev_low", label: "Severity — low first" }, { value: "name", label: "Name (A–Z)" }, { value: "newest", label: "Newest scan" }]} />
        <span className="text-[11.5px] text-dim">Open <b className="text-ink">{num(t.open)}</b></span>
        <span className="text-[11.5px] text-dim">Resolved <b className="text-ink">{num(t.resolved)}</b></span>
        <span className="text-[11.5px] text-dim">Skipped <b className="text-ink">{num(t.skipped)}</b></span>
        <select className="input !w-48 ml-auto" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="">All projects</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select>
      </div>

      {/* bulk bar */}
      {!isSuper && picked.size > 0 && (
        <div className="flex items-center gap-2.5 flex-wrap bg-brand/10 border border-brand/25 rounded-xl px-4 py-2.5 mb-3">
          <span className="font-bold text-ink text-[13px]">{picked.size} selected</span>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px] text-ok" onClick={() => setStatus([...picked], "resolved")}>✓ Mark resolved</button>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px] text-warn" onClick={() => setStatus([...picked], "skipped")}>⊘ Skip (exclude from next scan)</button>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px]" onClick={() => setStatus([...picked], "open")}>↩ Reopen</button>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px] text-brand" onClick={() => genAiPrompt([...picked], `${picked.size} suggestions`)}>🤖 AI Fix Prompt</button>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px] text-danger" onClick={() => removeFindings([...picked])}><Icon name="trash" className="w-3.5 h-3.5" /> Delete</button>
          <button className="btn-ghost !py-1.5 !px-3 text-[12.5px] text-muted ml-auto" onClick={() => setPicked(new Set())}>✕ Clear</button>
        </div>
      )}

      {/* suggestion cards */}
      {loading ? <Skeleton className="h-40 w-full" /> : rows.length === 0 ? (
        <div className="card card-pad text-sm text-muted">{statusFilter === "open" ? (isSuper ? "No open index suggestions for this organisation." : "No open index suggestions — scan a project's repositories to analyse them.") : `No ${statusFilter} suggestions.`}</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {rows.map((s) => {
            const im = impact(s.severity);
            const eng = engineOf(s.command);
            const sel = picked.has(s.id);
            return (
              <div key={s.id} className={`card card-pad ${sel ? "ring-2 ring-brand" : ""} ${s.status === "skipped" ? "opacity-70" : ""}`} style={{ borderLeft: `3px solid rgb(var(--c-${s.status === "resolved" ? "ok" : s.status === "skipped" ? "muted" : im.bar}))` }}>
                <div className="flex gap-3">
                  {!isSuper && <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))] mt-1 shrink-0" checked={sel} onChange={() => toggle(s.id)} />}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <span className="font-mono font-extrabold text-[14px] text-ink">{s.collection}</span>
                      {s.status === "resolved" ? <span className="text-[9.5px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-ok/15 text-ok">✓ Resolved</span>
                        : s.status === "skipped" ? <span className="text-[9.5px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-surface2 text-muted border border-line">⊘ Skipped</span>
                        : <span className={`text-[9.5px] font-extrabold uppercase px-2 py-0.5 rounded-full ${im.cls}`}>{im.label}</span>}
                      <span className={`text-[9.5px] font-extrabold uppercase px-2 py-0.5 rounded ${eng === "PostgreSQL" ? "bg-info/12 text-info" : "bg-ok/12 text-ok"}`}>{eng}</span>
                      {s.status !== "open" && s.statusBy ? <span className="ml-auto text-[11px] font-mono text-muted">by {s.statusBy}{s.statusAt ? ` · ${new Date(s.statusAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span> : null}
                    </div>
                    <p className="text-[12.5px] text-dim mb-2">{s.detail}</p>
                    <div className="bg-surface2 border border-line rounded-lg px-3 py-2 font-mono text-[12px] text-ink overflow-x-auto">{s.command}</div>
                    {s.file && (
                      <div className="inline-flex items-center gap-1.5 mt-2 bg-info/8 border border-info/25 rounded-lg px-2.5 py-1.5 text-[11.5px]" title="The file and line in your repository where this query is written — open it there to add the index.">
                        <Icon name="file" className="w-3.5 h-3.5 text-info shrink-0" />
                        <span className="font-semibold text-dim">Found in your code:</span>
                        <span className="font-mono font-bold text-ink">{s.file}</span>
                        {s.line ? <span className="text-muted">· line {s.line}</span> : null}
                      </div>
                    )}
                    <div className="flex items-center gap-2 mt-2">
                      {!isSuper && (s.status === "open" ? (
                        <><button className="btn-ghost !py-1 !px-2.5 text-[12px] text-ok" onClick={() => setStatus([s.id], "resolved")}>✓ Mark resolved</button>
                          <button className="btn-ghost !py-1 !px-2.5 text-[12px] text-warn" onClick={() => setStatus([s.id], "skipped")}>⊘ Skip</button></>
                      ) : (
                        <button className="btn-ghost !py-1 !px-2.5 text-[12px]" onClick={() => setStatus([s.id], "open")}>↩ {s.status === "skipped" ? "Restore" : "Reopen"}</button>
                      ))}
                      {!isSuper && <button className="btn-ghost !py-1 !px-2.5 text-[12px] text-brand" onClick={() => genAiPrompt([s.id], s.collection)}>🤖 AI Fix Prompt</button>}
                      {!isSuper && <button className="btn-ghost !py-1 !px-2.5 text-[12px] text-danger" onClick={() => removeFindings([s.id])}><Icon name="trash" className="w-3.5 h-3.5" /> Delete</button>}
                      {s.status === "skipped" && <span className="text-[11px] text-muted">Excluded from the next scan.</span>}
                      <span className="ml-auto"><Copy text={s.command} /></span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* pager */}
      {total > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap mt-4 text-[12.5px] text-dim">
          <span>Showing <b className="text-ink">{start}–{end}</b> of <b className="text-ink">{num(total)}</b></span>
          <div className="inline-flex gap-1">
            <button className="pgbtn" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
            {pageWindow().map((p) => <button key={p} className={`pgbtn ${p === page ? "on" : ""}`} onClick={() => setPage(p)}>{p}</button>)}
            <button className="pgbtn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>›</button>
          </div>
          <span>Per page <select className="input !w-20 !py-1 !inline-block" value={pageSize} onChange={(e) => setPageSize(+e.target.value)}>{[5, 10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}</select></span>
        </div>
      )}

      {/* AI Assistance dialog */}
      <Modal open={!!ai} onClose={() => setAi(null)} wide
        title={<span className="inline-flex items-center gap-2">🤖 AI Fix Prompt {ai?.count > 1 ? `— ${ai.count} suggestions` : ai?.title ? `— ${ai.title}` : ""}</span>}
        footer={ai && !ai.loading && !ai.error ? (
          <>
            <button className="btn-ghost" onClick={() => setAi(null)}>Close</button>
            <button className="btn-ghost" onClick={downloadAi}><Icon name="download" className="w-4 h-4" /> Download .md</button>
            <button className="btn-primary" onClick={copyAi}>{ai?.aiUsed ? "Copy answer" : "Copy prompt"}</button>
          </>
        ) : null}>
        {ai?.loading ? (
          <div className="py-10 text-center text-muted text-sm"><Spinner className="w-4 h-4" /> RepoGuard AI is preparing your fix…</div>
        ) : ai?.error ? (
          <p className="text-danger text-sm">{ai.error}</p>
        ) : ai?.aiUsed ? (
          <>
            <p className="text-[12.5px] text-dim mb-2.5">Generated by <b className="text-ink">your organisation's AI</b>. It only suggests the index — nothing in your code or database is changed.</p>
            <pre className="bg-surface2 border border-line rounded-lg p-4 font-mono text-[12px] text-ink whitespace-pre-wrap max-h-[52vh] overflow-auto leading-relaxed">{ai?.answer}</pre>
            <p className="text-[11px] text-muted mt-2.5 flex items-center gap-1.5 flex-wrap">
              <span>✨ Generated by your organisation's AI</span>
              {ai?.model ? <><span>·</span><span>Model <b className="text-dim">{ai.model}</b></span></> : null}
              <span>·</span><span>logged to <b className="text-dim">AI Cost &amp; Usage</b></span>
            </p>
          </>
        ) : (
          <>
            <div className="flex items-start gap-2.5 bg-warn/8 border border-warn/25 rounded-lg px-3.5 py-3 mb-3 text-[12.5px] text-dim">
              <Icon name="alert" className="w-4 h-4 text-warn shrink-0 mt-0.5" />
              <span><b className="text-ink">AI Assistance is off for your organisation.</b> An admin can switch it on and add a key in <b className="text-ink">AI Settings</b>. Until then, copy the ready-to-paste prompt below into your own AI tool.</span>
            </div>
            <pre className="bg-surface2 border border-line rounded-lg p-4 font-mono text-[12px] text-ink whitespace-pre-wrap max-h-[52vh] overflow-auto leading-relaxed">{ai?.markdown}</pre>
          </>
        )}
      </Modal>

      <RepoScanProgressModal
        open={scanOpen}
        status={scanStatus}
        repositories={scanRepoList}
        startedAt={scanStartedAt}
        verb="Analysing"
        onClose={() => setScanOpen(false)}
        onRetry={() => { setScanOpen(false); runScan(); }}
        metrics={(s) => [
          { label: "index suggestions", value: s.suggestions },
          { label: "query findings", value: s.findings },
        ]}
      />
    </div>
  );
}

function Kpi({ label, value, tone = "text-ink" }) {
  return (<div className="card card-pad"><p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</p><p className={`text-[24px] font-bold mt-1.5 leading-none ${tone}`}>{value}</p></div>);
}

const SEG_STYLE = `
.seg-tabs{display:inline-flex;background:rgb(var(--c-surface2));border:1px solid rgb(var(--c-line));border-radius:10px;padding:2px}
.seg-tabs button{border:0;background:transparent;color:rgb(var(--c-dim));font-size:12.5px;font-weight:700;padding:6px 13px;border-radius:8px;cursor:pointer}
.seg-tabs button:hover{color:rgb(var(--c-ink))}
.seg-tabs button.on{background:rgb(var(--c-accent));color:#fff}
.pgbtn{min-width:30px;height:30px;border:1px solid rgb(var(--c-line));background:rgb(var(--c-surface));color:rgb(var(--c-dim));border-radius:8px;font-weight:700;cursor:pointer}
.pgbtn.on{background:rgb(var(--c-accent));border-color:rgb(var(--c-accent));color:#fff}
.pgbtn:disabled{opacity:.4;cursor:default}
`;
