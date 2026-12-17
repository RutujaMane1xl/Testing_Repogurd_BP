// error-hub-integration@1.1.0 — updated for error-hub-integration@1.2.0
import { useCallback, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Field, Badge, Spinner, ErrorText, Modal, Select, useToast, useConfirm, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// Error Hub — where RepoGuard's own errors go: Connection · Logs · Retention.
// Super admin only (the platform owner): the nav entry is in the super-only
// Platform group, this page redirects anyone else, and every /api/error-hub
// route answers 403 to them. Capturing errors is NOT restricted — every user's
// errors are stored and sent.

const TABS = [["connection", "Connection"], ["logs", "Logs"], ["retention", "Retention"]];
const LEVELS = ["fatal", "error", "warning", "info"];
const LEVEL_TONE = { fatal: "red", error: "red", warning: "yellow", info: "blue" };
const STATUS = { sent: ["green", "Sent"], failed: ["red", "Failed"], pending: ["yellow", "Pending"], skipped: ["gray", "Skipped"] }; // skipped: error-hub-integration@1.2.0 (20 Nov)
// error-hub-integration@1.2.0 — tags.kind values for the Logs filter (§2.1)
const KINDS = ["onerror", "unhandledrejection", "boundary", "console.error", "console.warn", "http", "slow", "job", "startup", "chunk", "uncaught"];
const when = (d) => (d ? new Date(d).toLocaleString() : "—");
// error-hub-integration@1.2.0 — the capture sources added in 1.2.0, each switchable.
const SOURCES = [
  ["handled", "Handled errors", "errors a catch swallows, reported with reportHandled()"],
  ["console", "Console errors", "console.error → warning, console.warn → info (server and browser)"],
  ["httpRules", "4xx / 503 rules", "404 on /api, 401/403 and 400 spikes, 503 outside maintenance"],
  ["slowRequests", "Slow requests", "requests still running after the threshold, blocked event loop"],
  ["browserApi", "Browser API failures", "network errors and 502/503/504 the backend could not report"],
];

export default function ErrorHub() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get("tab")) ? params.get("tab") : "connection";
  const [cfg, setCfg] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get("/error-hub/settings").then(setCfg).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  // Belt and braces: the nav hides this and the API returns 403, but only a
  // super admin should ever render the page at all.
  if (!user?.isSuperAdmin) return <Navigate to="/" replace />;

  const goTab = (k) => { const p = new URLSearchParams(params); p.set("tab", k); setParams(p, { replace: true }); };

  return (
    <div>
      <PageHeader title="Error Hub"
        subtitle="Send RepoGuard's own errors — API, background jobs and browser — to the central Error Hub console." />

      <div className="flex gap-1 border-b border-line mb-5 overflow-x-auto">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => goTab(k)}
            className={`px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition ${tab === k ? "border-brand text-brand" : "border-transparent text-dim hover:text-ink"}`}>
            {label}
            {k === "logs" && cfg?.counts?.failed > 0 && <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-danger/15 text-danger">{cfg.counts.failed} failed</span>}
          </button>
        ))}
      </div>

      {!cfg
        ? <div className="h-64 grid place-items-center">{error ? <ErrorText>{error}</ErrorText> : <Spinner />}</div>
        : tab === "connection" ? <ConnectionTab cfg={cfg} onSaved={setCfg} reload={load} />
        : tab === "logs" ? <LogsTab cfg={cfg} reload={load} />
        : <RetentionTab cfg={cfg} onSaved={setCfg} />}
    </div>
  );
}

/* ── Connection ─────────────────────────────────────────────────────────── */

