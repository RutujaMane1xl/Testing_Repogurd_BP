import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast, useConfirm, validateRequired, inputCls, RequiredMark } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useAuth } from "../auth.jsx";

// Ready-made regex patterns for the inline generator (one click fills the field).
// The placeholders below are examples of what a pattern looks like, not
// credentials — they are assembled from parts so this file carries no
// literal that a secret scanner (ours included) would have to triage.
const PEM_PLACEHOLDER = ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ") + "\n...\n" + ["-----END", "PRIVATE", "KEY-----"].join(" ");
const AWS_KEY_SAMPLE = "AKIA" + "1B2C3D4E5F6G7H8I";

const REGEX_PRESETS = {
  "AWS access key": "AKIA[0-9A-Z]{16}",
  "API key": "[A-Za-z0-9_\\-]{32,}",
  "Email": "[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}",
  "IPv4": "(?:[0-9]{1,3}\\.){3}[0-9]{1,3}",
  "JWT": "eyJ[A-Za-z0-9_\\-]+\\.[A-Za-z0-9_\\-]+\\.[A-Za-z0-9_\\-]+",
  "UUID": "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
  "Hex secret": "[0-9a-fA-F]{32,}",
  "Slack token": "xox[baprs]-[0-9A-Za-z\\-]{10,}",
};

// Infer a regex from an example value: digits → \d, A-Z → [A-Z], a-z → [a-z],
// other chars escaped literally; consecutive same tokens collapse into {n}.
function inferRegex(s) {
  if (!s) return "";
  const tok = (c) =>
    /[0-9]/.test(c) ? "\\d" : /[A-Z]/.test(c) ? "[A-Z]" : /[a-z]/.test(c) ? "[a-z]" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const a = [...s].map(tok);
  let o = "", i = 0;
  while (i < a.length) {
    let j = i;
    while (j < a.length && a[j] === a[i]) j++;
    const n = j - i;
    o += a[i] + (n > 1 ? `{${n}}` : "");
    i = j;
  }
  return o;
}

// Suggested categories (free-form — type your own too).
const CATEGORIES = [
  "auth", "injection", "passwords", "api", "cloud", "ai", "uploads", "headers", "config", "connectors", "security", "qa-checklist", "navigation", "common-feature",
  "functional", "performance", "accessibility", "seo", "uiux", "domains",
  "urls", "env", "secrets", "credentials", "pii", "links", "network", "contact",
];
const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const sevTone = { critical: "red", high: "red", medium: "yellow", low: "blue", info: "slate" };

// Display order + short labels for the category summary strip. Categories not
// listed here fall back to a capitalized id, so user-defined ones still appear.
const CAT_ORDER = ["auth", "injection", "passwords", "api", "cloud", "ai", "secrets", "connectors"];
const CAT_LABELS = {
  auth: "Authentication", injection: "Injection", passwords: "Passwords",
  api: "API & web", cloud: "Cloud", ai: "AI / LLM", secrets: "Secrets",
  connectors: "Connectors", "qa-checklist": "QA Checklist", navigation: "Navigation Naming", "common-feature": "Common Feature",
  headers: "Security Headers", config: "Configuration", seo: "SEO & Meta Tags",
};
const catLabel = (id) => CAT_LABELS[id] || (id ? id.charAt(0).toUpperCase() + id.slice(1) : id);

const blank = {
  name: "", description: "", category: "security", matchType: "keyword",
  pattern: "", caseSensitive: false, multiline: false, severity: "medium",
  enabled: true, autoCreateBug: true, notifyOnMatch: false, flagIfMissing: false, exclusions: "",
};

