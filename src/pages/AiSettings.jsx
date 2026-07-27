import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Field, Select, Spinner, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const AI_PROVIDERS = [
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "openai", label: "OpenAI (GPT)" },
  { value: "google", label: "Google (Gemini)" },
  { value: "azure", label: "Azure OpenAI" },
];
const AI_MODELS = {
  anthropic: ["claude-sonnet-5", "claude-opus-4-8", "claude-haiku-4-5"],
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo"],
  google: ["gemini-1.5-pro", "gemini-1.5-flash"],
  azure: ["gpt-4o"],
};

// Small toggle switch (matches the one used on the Settings page).
function Switch({ on, onChange, title }) {
  return (
    <button type="button" title={title} onClick={onChange}
      className={`relative w-9 h-5 rounded-full transition shrink-0 ${on ? "bg-ok" : "bg-line"}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

// Per-organisation AI configuration — each organisation keeps its own isolated
// key (stored encrypted on the server, never returned). Managed by owners.
export default function AiSettings() {
  const { can } = useAuth();
  const toast = useToast();
  const canManage = can("manage:organization");

  const [cfg, setCfg] = useState(null);
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    api.get("/ai-settings").then((c) => {
      // Coerce a stale/unknown saved model to a valid one for the provider, so
      // Save persists (and Test uses) a model the provider actually accepts.
      const valid = AI_MODELS[c.provider || "anthropic"] || [];
      setCfg(valid.includes(c.model) ? c : { ...c, model: valid[0] });
    }).catch(() => setCfg({}));
  }, [canManage]);

  if (!canManage) {
    return (
      <div>
        <PageHeader title="AI Assistant" subtitle="Connect an AI provider to generate validation fix prompts." />
        <Card><p className="text-dim text-sm">You need the <b>manage:organization</b> permission to configure the AI assistant.</p></Card>
      </div>
    );
  }
  if (!cfg) return <Spinner />;
  const models = AI_MODELS[cfg.provider || "anthropic"] || [];

  const save = async () => {
    setSaving(true); setMsg(null);
    try { const u = await api.put("/ai-settings", cfg); setCfg({ ...u, apiKey: "" }); setMsg({ ok: true, text: "Settings saved." }); }
    catch (e) { setMsg({ ok: false, text: e.message }); } finally { setSaving(false); }
  };
  const test = async () => {
    setTesting(true); setMsg(null);
    try { const r = await api.post("/ai-settings/test"); setMsg({ ok: r.ok, text: r.message }); }
    catch (e) { setMsg({ ok: false, text: e.data?.message || e.message }); } finally { setTesting(false); }
  };

  return (
    <div>
      <PageHeader title="AI Assistant"
        subtitle="Connect an AI provider so this organisation can generate fix-suggestion prompts for validation issues. The key is used only to produce suggestions — never to change your code." />

      <Card className="max-w-2xl">
        <label className="flex items-center gap-3 bg-surface2 border border-line rounded-xl px-4 py-3 mb-5 cursor-pointer">
          <Switch on={!!cfg.enabled} onChange={() => setCfg({ ...cfg, enabled: !cfg.enabled })} title={cfg.enabled ? "Disable" : "Enable"} />
          <span className="flex-1">
            <span className="block text-sm text-ink font-medium">Enable AI suggestions</span>
            <span className="block text-xs text-muted">Refine the “Generate AI fix prompt” output on the Form Validation Audit with this key.</span>
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Provider">
            <Select value={cfg.provider || "anthropic"} onChange={(v) => setCfg({ ...cfg, provider: v, model: (AI_MODELS[v] || [])[0] || cfg.model })} options={AI_PROVIDERS} />
          </Field>
          <Field label="Model">
            <Select value={cfg.model || models[0]} onChange={(v) => setCfg({ ...cfg, model: v })} options={models.map((m) => ({ value: m, label: m }))} />
          </Field>
        </div>
        <div className="mt-4">
          <Field label={`API Key ${cfg.hasKey ? "(set — leave blank to keep)" : ""}`}>
            <input className="input font-mono" type="password" value={cfg.apiKey || ""} onChange={(e) => setCfg({ ...cfg, apiKey: e.target.value })}
              placeholder={cfg.hasKey ? "•••••••••••• (unchanged)" : "Enter API Key"} />
          </Field>
        </div>

        <div className="flex items-start gap-2.5 text-xs rounded-xl px-4 py-3 mt-4 bg-brand/8 border border-brand/25 text-dim">
          <Icon name="shield" className="w-4 h-4 mt-0.5 text-brand shrink-0" />
          <span>The key belongs to <b>this organisation only</b>, is stored encrypted and used <b>only</b> to generate fix-suggestion prompts. RepoGuard never edits your repositories, and the generated prompt forbids changing business logic.</span>
        </div>

        <div className="flex items-center gap-3 mt-5">
          <button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner /> : "Save Settings"}</button>
          <button className="btn-ghost" onClick={test} disabled={testing}>{testing ? <Spinner /> : "Test Connection"}</button>
          {cfg.lastTestStatus && cfg.lastTestStatus !== "untested" && (
            <Badge tone={cfg.lastTestStatus === "success" ? "green" : "red"}>last test: {cfg.lastTestStatus}</Badge>
          )}
        </div>
        {msg && <p className={`text-sm mt-3 ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </Card>
    </div>
  );
}