const formFrom = (c) => ({
  endpoint: c.endpoint || "", apiKey: "", environment: c.environment || c.defaults.environment,
  service: c.service || "", release: c.release || c.defaults.release || "", levels: c.levels?.length ? c.levels : ["fatal", "error", "warning"],
  // "Default on once a key is saved."
  enabled: c.hasKey ? !!c.enabled : true,
  // error-hub-integration@1.2.0
  captureSources: { ...(c.captureSources || {}) },
  slowRequestSeconds: String(c.slowRequestSeconds ?? 30),
  sharedHelpers: (c.sharedHelpers || []).join("\n"),
  moduleMap: c.moduleMap || "",
  maskUserEmail: !!c.maskUserEmail,
  enabledReason: "", // error-hub-integration@1.3.0 — sent to Error Hub only when Enabled changes
});

function ConnectionTab({ cfg, onSaved, reload }) {
  const toast = useToast();
  const [form, setForm] = useState(() => formFrom(cfg));
  const [fieldErr, setFieldErr] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(cfg.lastTest);
  const [showKey, setShowKey] = useState(false);
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setFieldErr((e) => ({ ...e, [k]: undefined })); };

  // Mirrors the server's rules so the obvious mistakes show before a round trip.
  const validate = () => {
    const e = {};
    const url = form.endpoint.trim();
    if (!url) e.endpoint = "The endpoint URL is required.";
    else if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) e.endpoint = "Must start with https:// — http:// only for localhost or 127.0.0.1.";
    const key = form.apiKey.trim();
    if (!key && !cfg.hasKey) e.apiKey = "The secret API key is required.";
    else if (key && !key.startsWith("cem_live_")) e.apiKey = "The key must start with cem_live_.";
    if (form.service.length > 100) e.service = "At most 100 characters.";
    if (form.release.length > 100) e.release = "At most 100 characters.";
    if (!form.levels.length) e.levels = "Choose at least one level.";
    // error-hub-integration@1.2.0
    const secs = Number(form.slowRequestSeconds);
    if (!Number.isInteger(secs) || secs < 5 || secs > 600) e.slowRequestSeconds = "Enter whole seconds from 5 to 600.";
    if (form.moduleMap.length > 2000) e.moduleMap = "At most 2,000 characters.";
    setFieldErr(e);
    return !Object.keys(e).length;
  };

  const body = () => {
    const b = { endpoint: form.endpoint.trim(), environment: form.environment, service: form.service.trim(), release: form.release.trim(), levels: form.levels, enabled: form.enabled };
    // error-hub-integration@1.2.0
    Object.assign(b, { captureSources: form.captureSources, slowRequestSeconds: Number(form.slowRequestSeconds), sharedHelpers: form.sharedHelpers.split("\n").map((v) => v.trim()).filter(Boolean), moduleMap: form.moduleMap, maskUserEmail: form.maskUserEmail });
    // Empty key = keep the saved one; never sent as "erase it".
    if (form.apiKey.trim()) b.apiKey = form.apiKey.trim();
    if (form.enabled !== !!cfg.enabled && form.enabledReason.trim()) b.enabledReason = form.enabledReason.trim(); // error-hub-integration@1.3.0
    return b;
  };

  const save = async () => {
    setError("");
    if (!validate()) return;
    setSaving(true);
    try {
      const d = await api.put("/error-hub/settings", body());
      onSaved(d);
      setForm(formFrom(d));
      toast.success("Saved", d.enabled ? "Errors are being sent to Error Hub." : "Error Hub is switched off — errors are stored locally only.");
      // error-hub-integration@1.3.0 (§4.1) — Error Hub could not be told; the Save itself still worked.
      if (d.statusReport && !d.statusReport.ok) toast.error(d.enabled ? "Saved. Error Hub could not be told that sending is on." : "Saved. Error Hub could not be told that sending is off.", d.statusReport.message);
    } catch (e) {
      if (e.data?.fields) setFieldErr(e.data.fields);
      setError(e.message);
    } finally { setSaving(false); }
  };

  const sendTest = async () => {
    setError("");
    if (!validate()) return;
    setTesting(true);
    try {
      const r = await api.post("/error-hub/test", body());
      setTest(r);
      reload();
    } catch (e) {
      if (e.data?.fields) setFieldErr(e.data.fields);
      setError(e.message);
    } finally { setTesting(false); }
  };

  const toggleLevel = (l) => set("levels", form.levels.includes(l) ? form.levels.filter((x) => x !== l) : LEVELS.filter((x) => x === l || form.levels.includes(x)));

  return (
    <Card pad={false}>
      <div className="px-4 py-3.5 border-b border-line flex items-center gap-2">
        <Icon name="send" className="w-4 h-4 text-brand" />
        <p className="text-sm font-semibold text-ink">Connection</p>
        <span className="ml-auto"><Badge tone={cfg.enabled && cfg.hasKey ? "green" : "slate"}>{cfg.enabled && cfg.hasKey ? "Sending" : "Not sending"}</Badge></span>
      </div>

      <div className="p-4 grid md:grid-cols-2 gap-4">
        <Field label="Endpoint URL" required error={fieldErr.endpoint} className="md:col-span-2" hint="The Error Hub logs endpoint, e.g. https://errorhub.example.com/api/v1/logs.">
          <input className={`${inputCls(!!fieldErr.endpoint)} font-mono text-xs`} value={form.endpoint} onChange={(e) => set("endpoint", e.target.value)} placeholder="https://…" />
        </Field>

        <Field label="Secret API Key" required={!cfg.hasKey} error={fieldErr.apiKey} className="md:col-span-2"
          hint={cfg.hasKey ? `Saved: ${cfg.keyPreview} — leave empty to keep it.` : "Starts with cem_live_. Stored encrypted, never shown again."}>
          <div className="flex gap-2">
            <input className={`${inputCls(!!fieldErr.apiKey)} font-mono text-xs`} type={showKey ? "text" : "password"} autoComplete="new-password"
              value={form.apiKey} onChange={(e) => set("apiKey", e.target.value)} placeholder={cfg.hasKey ? cfg.keyPreview : "cem_live_…"} />
            <button type="button" className="btn-ghost text-xs shrink-0" onClick={() => setShowKey((s) => !s)}>{showKey ? "Hide" : "Show"}</button>
          </div>
        </Field>

        <Field label="Environment" error={fieldErr.environment}>
          <Select value={form.environment} onChange={(v) => set("environment", v)}
            options={["production", "staging", "development"].map((v) => ({ value: v, label: v }))} />
        </Field>
        <Field label="Service" error={fieldErr.service} hint={cfg.serviceDefaults ? `Optional — left empty, server errors use ${cfg.serviceDefaults.api} and browser errors ${cfg.serviceDefaults.web}.` : "Optional — which part of the app, e.g. repoguard-api."}>
          <input className={inputCls(!!fieldErr.service)} maxLength={100} value={form.service} onChange={(e) => set("service", e.target.value)} />
        </Field>
        <Field label="Release" error={fieldErr.release} hint={cfg.defaults.build
          ? `Leave empty (or ${cfg.defaults.release || "the app version"}) to send this build's commit, ${cfg.defaults.build}. Type a value only to override it.${cfg.releaseInUse ? ` Sending now: ${cfg.releaseInUse}.` : ""}`
          : cfg.defaults.release ? `Optional — the app version is ${cfg.defaults.release}.` : "Optional."}>
          <input className={inputCls(!!fieldErr.release)} maxLength={100} value={form.release} onChange={(e) => set("release", e.target.value)} />
        </Field>
        <Field label="Send these levels" error={fieldErr.levels} hint="Other levels are still stored here, just not sent.">
          <div className="flex flex-wrap gap-4 pt-2">
            {LEVELS.map((l) => (
              <label key={l} className="flex items-center gap-2 text-sm text-dim cursor-pointer">
                <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.levels.includes(l)} onChange={() => toggleLevel(l)} />{l}
              </label>
            ))}
          </div>
        </Field>
        <label className="md:col-span-2 flex items-center gap-2.5 text-sm text-dim cursor-pointer">
          <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          Enabled — send captured errors to Error Hub
          <span className="text-[11px] text-muted">(switched off, errors are still stored here)</span>
        </label>
        {/* error-hub-integration@1.3.0 (§4.1) — why Enabled was changed; shown to Error Hub's Integration Status */}
        {cfg.hasKey && form.enabled !== !!cfg.enabled && (
          <div className="md:col-span-2">
            <input className={inputCls(false)} maxLength={300} placeholder={form.enabled ? "Reason for turning sending back on (optional) — shown in Error Hub" : "Reason for turning sending off (optional) — shown in Error Hub"}
              value={form.enabledReason} onChange={(e) => set("enabledReason", e.target.value)} aria-label="Reason" />
          </div>
        )}
        {/* error-hub-integration@1.2.0 — "Mask user email" (rule 7) */}
        <label className="md:col-span-2 flex items-center gap-2.5 text-sm text-dim cursor-pointer">
          <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.maskUserEmail} onChange={(e) => set("maskUserEmail", e.target.checked)} />
          Mask user email
          <span className="text-[11px] text-muted">(sent as r***@example.com)</span>
        </label>

        {/* error-hub-integration@1.2.0 — capture sources and their options */}
        <div className="md:col-span-2 border-t border-line pt-4">
          <p className="text-sm font-semibold text-ink">Capture sources</p>
          <p className="text-[12px] text-muted mt-0.5">Added in integration 1.2.0. Each one is rate-limited (same error once per 10 s, at most 60 a minute). All off = exactly as 1.1.0.</p>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2 mt-3">
            {SOURCES.map(([k, label, hint]) => (
              <label key={k} className="flex items-start gap-2 text-sm text-dim cursor-pointer">
                <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4 mt-0.5" checked={form.captureSources[k] !== false}
                  onChange={(e) => set("captureSources", { ...form.captureSources, [k]: e.target.checked })} />
                <span>{label}<span className="block text-[11px] text-muted">{hint}</span></span>
              </label>
            ))}
          </div>
        </div>
        <Field label="Slow request threshold (seconds)" error={fieldErr.slowRequestSeconds} hint="A request still running after this is reported as a warning. It is never stopped.">
          <input className={inputCls(!!fieldErr.slowRequestSeconds)} inputMode="numeric" value={form.slowRequestSeconds} onChange={(e) => set("slowRequestSeconds", e.target.value)} />
        </Field>
        <Field label="Shared helper files" error={fieldErr.sharedHelpers} hint="One per line, * allowed. Never named as the file that caused an error.">
          <textarea className={`${inputCls(!!fieldErr.sharedHelpers)} font-mono text-xs`} rows={3} value={form.sharedHelpers} onChange={(e) => set("sharedHelpers", e.target.value)}
            placeholder={(cfg.helperDefaults || []).join("\n")} />
        </Field>
        <Field label="Module map" error={fieldErr.moduleMap} className="md:col-span-2" hint={'Optional — one "path prefix → module" per line, e.g. src/routes/billing* → billing. Sent as tags.module.'}>
          <textarea className={`${inputCls(!!fieldErr.moduleMap)} font-mono text-xs`} rows={3} value={form.moduleMap} onChange={(e) => set("moduleMap", e.target.value)}
            placeholder="src/routes/billing* → billing" />
        </Field>
        <div className="md:col-span-2"><ErrorText>{error}</ErrorText></div>
      </div>

      <div className="px-4 py-3 border-t border-line flex items-center justify-end gap-2 flex-wrap">
        <button className="btn-ghost text-sm" onClick={() => { setForm(formFrom(cfg)); setFieldErr({}); setError(""); }}>Cancel</button>
        <button className="btn-ghost text-sm inline-flex items-center gap-2" onClick={sendTest} disabled={testing}>{testing ? <Spinner /> : <Icon name="send" className="w-4 h-4" />} Send Test</button>
        <button className="btn-primary text-sm inline-flex items-center gap-2" onClick={save} disabled={saving}>{saving ? <Spinner /> : <Icon name="check" className="w-4 h-4" />} Save</button>
      </div>

      <div className="px-4 py-3 border-t border-line text-[12.5px] text-dim flex flex-wrap gap-x-6 gap-y-1.5">
        <span>Last test: {test
          ? <><span className={test.ok ? "text-ok font-semibold" : "text-danger font-semibold"}>{test.ok ? "202 Accepted" : test.message || `HTTP ${test.status}`}</span> <span className="text-muted">· {relativeTime(test.at)}</span></>
          : <span className="text-muted">never</span>}</span>
        <span>Last successful send: <span className="text-ink">{cfg.lastSentAt ? relativeTime(cfg.lastSentAt) : "never"}</span></span>
        <span>Failed: <span className={cfg.counts.failed ? "text-danger font-semibold" : "text-ink"}>{cfg.counts.failed}</span></span>
        <span>Pending: <span className={cfg.counts.pending ? "text-warn font-semibold" : "text-ink"}>{cfg.counts.pending}</span></span>
        {/* error-hub-integration@1.2.0 — rows kept while the database was unreachable */}
        {cfg.buffered ? <span>Buffered (database was down): <span className="text-warn font-semibold">{cfg.buffered}</span></span> : null}
      </div>
    </Card>
  );
}

