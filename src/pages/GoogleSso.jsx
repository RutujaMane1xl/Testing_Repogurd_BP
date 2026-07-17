import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Field, Badge, Spinner, ErrorText, useToast, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import { relativeTime } from "../utils/relativeTime.js";

// The multi-colour Google mark. Inline (not in icons.jsx) because that set is
// single-colour `currentColor` glyphs and this must keep Google's brand colours.
function GoogleMark({ className = "w-5 h-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" />
      <path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" />
      <path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14z" />
      <path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8C16.9 3 14.7 2 12 2a10 10 0 0 0-8.9 5.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" />
    </svg>
  );
}

const STEPS = [
  <>Open <b className="text-ink">Google Cloud Console</b> → APIs &amp; Services → Credentials.</>,
  <>Create an <b className="text-ink">OAuth client ID</b> of type <b className="text-ink">Web application</b>.</>,
  <>Paste the <b className="text-ink">redirect URI</b> from this page into it.</>,
  <>Copy the <b className="text-ink">Client ID</b> and <b className="text-ink">Secret</b> back here, then Save.</>,
  <>Press <b className="text-ink">Test connection</b>, then turn <b className="text-ink">Enable</b> on.</>,
];

export default function GoogleSso() {
  const { user } = useAuth();
  const toast = useToast();
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState({ clientId: "", clientSecret: "", enabled: false });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    api.get("/sso/google")
      .then((d) => { setCfg(d); setForm({ clientId: d.clientId || "", clientSecret: "", enabled: !!d.enabled }); })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  // Belt and braces: the nav already hides this and the API returns 403, but a
  // super admin is the only one who should ever render the page at all.
  if (!user?.isSuperAdmin) return <Navigate to="/" replace />;

  const dirty = cfg && (form.clientId !== (cfg.clientId || "") || form.clientSecret !== "" || form.enabled !== !!cfg.enabled);
  const reset = () => { setForm({ clientId: cfg.clientId || "", clientSecret: "", enabled: !!cfg.enabled }); setError(""); };

  const save = async () => {
    setError("");
    if (form.enabled && !form.clientId.trim()) return setError("A Client ID is required to enable Google SSO.");
    if (form.enabled && !cfg.hasSecret && !form.clientSecret.trim()) return setError("A Client Secret is required to enable Google SSO.");
    setSaving(true);
    try {
      // Only send the secret when the admin actually typed one — an empty value
      // means "keep the stored secret", never "erase it".
      const payload = { clientId: form.clientId.trim(), enabled: form.enabled };
      if (form.clientSecret.trim()) payload.clientSecret = form.clientSecret.trim();
      const d = await api.put("/sso/google", payload);
      setCfg(d);
      setForm({ clientId: d.clientId || "", clientSecret: "", enabled: !!d.enabled });
      toast.success("Saved", d.enabled ? "Google sign-in is live for every organization." : "Configuration saved.");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const test = async () => {
    setTesting(true);
    try {
      const r = await api.post("/sso/google/test");
      r.ok ? toast.success("Credentials accepted", r.message) : toast.error("Test failed", r.message);
    } catch (e) { toast.error("Test failed", e.message); } finally { setTesting(false); }
  };

  const copyUri = () => {
    navigator.clipboard?.writeText(cfg.redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!cfg) return <div className="h-64 grid place-items-center">{error ? <ErrorText>{error}</ErrorText> : <Spinner />}</div>;

  const live = cfg.enabled && cfg.configured;

  return (
    <div>
      <PageHeader title="Google SSO"
        subtitle="Configure one Google OAuth app for the whole platform. Every organization signs in through it."
        actions={<button className="btn-ghost" onClick={test} disabled={testing}>{testing ? <Spinner /> : "Test connection"}</button>} />

      {/* status strip */}
      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-11 h-11 rounded-xl grid place-items-center bg-surface2 border border-line shrink-0"><GoogleMark className="w-6 h-6" /></div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-ink">Google OAuth</span>
              <Badge tone={live ? "green" : "slate"}>{live ? "Enabled" : cfg.enabled ? "Incomplete" : "Disabled"}</Badge>
            </div>
            <p className="text-xs text-muted mt-0.5">
              {cfg.updatedAt ? <>Last updated {relativeTime(cfg.updatedAt)}{cfg.updatedByName ? <> by <span className="text-dim">{cfg.updatedByName}</span></> : null}</> : "Not configured yet."}
            </p>
          </div>
          <label className="ml-auto flex items-center gap-2.5 text-sm text-dim shrink-0 cursor-pointer">
            Enable Google SSO
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          </label>
        </div>
      </Card>

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        {/* credentials */}
        <div className="lg:col-span-2">
          <Card pad={false}>
            <div className="px-4 py-3.5 border-b border-line flex items-center gap-2">
              <Icon name="lock" className="w-4 h-4 text-brand" />
              <p className="text-sm font-semibold text-ink">OAuth credentials</p>
            </div>

            <div className={`p-4 space-y-4 ${form.enabled ? "" : "opacity-60"}`}>
              <Field label="Client ID" required hint="Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs.">
                <input className={`${inputCls(false)} font-mono text-xs`} value={form.clientId}
                  onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                  placeholder="1234567890-abc123.apps.googleusercontent.com" />
              </Field>

              <Field label="Client Secret" required={!cfg.hasSecret}>
                <div className="flex gap-2">
                  <input className={`${inputCls(false)} font-mono text-xs`} type={showSecret ? "text" : "password"}
                    value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })}
                    placeholder={cfg.hasSecret ? "•••••••••• (stored — type to replace)" : "GOCSPX-…"} />
                  <button type="button" className="btn-ghost text-xs shrink-0" onClick={() => setShowSecret((s) => !s)}>{showSecret ? "Hide" : "Show"}</button>
                </div>
                <p className="text-[11px] text-ok mt-1">
                  🔒 Encrypted at rest (AES-256-GCM). Never sent back to the browser
                  {cfg.hasSecret ? " — leave blank to keep the stored secret." : "."}
                </p>
              </Field>

              <Field label="Authorized redirect URI">
                <div className="flex gap-2">
                  <input className={`${inputCls(false)} font-mono text-xs`} readOnly value={cfg.redirectUri} onFocus={(e) => e.target.select()} />
                  <button type="button" className="btn-ghost text-xs shrink-0" onClick={copyUri}>{copied ? "Copied!" : "Copy"}</button>
                </div>
                <p className="text-[11px] text-muted mt-1 flex items-center gap-1.5 flex-wrap">
                  <Badge tone={cfg.environment === "production" ? "green" : "slate"}>{cfg.environment}</Badge>
                  <span>Paste this into your Google OAuth client's Authorized redirect URIs — it must match exactly.</span>
                </p>
                {/* A localhost callback in production can never work: Google has
                    to reach this URL from the user's browser. */}
                {cfg.environment === "production" && cfg.redirectUriLocal && (
                  <p className="text-[11px] text-danger mt-1.5">
                    ⚠ This points at localhost but you're running in production — Google can't reach it. Set <span className="font-mono">PROD_API_URL</span> to your public API domain and restart.
                  </p>
                )}
                <p className="text-[11px] text-muted mt-1">
                  Comes from <span className="font-mono">{cfg.environment === "production" ? "PROD_API_URL" : "DEV_API_URL"}</span>. Development and production have different URIs — register <b className="text-dim">both</b> in Google so one client works for each.
                </p>
              </Field>

              <div className="rounded-lg border border-warn/35 bg-warn/8 p-3 text-[12.5px] text-warn leading-relaxed">
                <b>Before enabling:</b> add the redirect URI above to Google, and add your sign-in domain to <b>Authorized JavaScript origins</b>. A mismatch is the most common cause of <span className="font-mono">redirect_uri_mismatch</span>.
              </div>

              <ErrorText>{error}</ErrorText>
            </div>

            <div className="px-4 py-3 border-t border-line flex items-center justify-end gap-2 flex-wrap">
              {dirty && <span className="text-[11px] text-warn font-medium mr-auto">Unsaved changes</span>}
              <button className="btn-ghost text-sm" onClick={reset} disabled={!dirty}>Reset</button>
              <button className="btn-primary text-sm inline-flex items-center gap-2" onClick={save} disabled={!dirty || saving}>
                {saving ? <Spinner /> : <Icon name="check" className="w-4 h-4" />} Save configuration
              </button>
            </div>
          </Card>
        </div>

        {/* helper panels */}
        <div className="space-y-5">
          <Card>
            <p className="text-sm font-semibold text-ink mb-3">Set up in Google</p>
            <ol className="space-y-2.5 text-[12.5px] text-dim">
              {STEPS.map((s, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="w-5 h-5 rounded-md grid place-items-center text-[10px] font-bold shrink-0 bg-brand/12 text-brand">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="border-ok/30">
            <p className="text-sm font-semibold text-ok mb-2.5">Security</p>
            <ul className="space-y-2 text-[12.5px] text-dim">
              <li className="flex gap-2"><span className="text-ok">✓</span> Secret encrypted at rest, never sent to any browser.</li>
              <li className="flex gap-2"><span className="text-ok">✓</span> This page and its API are Super Admin only.</li>
              <li className="flex gap-2"><span className="text-ok">✓</span> Every change is written to the Audit Log (never the secret).</li>
              <li className="flex gap-2"><span className="text-ok">✓</span> Sign-in only matches an existing, active account.</li>
              <li className="flex gap-2"><span className="text-ok">✓</span> Disabled users and suspended access are refused.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
