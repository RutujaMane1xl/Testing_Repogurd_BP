import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, EmptyState, ErrorText, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// Suggested categories (free-form — type your own too).
const CATEGORIES = [
  "security", "functional", "performance", "accessibility", "seo", "uiux",
  "domains", "urls", "api", "env", "secrets", "credentials", "pii",
  "links", "network", "contact",
];
const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const sevTone = { critical: "red", high: "red", medium: "yellow", low: "blue", info: "slate" };

const blank = {
  name: "", description: "", category: "security", matchType: "keyword",
  pattern: "", caseSensitive: false, multiline: false, severity: "medium",
  enabled: true, autoCreateBug: true, notifyOnMatch: false, exclusions: "",
};

export default function CustomPatterns() {
  const toast = useToast();
  const [patterns, setPatterns] = useState(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState({ sample: "", result: null });

  const load = () => api.get("/custom-patterns").then(setPatterns).catch(() => setPatterns([]));
  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditing(null); setForm(blank); setError(""); setTest({ sample: "", result: null }); setOpen(true); };
  const openEdit = (p) => {
    setEditing(p);
    setForm({ ...blank, ...p, exclusions: (p.exclusions || []).join("\n") });
    setError(""); setTest({ sample: "", result: null }); setOpen(true);
  };

  const payload = () => ({
    ...form,
    exclusions: form.exclusions.split("\n").map((s) => s.trim()).filter(Boolean),
  });

  const save = async () => {
    setSaving(true); setError("");
    try {
      if (editing) await api.put(`/custom-patterns/${editing._id}`, payload());
      else await api.post("/custom-patterns", payload());
      toast.success(editing ? "Rule updated" : "Rule created");
      setOpen(false); load();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const toggle = async (p) => { await api.post(`/custom-patterns/${p._id}/toggle`); load(); };
  const remove = async (p) => { if (confirm(`Delete rule "${p.name}"?`)) { await api.del(`/custom-patterns/${p._id}`); load(); toast.success("Rule deleted"); } };

  const runTest = async () => {
    try {
      const r = await api.post("/custom-patterns/test", { matchType: form.matchType, pattern: form.pattern, caseSensitive: form.caseSensitive, multiline: form.multiline, sample: test.sample });
      setTest((t) => ({ ...t, result: r }));
    } catch (e) { setTest((t) => ({ ...t, result: { error: e.message } })); }
  };

  if (!patterns) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  return (
    <div>
      <PageHeader title="Custom Patterns"
        subtitle="Define your own scanning rules across any category. Each rule can set severity, auto-bug creation, notifications and file exclusions."
        actions={<button className="btn-primary" onClick={openCreate}><Icon name="plus" className="w-4 h-4" /> New Rule</button>} />

      {patterns.length === 0 ? (
        <EmptyState icon="⚡" title="No custom rules yet"
          hint="Add a rule to scan for your own keywords, regexes, domains, endpoints or secrets."
          action={<button className="btn-primary" onClick={openCreate}><Icon name="plus" className="w-4 h-4" /> New Rule</button>} />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {patterns.map((p) => (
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
                {p.autoCreateBug && <Badge tone="blue">auto-bug</Badge>}
                {p.notifyOnMatch && <Badge tone="yellow">notify</Badge>}
                {p.caseSensitive && <Badge tone="slate">case-sensitive</Badge>}
                {p.exclusions?.length > 0 && <Badge tone="slate">{p.exclusions.length} exclusion(s)</Badge>}
              </div>
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-line">
                <button onClick={() => toggle(p)} className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <span className={`w-8 h-4 rounded-full relative transition ${p.enabled ? "bg-brand" : "bg-line2"}`}>
                    <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${p.enabled ? "right-0.5" : "left-0.5"}`} />
                  </span>
                  <span className={p.enabled ? "text-ink" : "text-muted"}>{p.enabled ? "Enabled" : "Disabled"}</span>
                </button>
                <div className="flex gap-2 text-xs">
                  <button className="text-dim hover:text-ink" onClick={() => openEdit(p)}>Edit</button>
                  <button className="text-danger hover:text-danger" onClick={() => remove(p)}>Delete</button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} wide title={editing ? "Edit Rule" : "New Custom Rule"}
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !form.name || !form.pattern}>{saving ? <Spinner /> : editing ? "Save changes" : "Create rule"}</button>
        </>}>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Rule name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Internal API host" /></Field>
            <Field label="Category">
              <input className="input" list="cp-cats" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value.toLowerCase() })} />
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

          <Field label={form.matchType === "regex" ? "Regular expression" : "Keyword / value to match"}>
            {form.multiline ? (
              <textarea className="input font-mono text-xs" rows={4} value={form.pattern} onChange={(e) => setForm({ ...form, pattern: e.target.value })}
                placeholder={form.matchType === "regex" ? "-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----" : "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"} />
            ) : (
              <input className="input font-mono" value={form.pattern} onChange={(e) => setForm({ ...form, pattern: e.target.value })}
                placeholder={form.matchType === "regex" ? "AKIA[0-9A-Z]{16}" : "api.internal.acme.com"} />
            )}
          </Field>

          <label className="flex items-center gap-2 text-sm text-dim">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.caseSensitive} onChange={(e) => setForm({ ...form, caseSensitive: e.target.checked })} />
            Case-sensitive
          </label>

          <Field label="Description / suggested fix (optional)">
            <textarea className="input" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>

          <Field label="Exclusions (one path substring or glob per line)">
            <textarea className="input font-mono text-xs" rows={2} value={form.exclusions} onChange={(e) => setForm({ ...form, exclusions: e.target.value })} placeholder={"test/\n.md"} />
          </Field>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Enabled</label>
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.autoCreateBug} onChange={(e) => setForm({ ...form, autoCreateBug: e.target.checked })} /> Auto-create bug</label>
            <label className="flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={form.notifyOnMatch} onChange={(e) => setForm({ ...form, notifyOnMatch: e.target.checked })} /> Notify on match</label>
          </div>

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