/* ── Logs ───────────────────────────────────────────────────────────────── */

function LogsTab({ cfg, reload }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useState({ status: "", level: "", kind: "" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [view, setView] = useState(null);
  const refresh = () => { setRefreshKey((k) => k + 1); reload(); };

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) => api.get("/error-hub/logs" + qs({ page, pageSize, sort, dir, q, status: filters.status, level: filters.level, kind: filters.kind })),
    [filters]
  );

  const remove = async (r) => {
    if (!(await confirm({ title: "Delete this log?", message: "It is removed from this list only — Error Hub keeps its own copy.", confirmText: "Delete", danger: true }))) return;
    try { await api.del(`/error-hub/logs/${r._id}`); toast.success("Deleted"); refresh(); } catch (e) { toast.error("Delete failed", e.message); }
  };
  const removeMany = async (ids, clear) => {
    if (!(await confirm({ title: `Delete ${ids.length} log${ids.length === 1 ? "" : "s"}?`, message: "They are removed from this list only — Error Hub keeps its own copy.", confirmText: "Delete selected", danger: true }))) return;
    try { const r = await api.post("/error-hub/logs/delete", { ids }); toast.success(`Deleted ${r.deleted}`); clear(); refresh(); } catch (e) { toast.error("Delete failed", e.message); }
  };
  const retryFailed = async () => {
    try { const r = await api.post("/error-hub/logs/retry-failed"); toast.success("Queued", `${r.queued} failed log${r.queued === 1 ? "" : "s"} will be sent again.`); refresh(); } catch (e) { toast.error("Retry failed", e.message); }
  };

  const columns = [
    { key: "occurredAt", header: "Occurred", sortable: true, exportValue: (r) => when(r.occurredAt),
      render: (r) => <span className="text-muted whitespace-nowrap" title={when(r.occurredAt)}>{relativeTime(r.occurredAt)}</span> },
    { key: "level", header: "Level", sortable: true, render: (r) => <Badge tone={LEVEL_TONE[r.level]}>{r.level}</Badge> },
    { key: "message", header: "Message", className: "max-w-md",
      render: (r) => {
        const req = r.payload?.request;
        return (
          <div className="min-w-0">
            <p className="text-ink truncate" title={r.message}>{r.message}</p>
            {req && <p className="text-muted text-xs font-mono truncate">{[req.method, req.url, req.status].filter(Boolean).join(" ")}</p>}
            {!req && r.payload?.tags?.job && <p className="text-muted text-xs font-mono truncate">job: {r.payload.tags.job}</p>}
            {!req && r.payload?.tags?.source === "browser" && <p className="text-muted text-xs font-mono truncate">browser {r.payload?.context?.page || ""}</p>}
          </div>
        );
      } },
    { key: "status", header: "Status", sortable: true, exportValue: (r) => STATUS[r.status]?.[1] || r.status,
      render: (r) => (
        <div>
          <Badge tone={STATUS[r.status]?.[0]} dot>{STATUS[r.status]?.[1] || r.status}</Badge>
          {r.status === "failed" && r.lastError && <p className="text-[11px] text-danger mt-0.5 max-w-[220px] truncate" title={r.lastError}>{r.lastError}</p>}
          {r.status === "pending" && r.lastError && <p className="text-[11px] text-muted mt-0.5 max-w-[220px] truncate" title={r.lastError}>{r.lastError}</p>}
        </div>
      ) },
    { key: "attempts", header: "Attempts", sortable: true, render: (r) => <span className="tabular-nums text-dim">{r.attempts}</span> },
    { key: "sentAt", header: "Sent at", sortable: true, exportValue: (r) => when(r.sentAt),
      render: (r) => <span className="text-muted whitespace-nowrap" title={when(r.sentAt)}>{r.sentAt ? relativeTime(r.sentAt) : "—"}</span> },
  ];

  const toolbar = (
    <>
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, { value: "sent", label: "Sent" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }, { value: "skipped", label: "Skipped" }]} />
      <FilterSelect value={filters.level} onChange={(v) => setFilters({ ...filters, level: v })}
        options={[{ value: "", label: "All levels" }, ...LEVELS.map((l) => ({ value: l, label: l }))]} />
      <FilterSelect value={filters.kind} onChange={(v) => setFilters({ ...filters, kind: v })}
        options={[{ value: "", label: "All kinds" }, ...KINDS.map((k) => ({ value: k, label: k }))]} />
      <button type="button" className="btn-ghost text-xs inline-flex items-center gap-1.5" onClick={retryFailed} disabled={!cfg.counts.failed}>
        <Icon name="refresh" className="w-3.5 h-3.5" /> Retry failed ({cfg.counts.failed})
      </button>
    </>
  );

  return (
    <>
      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters]} refreshKey={refreshKey} exportName="error-hub-logs"
        getId={(r) => r._id} toolbar={toolbar} searchPlaceholder="Search message…" selectable
        initialSort={{ key: "occurredAt", dir: "desc" }} pageSize={25}
        bulkActions={(ids, clear) => (
          <button onClick={() => removeMany(ids, clear)} className="px-2.5 py-1 rounded-lg bg-danger/12 border border-danger/40 text-danger text-xs inline-flex items-center gap-1.5">
            <Icon name="trash" className="w-3.5 h-3.5" /> Delete selected
          </button>
        )}
        rowActions={(r) => (
          <div className="flex items-center gap-1.5 justify-end">
            <button onClick={() => setView(r)} className="text-muted hover:text-ink" title="View JSON"><Icon name="braces" className="w-4 h-4" /></button>
            <button onClick={() => remove(r)} className="text-muted hover:text-danger" title="Delete"><Icon name="trash" className="w-4 h-4" /></button>
          </div>
        )}
        emptyIcon="✓" emptyTitle="No errors captured" emptyHint="Errors from the API, background jobs and browsers appear here." />
      <JsonModal row={view} onClose={() => setView(null)} />
    </>
  );
}