export default function CustomPatterns() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [filters, setFilters] = useState({ category: "", severity: "", enabled: "" });
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);
  const [data, setData] = useState(null); // { rows, total, filtered }
  const [stats, setStats] = useState(null); // { total, byCategory }
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState({ sample: "", result: null });
  const [showGen, setShowGen] = useState(false); // inline regex generator panel
  const [genSample, setGenSample] = useState("");

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(query), 300); return () => clearTimeout(t); }, [query]);
  const filterKey = JSON.stringify([filters, debouncedQ, pageSize]);
  useEffect(() => { setPage((p) => (p === 1 ? p : 1)); }, [filterKey]);

  const load = useCallback(() => {
    setLoading(true);
    return api
      .get("/custom-patterns" + qs({ page, pageSize, q: debouncedQ, category: filters.category, severity: filters.severity, enabled: filters.enabled }))
      .then((res) => {
        const d = { rows: res.rows || [], total: res.total || 0, filtered: res.filtered ?? 0 };
        setData(d);
        const tp = Math.max(1, Math.ceil(d.filtered / pageSize));
        if (page > tp) setPage(tp);
      })
      .catch(() => setData({ rows: [], total: 0, filtered: 0 }))
      .finally(() => setLoading(false));
  }, [page, pageSize, debouncedQ, filters]);
  useEffect(() => { load(); }, [load]);

  // Category counts for the summary strip (across ALL rules, not the current filter).
  const loadStats = useCallback(() => api.get("/custom-patterns/stats").then(setStats).catch(() => setStats(null)), []);
  useEffect(() => { loadStats(); }, [loadStats]);

  const openCreate = () => { setEditing(null); setForm(blank); setError(""); setErrors({}); setTest({ sample: "", result: null }); setShowGen(false); setGenSample(""); setOpen(true); };
  const openEdit = (p) => {
    setEditing(p);
    setForm({ ...blank, ...p, exclusions: (p.exclusions || []).join("\n") });
    setError(""); setErrors({}); setTest({ sample: "", result: null }); setShowGen(false); setGenSample(""); setOpen(true);
  };
  // Set the pattern from a preset / generated value and clear any pattern error.
  const setPattern = (rx) => {
    setForm((f) => ({ ...f, pattern: rx, matchType: "regex" }));
    if (errors.pattern) setErrors((e) => ({ ...e, pattern: undefined }));
  };

  const payload = () => ({
    ...form,
    exclusions: form.exclusions.split("\n").map((s) => s.trim()).filter(Boolean),
  });

  const save = async () => {
    const errs = validateRequired(form, { name: "Rule name", category: "Category", pattern: form.matchType === "regex" ? "Regular expression" : "Keyword / value to match" });
    // For regex rules, make sure the pattern actually compiles before saving.
    if (form.matchType === "regex" && form.pattern && !errs.pattern) {
      try { new RegExp(form.pattern); }
      catch (e) { errs.pattern = `Invalid regular expression: ${e.message}`; }
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      if (editing) await api.put(`/custom-patterns/${editing._id}`, payload());
      else await api.post("/custom-patterns", payload());
      toast.success(editing ? "Rule updated" : "Rule created");
      setOpen(false); load(); loadStats();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const toggle = async (p) => {
    try {
      const updated = await api.post(`/custom-patterns/${p._id}/toggle`);
      toast.success(updated?.enabled ? `"${p.name}" enabled` : `"${p.name}" disabled`);
      load();
    } catch (e) {
      toast.error(e.message || "Couldn't update the rule.");
    }
  };
  const remove = async (p) => { if (await confirm({ title: `Delete rule "${p.name}"?`, message: "This custom pattern will be removed from future scans.", danger: true, confirmText: "Delete" })) { await api.del(`/custom-patterns/${p._id}`); load(); loadStats(); toast.success("Rule deleted"); } };

  const runTest = async () => {
    try {
      const r = await api.post("/custom-patterns/test", { matchType: form.matchType, pattern: form.pattern, caseSensitive: form.caseSensitive, multiline: form.multiline, sample: test.sample });
      setTest((t) => ({ ...t, result: r }));
    } catch (e) { setTest((t) => ({ ...t, result: { error: e.message } })); }
  };

  const rows = data?.rows || [];
  const filtered = data?.filtered || 0;
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const start = filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filtered);
  const hasFilters = filters.category || filters.severity || filters.enabled || debouncedQ;
  let sPg = Math.max(1, page - 2); let ePg = Math.min(totalPages, sPg + 4); sPg = Math.max(1, ePg - 4);
  const pageNums = Array.from({ length: ePg - sPg + 1 }, (_, i) => sPg + i);
  const pgBtn = "w-9 h-9 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 disabled:hover:text-muted text-sm";

  return (
    <div>
      <PageHeader title="Custom Patterns"
        subtitle="Define your own scanning rules across any category. Each rule can set severity, auto-bug creation, notifications and file exclusions."
        actions={<button className="btn-primary" onClick={openCreate}><Icon name="plus" className="w-4 h-4" /> New Rule</button>} />

      {/* per-org file-type skip-list for the scanner */}
      <ScanExclusions />

      {/* category summary strip — counts across all rules; click to filter */}
      {stats && stats.total > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-xs text-muted font-medium mr-1">By category:</span>
          <button onClick={() => setFilters({ ...filters, category: "" })}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition ${!filters.category ? "bg-brand text-white border-brand" : "bg-surface border-line text-dim hover:text-ink hover:border-line2"}`}>
            All <span className={`px-1.5 rounded-full text-[10px] font-bold ${!filters.category ? "bg-white/20" : "bg-surface2 text-muted"}`}>{stats.total}</span>
          </button>
          {[...CAT_ORDER.filter((id) => stats.byCategory[id]), ...Object.keys(stats.byCategory).filter((id) => !CAT_ORDER.includes(id)).sort()].map((id) => {
            const active = filters.category === id;
            return (
              <button key={id} onClick={() => setFilters({ ...filters, category: active ? "" : id })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition ${active ? "bg-brand text-white border-brand" : "bg-surface border-line text-dim hover:text-ink hover:border-line2"}`}>
                {catLabel(id)} <span className={`px-1.5 rounded-full text-[10px] font-bold ${active ? "bg-white/20" : "bg-surface2 text-muted"}`}>{stats.byCategory[id]}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* toolbar: server-side search + filters + page size */}
      <div className="card flex flex-wrap items-center gap-2 mb-5" style={{ padding: "10px 12px" }}>
        <div className="relative flex-1 min-w-[220px]">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, pattern or description…"
            className="w-full bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 focus:bg-surface transition" />
        </div>
        <FilterSelect icon="braces" value={filters.category} onChange={(v) => setFilters({ ...filters, category: v })}
          options={[{ value: "", label: "All categories" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))]} />
        <FilterSelect value={filters.severity} onChange={(v) => setFilters({ ...filters, severity: v })}
          options={[{ value: "", label: "All severities" }, ...SEVERITIES.map((s) => ({ value: s, label: s }))]} />
        <FilterSelect value={filters.enabled} onChange={(v) => setFilters({ ...filters, enabled: v })}
          options={[{ value: "", label: "All states" }, { value: "true", label: "Enabled" }, { value: "false", label: "Disabled" }]} />
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-sm text-muted">
          <span>Per page</span>
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}
            className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
            {[9, 18, 30, 60].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>

      {!data ? (
        <div className="grid place-items-center py-16"><Spinner className="w-6 h-6" /></div>
      ) : rows.length === 0 ? (
        <EmptyState icon="⚡"
          title={hasFilters ? "No matching rules" : "No custom rules yet"}
          hint={hasFilters ? "Adjust the search or filters." : "Add a rule to scan for your own keywords, regexes, domains, endpoints or secrets."}
          action={!hasFilters && <button className="btn-primary" onClick={openCreate}><Icon name="plus" className="w-4 h-4" /> New Rule</button>} />
      ) : (
        <div className={`grid sm:grid-cols-2 lg:grid-cols-3 gap-4 transition ${loading ? "opacity-60 pointer-events-none" : ""}`}>
          {rows.map((p) => (
            <Card key={p._id} className="card-hover flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-ink truncate">{p.name}</h3>
                  <p className="text-xs text-muted capitalize">{p.category} · {p.matchType}</p>
                </div>
                <Badge tone={sevTone[p.severity]}>{p.severity}</Badge>
              </div>
              <code className="block mt-3 text-xs font-mono bg-bg border border-line rounded-md px-2 py-1.5 text-dim break-all">{p.pattern}</code>
              {p.description && <p className="text-xs text-muted mt-2 line-clamp-2">{p.description}</p>}
              <div className="flex flex-wrap gap-1.5 mt-3">
                {p.multiline && <Badge tone="blue">multi-line</Badge>}
                {p.flagIfMissing && <Badge tone="purple">flag if missing</Badge>}
                {p.autoCreateBug && <Badge tone="blue">auto-bug</Badge>}
                {p.notifyOnMatch && <Badge tone="yellow">notify</Badge>}
                {p.caseSensitive && <Badge tone="slate">case-sensitive</Badge>}
                {p.exclusions?.length > 0 && <Badge tone="slate">{p.exclusions.length} exclusion(s)</Badge>}
              </div>
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-line">
                {p.platformDisabled ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"
                    title="A super admin has switched this rule off across the whole platform. It cannot be changed from here.">
                    <Icon name="lock" className="w-3.5 h-3.5" />
                    Off platform-wide
                  </span>
                ) : (
                  <button onClick={() => toggle(p)} className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <span className={`w-8 h-4 rounded-full relative transition ${p.enabled ? "bg-brand" : "bg-line2"}`}>
                      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${p.enabled ? "right-0.5" : "left-0.5"}`} />
                    </span>
                    <span className={p.enabled ? "text-ink" : "text-muted"}>{p.enabled ? "Enabled" : "Disabled"}</span>
                  </button>
                )}
                <div className="flex gap-2 text-xs">
                  {/* Common Feature rules are synced from the platform catalogue,
                      so an organization does not edit or remove them. Every other
                      category keeps its normal actions. */}
                  {p.category === "common-feature" && !p.organization && !user?.isSuperAdmin ? (
                    <span className="text-muted" title="Synced from the platform feature catalogue and managed by the super admin.">
                      Managed by platform
                    </span>
                  ) : (
                    <>
                      <button className="text-dim hover:text-ink" onClick={() => openEdit(p)}>Edit</button>
                      <button className="text-danger hover:text-danger" onClick={() => remove(p)}>Delete</button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* server-side pagination footer */}
      {filtered > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 mt-5" style={{ padding: "12px 16px" }}>
          <div className="text-sm text-muted">
            Showing <b className="text-ink">{start.toLocaleString()}–{end.toLocaleString()}</b> of{" "}
            <b className="text-ink">{filtered.toLocaleString()}</b> rules
          </div>
          <div className="flex items-center gap-1">
            <button disabled={page === 1} onClick={() => setPage(1)} className={pgBtn} title="First">«</button>
            <button disabled={page === 1} onClick={() => setPage(page - 1)} className={pgBtn} title="Previous">‹</button>
            {pageNums.map((n) => (
              <button key={n} onClick={() => setPage(n)}
                className={`min-w-9 h-9 px-2 grid place-items-center rounded-lg border text-sm font-medium ${n === page ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>
                {n}
              </button>
            ))}
            <button disabled={page === totalPages} onClick={() => setPage(page + 1)} className={pgBtn} title="Next">›</button>
            <button disabled={page === totalPages} onClick={() => setPage(totalPages)} className={pgBtn} title="Last">»</button>
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} wide title={editing ? "Edit Rule" : "New Custom Rule"}
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !form.name || !form.pattern}>{saving ? <Spinner /> : editing ? "Save changes" : "Create rule"}</button>
        </>}>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Rule name" required error={errors.name}><input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="Internal API host" /></Field>
            <Field label="Category" required error={errors.category}>
              <input className={inputCls(errors.category)} list="cp-cats" value={form.category} onChange={(e) => { setForm({ ...form, category: e.target.value.toLowerCase() }); if (errors.category) setErrors({ ...errors, category: undefined }); }} placeholder="e.g. injection, secrets, api" />
              <datalist id="cp-cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Match type">
              <Select value={form.matchType} onChange={(v) => setForm({ ...form, matchType: v })}
                options={[{ value: "keyword", label: "Keyword / literal value" }, { value: "regex", label: "Regular expression" }]} />
            </Field>
            <Field label="Severity">
              <Select value={form.severity} onChange={(v) => setForm({ ...form, severity: v })} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />
            </Field>
          </div>

          <Field label="Match scope">
            <div className="flex gap-1 p-1 bg-surface2 border border-line rounded-xl">
              {[["single", "Single line"], ["multi", "Multi-line"]].map(([k, label]) => {
                const active = (form.multiline ? "multi" : "single") === k;
                return (
                  <button key={k} type="button" onClick={() => setForm({ ...form, multiline: k === "multi" })}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${active ? "bg-surface text-ink border border-line shadow-sm" : "text-dim hover:text-ink"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted mt-1">
              {form.multiline
                ? "Matched against the whole file — can span multiple lines (· matches newlines). The finding points at the start line."
                : "Matched within a single line (fast; line numbers point exactly at the hit)."}
            </p>
          </Field>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="label !mb-0">{form.matchType === "regex" ? "Regular expression" : "Keyword / value to match"}<RequiredMark /></label>
              {form.matchType === "regex" && (
                <button type="button" onClick={() => setShowGen((s) => !s)}
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5 border transition ${showGen ? "bg-brand text-white border-brand shadow-sm shadow-brand/20" : "bg-brand/10 text-brand border-brand/30 hover:bg-brand/20"}`}>
                  <Icon name="braces" className="w-3.5 h-3.5" /> {showGen ? "Hide generator" : "Generate"}
                </button>
              )}
            </div>
            {form.multiline ? (
              <textarea className={`${inputCls(errors.pattern)} font-mono text-xs`} rows={4} value={form.pattern} onChange={(e) => { setForm({ ...form, pattern: e.target.value }); if (errors.pattern) setErrors({ ...errors, pattern: undefined }); }}
                placeholder={form.matchType === "regex" ? "-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----" : PEM_PLACEHOLDER} />
            ) : (
              <input className={`${inputCls(errors.pattern)} font-mono`} value={form.pattern} onChange={(e) => { setForm({ ...form, pattern: e.target.value }); if (errors.pattern) setErrors({ ...errors, pattern: undefined }); }}
                placeholder={form.matchType === "regex" ? "AKIA[0-9A-Z]{16}" : "api.internal.acme.com"} />
            )}
            {errors.pattern && <p className="text-danger text-[11px] mt-1.5">{errors.pattern}</p>}

            {/* inline regex generator — presets + build-from-sample (regex mode only) */}
            {form.matchType === "regex" && showGen && (
              <div className="mt-2 rounded-lg border border-dashed border-line2 bg-surface2/40 p-3 space-y-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted font-semibold mb-1.5">Quick presets</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(REGEX_PRESETS).map(([name, rx]) => (
                      <button key={name} type="button" onClick={() => setPattern(rx)}
                        className="text-[11px] px-2.5 py-1 rounded-full border border-line text-dim hover:text-brand hover:border-brand transition">{name}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted font-semibold mb-1.5">Build from a sample value</p>
                  <div className="flex gap-2">
                    <input className="input font-mono text-xs" value={genSample} onChange={(e) => setGenSample(e.target.value)} placeholder={`Paste an example, e.g. ${AWS_KEY_SAMPLE}`} />
                    <button type="button" className="btn-ghost !py-1.5 !px-3 text-xs whitespace-nowrap" disabled={!genSample.trim()} onClick={() => setPattern(inferRegex(genSample.trim()))}>Generate</button>
                  </div>
                  <p className="text-[11px] text-muted mt-1.5">Infers a pattern from the example — then test it below.</p>
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-dim">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.caseSensitive} onChange={(e) => setForm({ ...form, caseSensitive: e.target.checked })} />
            Case-sensitive
          </label>

          <Field label="Description / suggested fix (optional)">
            <textarea className="input" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What this flags and how to fix it (shown on findings)" />
          </Field>

          <Field label="Exclusions (one path substring or glob per line)">
            <textarea className="input font-mono text-xs" rows={2} value={form.exclusions} onChange={(e) => setForm({ ...form, exclusions: e.target.value })} placeholder={"test/\n.md"} />
          </Field>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Enabled</label>
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.autoCreateBug} onChange={(e) => setForm({ ...form, autoCreateBug: e.target.checked })} /> Auto-create bug</label>
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.notifyOnMatch} onChange={(e) => setForm({ ...form, notifyOnMatch: e.target.checked })} /> Notify on match</label>
          </div>

          <label className="flex items-start gap-2 text-sm text-dim mt-1 rounded-lg border border-line bg-surface2/40 px-3 py-2.5">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] mt-0.5" checked={form.flagIfMissing} onChange={(e) => setForm({ ...form, flagIfMissing: e.target.checked })} />
            <span>Flag if missing (required pattern)<br /><span className="text-[11px] text-muted">Instead of flagging each match, raise one finding per repository when the pattern is <b>not found anywhere</b> — “not added”. Reports “added” when present. Great for “is &lt;feature&gt; implemented?” checks.</span></span>
          </label>

          {/* live tester */}
          <div className="rounded-lg border border-line bg-bg p-3">
            <p className="label">Test against sample text</p>
            <textarea className="input font-mono text-xs" rows={2} value={test.sample} onChange={(e) => setTest({ ...test, sample: e.target.value })} placeholder="Paste sample text to test your pattern…" />
            <div className="flex items-center gap-3 mt-2">
              <button type="button" className="btn-ghost !py-1.5 !px-3 text-xs" onClick={runTest} disabled={!form.pattern || !test.sample}>Run test</button>
              {test.result && (test.result.error
                ? <span className="text-xs text-danger">{test.result.error}</span>
                : <span className="text-xs text-dim"><b className={test.result.count ? "text-ok" : "text-muted"}>{test.result.count}</b> match(es){test.result.count ? `: ${test.result.matches.slice(0, 5).map((m) => m.match).join(", ")}` : ""}</span>)}
            </div>
          </div>

          <ErrorText>{error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Skip file types from scanning — a per-organisation list of file extensions
 * the security scanner ignores (e.g. ".md" docs that trip false positives).
 * Org-isolated: stored on the organisation, only affects this org's scans.
 * ------------------------------------------------------------------------- */
const EXT_PRESETS = [".txt", ".csv", ".rst", ".log", ".mdx", ".adoc"];
const cleanExt = (v) => {
  const e = "." + String(v || "").trim().toLowerCase().replace(/^\.+/, "");
  return /^\.[a-z0-9]{1,12}$/.test(e) ? e : "";
};

// Mirrors services/scanner/skipRules.js on the server. Shown live while typing
// so the semantics are visible up front, rather than discovered when a scan
// comes back suspiciously empty.
const tidySkip = (raw) =>
  String(raw || "").trim().replace(/^["']|["']$/g, "").replaceAll("\\", "/")
    .replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "").replace(/\/{2,}/g, "/");

const DANGEROUS = new Set(["", ".", "..", "*", "**", "*/*", "**/*", "/"]);
const isDangerousSkip = (raw) => {
  const v = tidySkip(raw);
  return DANGEROUS.has(v) || v.split("/").some((seg) => seg === "..");
};
const BROAD = new Set(["src", "app", "apps", "lib", "packages", "server", "client", "backend", "frontend", "components", "pages", "routes", "api"]);
const isBroadSkip = (raw) => { const v = tidySkip(raw); return !v.includes("/") && BROAD.has(v.toLowerCase()); };

const explainSkip = (entry, kind) => {
  const v = tidySkip(entry);
  if (!v) return null;
  if (kind === "folder") {
    return v.includes("/")
      ? { glob: `${v}/**`, note: "anchored to the repository root" }
      : { glob: `**/${v}/**`, note: "matches at any depth" };
  }
  if (v.includes("*")) return { glob: v, note: "already a pattern — used as written" };
  return v.includes("/")
    ? { glob: v, note: "that exact file" }
    : { glob: `**/${v}`, note: "that filename at any depth" };
};

const FOLDER_PRESETS = ["__snapshots__", "fixtures", "examples", "docs", "storybook-static"];
// .env.example and API specs are the classic placeholder-secret false positives,
// and none of these are covered by the scanner's built-in skip lists.
const FILE_PRESETS = [".env.example", ".env.sample", "openapi.json", "seed-data.json"];

/** A chip input for one skip list (folders or files). */
function SkipList({ kind, label, hint, placeholder, presets = [], items, setItems }) {
  const toast = useToast();
  const [input, setInput] = useState("");
  const add = (raw) => {
    const v = tidySkip(raw);
    if (!v) { setInput(""); return; }
    if (isDangerousSkip(v)) {
      toast.error("That would skip everything", `"${raw.trim()}" excludes the whole repository, so no scan would find anything.`);
      return;
    }
    if (isBroadSkip(v)) {
      toast.info(`Skipping "${v}"`, "That is usually where your code lives — the scan will cover much less.");
    }
    setItems((cur) => (cur.includes(v) ? cur : [...cur, v]));
    setInput("");
  };
  const remove = (v) => setItems((cur) => cur.filter((x) => x !== v));
  const onKey = (ev) => {
    if (ev.key === "Enter" || ev.key === ",") { ev.preventDefault(); add(input); }
    else if (ev.key === "Backspace" && !input && items.length) remove(items[items.length - 1]);
  };
  const preview = explainSkip(input, kind);

  return (
    <div className="mt-4">
      <label className="label">{label}</label>
      <div className="flex flex-wrap items-center gap-2 bg-surface2 border border-line rounded-lg px-2.5 py-2 min-h-[46px]">
        {items.map((v) => (
          <span key={v} className={`inline-flex items-center gap-1.5 border rounded-md px-2 py-0.5 font-mono text-[12.5px] font-bold ${isBroadSkip(v) ? "bg-warn/15 border-warn/40 text-ink" : "bg-brand/15 border-brand/35 text-ink"}`}>
            {v}
            <button className="text-muted hover:text-ink" onClick={() => remove(v)}><Icon name="x" className="w-3 h-3" /></button>
          </span>
        ))}
        <input className="flex-1 min-w-[190px] bg-transparent outline-none text-sm font-mono text-ink placeholder:font-sans"
          value={input} onChange={(ev) => setInput(ev.target.value)} onKeyDown={onKey} onBlur={() => input.trim() && add(input)}
          placeholder={placeholder} />
      </div>

      {/* live resolution of what is being typed */}
      {preview && (
        <p className="text-[11.5px] mt-1.5 font-mono flex items-center gap-2 flex-wrap">
          <span className="text-dim">{tidySkip(input)}</span>
          <span className="text-muted">→</span>
          <span className={isDangerousSkip(input) ? "text-danger" : "text-ok"}>
            {isDangerousSkip(input) ? "rejected — skips the whole repository" : preview.glob}
          </span>
          {!isDangerousSkip(input) && <span className="font-sans text-muted">{preview.note}</span>}
        </p>
      )}
      {!preview && <p className="text-[11.5px] text-muted mt-1.5">{hint}</p>}

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mt-2.5">
          <span className="text-[11.5px] text-muted">Quick add:</span>
          {presets.filter((e) => !items.includes(e)).map((e) => (
            <button key={e} onClick={() => add(e)} className="font-mono text-[12px] text-dim border border-dashed border-line2 rounded-full px-2.5 py-0.5 hover:border-brand hover:text-ink">
              <span className="text-muted mr-0.5">+</span>{e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ScanExclusions() {
  const { user } = useAuth();
  const toast = useToast();
  const [exts, setExts] = useState(null); // null = loading
  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get("/custom-patterns/scan-exclusions")
      .then((r) => { setExts(r?.extensions || []); setFolders(r?.folders || []); setFiles(r?.files || []); })
      .catch(() => setExts([]));
  }, []);

  // The list is a per-org setting; super admins manage patterns globally, not a
  // single org's skip-list, so the card is for org members only.
  if (user?.isSuperAdmin) return null;

  const add = (raw) => {
    const e = cleanExt(raw);
    if (!e) { if (raw.trim()) toast.error("Invalid extension", "Use letters/numbers only, e.g. .md"); return; }
    setExts((cur) => (cur.includes(e) ? cur : [...cur, e]));
    setInput("");
  };
  const remove = (e) => setExts((cur) => cur.filter((x) => x !== e));
  const onKey = (ev) => {
    if (ev.key === "Enter" || ev.key === ",") { ev.preventDefault(); add(input); }
    else if (ev.key === "Backspace" && !input && exts?.length) remove(exts[exts.length - 1]);
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.put("/custom-patterns/scan-exclusions", { extensions: exts, folders, files });
      setExts(r?.extensions || []); setFolders(r?.folders || []); setFiles(r?.files || []);
      toast.success("Saved", "These will be skipped on new scans, by every scanner.");
    } catch (e) { toast.error("Save failed", e.message); } finally { setSaving(false); }
  };

  return (
    <Card className="mb-4">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="file" className="w-4 h-4" /></span>
        <h3 className="font-semibold text-ink">Skip files, folders and file types from scanning</h3>
      </div>
      <p className="text-[12.5px] text-dim mt-2">
        Anything listed here is never read by <b className="text-ink">any</b> scan — security scans, the Form Validation
        Audit and the Database Advisor all honour this one list. Useful for vendored code, generated output, fixtures
        and documentation like Markdown (<code>.md</code>) that contains example keys and creates false findings.
      </p>

      {exts === null ? (
        <div className="mt-3"><Spinner className="w-4 h-4" /></div>
      ) : (
        <>
          <label className="label mt-4">Extensions to skip</label>
          <div className="flex flex-wrap items-center gap-2 bg-surface2 border border-line rounded-lg px-2.5 py-2 min-h-[46px]">
            {exts.map((e) => (
              <span key={e} className="inline-flex items-center gap-1.5 bg-brand/15 border border-brand/35 text-ink rounded-md px-2 py-0.5 font-mono text-[12.5px] font-bold">
                {e}
                <button className="text-muted hover:text-ink" onClick={() => remove(e)}><Icon name="x" className="w-3 h-3" /></button>
              </span>
            ))}
            <input className="flex-1 min-w-[150px] bg-transparent outline-none text-sm font-mono text-ink placeholder:font-sans"
              value={input} onChange={(ev) => setInput(ev.target.value)} onKeyDown={onKey} onBlur={() => input.trim() && add(input)}
              placeholder="Type an extension and press Enter — e.g. .txt" />
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-3">
            <span className="text-[11.5px] text-muted">Quick add:</span>
            {EXT_PRESETS.filter((e) => !exts.includes(e)).map((e) => (
              <button key={e} onClick={() => add(e)} className="font-mono text-[12px] text-dim border border-dashed border-line2 rounded-full px-2.5 py-0.5 hover:border-brand hover:text-ink">
                <span className="text-muted mr-0.5">+</span>{e}
              </button>
            ))}
          </div>

          <SkipList
            kind="folder" label="Folders to skip" items={folders} setItems={setFolders}
            placeholder="e.g.  fixtures   or   src/mocks   — then press Enter"
            hint="fixtures skips that folder wherever it appears · src/mocks skips only that one, from the repository root."
            presets={FOLDER_PRESETS} />

          <SkipList
            kind="file" label="Files to skip" items={files} setItems={setFiles}
            placeholder="e.g.  .env.example   or   src/config/seed.json   — then press Enter"
            hint=".env.example skips that filename anywhere · src/config/seed.json skips that one file · patterns like **/*.snap work too."
            presets={FILE_PRESETS} />

          <div className="flex items-start gap-2.5 bg-surface2 border border-line rounded-xl px-3.5 py-3 mt-4 text-[12.5px] text-dim" style={{ borderLeft: "3px solid rgb(var(--c-ok))" }}>
            <Icon name="shield" className="w-4 h-4 text-ok shrink-0 mt-0.5" />
            <span><b className="text-ink">Each organisation's data is isolated.</b> These lists belong to <b className="text-ink">your organisation only</b> — they never affect any other organisation's scans, and each organisation keeps its own.</span>
          </div>
          <p className="text-[11.5px] text-muted mt-2.5 flex items-start gap-2">
            <Icon name="alert" className="w-3.5 h-3.5 text-info shrink-0 mt-0.5" />
            <span>Applies to <b className="text-dim">new scans, across every scanner</b>. Binary files, dependency lockfiles and anything in your repository's <code>.gitignore</code> are already skipped automatically — you don't need to list them.</span>
          </p>

          <div className="flex justify-end mt-4 pt-3 border-t border-line">
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner /> : "Save exclusions"}</button>
          </div>
        </>
      )}
    </Card>
  );
}