function JsonModal({ row, onClose }) {
  const [copied, setCopied] = useState(false);
  const json = row ? JSON.stringify(row.payload, null, 2) : "";
  const copy = () => { navigator.clipboard?.writeText(json); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  return (
    <Modal open={!!row} onClose={onClose} title="Log JSON" wide
      footer={<><button className="btn-ghost text-sm" onClick={copy}>{copied ? "Copied!" : "Copy"}</button><button className="btn-primary text-sm" onClick={onClose}>Close</button></>}>
      <pre className="text-[12px] font-mono text-ink bg-surface2 border border-line rounded-lg p-3 overflow-auto max-h-[60vh] whitespace-pre-wrap break-all">{json}</pre>
    </Modal>
  );
}

/* ── Retention ──────────────────────────────────────────────────────────── */

function RetentionTab({ cfg, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [days, setDays] = useState(cfg.retention.days);
  const [keepUnsent, setKeepUnsent] = useState(cfg.retention.keepUnsent);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const r = cfg.retention;

  const save = async () => {
    setSaving(true);
    try { const d = await api.put("/error-hub/retention", { days, keepUnsent }); onSaved(d); toast.success("Saved", days ? `Logs older than ${days} days are deleted daily.` : "Logs are kept until you delete them."); }
    catch (e) { toast.error("Save failed", e.message); } finally { setSaving(false); }
  };

  const purge = async (scope, label) => {
    if (!(await confirm({ title: `Delete ${label}?`, message: "This deletes them from RepoGuard now, whatever their status. Error Hub keeps its own copy of every sent log.", confirmText: "Delete", danger: true }))) return;
    setBusy(scope);
    try {
      const d = await api.post("/error-hub/retention/delete-now", { scope });
      toast.success("Deleted", `${d.deleted} log${d.deleted === 1 ? "" : "s"} deleted.`);
      onSaved(await api.get("/error-hub/settings"));
    } catch (e) { toast.error("Delete failed", e.message); } finally { setBusy(""); }
  };

  const options = [[5, "After 5 days"], [10, "After 10 days"], [0, "Keep (never delete automatically)"]];

  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <Card pad={false} className="lg:col-span-2">
        <div className="px-4 py-3.5 border-b border-line flex items-center gap-2">
          <Icon name="calendar" className="w-4 h-4 text-brand" />
          <p className="text-sm font-semibold text-ink">Delete logs automatically</p>
        </div>
        <div className="p-4 space-y-3">
          {options.map(([v, label]) => (
            <label key={v} className="flex items-center gap-2.5 text-sm text-dim cursor-pointer">
              <input type="radio" name="retention" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={days === v} onChange={() => setDays(v)} />{label}
            </label>
          ))}
          <label className="flex items-center gap-2.5 text-sm text-dim cursor-pointer pt-2 border-t border-line">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={keepUnsent} onChange={(e) => setKeepUnsent(e.target.checked)} />
            Keep Failed / Pending logs until they are sent
          </label>
          <p className="text-[12px] text-muted">
            Last clean-up: <span className="text-dim">{r.lastCleanupAt ? `${when(r.lastCleanupAt)} — ${r.lastCleanupDeleted} deleted` : "never"}</span>
            {" · "}Next run: <span className="text-dim">{r.days ? (r.nextCleanupAt ? when(r.nextCleanupAt) : "within the hour") : "off"}</span>
          </p>
        </div>
        <div className="px-4 py-3 border-t border-line flex justify-end">
          <button className="btn-primary text-sm inline-flex items-center gap-2" onClick={save} disabled={saving || (days === r.days && keepUnsent === r.keepUnsent)}>
            {saving ? <Spinner /> : <Icon name="check" className="w-4 h-4" />} Save
          </button>
        </div>
      </Card>

      <Card>
        <p className="text-sm font-semibold text-ink mb-1">Delete now</p>
        <p className="text-[12px] text-muted mb-3">Only RepoGuard's local copy. Error Hub keeps every sent log for 90 days.</p>
        <div className="flex flex-col gap-2">
          {[["5", "Older than 5 days", "logs older than 5 days"], ["10", "Older than 10 days", "logs older than 10 days"], ["all", "All logs", "all logs"]].map(([scope, label, what]) => (
            <button key={scope} className="btn-ghost text-sm inline-flex items-center gap-2 justify-center hover:text-danger" disabled={!!busy} onClick={() => purge(scope, what)}>
              {busy === scope ? <Spinner /> : <Icon name="trash" className="w-4 h-4" />} {label}
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
