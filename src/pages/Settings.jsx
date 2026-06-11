import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, ErrorText, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import EmailChips, { isEmail } from "../components/EmailChips.jsx";

const ENCRYPTION = [
  { value: "tls", label: "TLS (STARTTLS)" },
  { value: "ssl", label: "SSL" },
  { value: "none", label: "None" },
];

const CAT_LABELS = {
  account: "Account & Access",
  scans: "Scans & Security",
  repos: "Repositories & Schedules",
  system: "System",
};
const CAT_ORDER = ["account", "scans", "repos", "system"];

// Small toggle switch.
function Switch({ on, onChange, title }) {
  return (
    <button type="button" title={title} onClick={onChange}
      className={`relative w-9 h-5 rounded-full transition shrink-0 ${on ? "bg-ok" : "bg-line"}`}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function SmtpTab() {
  const [cfg, setCfg] = useState(null);
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => { api.get("/smtp").then(setCfg).catch(() => setCfg({})); }, []);
  if (!cfg) return <Spinner />;

  const save = async () => {
    setSaving(true); setMsg(null);
    try { const updated = await api.put("/smtp", cfg); setCfg({ ...updated, password: "" }); setMsg({ ok: true, text: "Settings saved." }); }
    catch (e) { setMsg({ ok: false, text: e.message }); } finally { setSaving(false); }
  };
  const test = async () => {
    setTesting(true); setMsg(null);
    try { const r = await api.post("/smtp/test"); setMsg({ ok: r.ok, text: r.message }); }
    catch (e) { setMsg({ ok: false, text: e.data?.message || e.message }); } finally { setTesting(false); }
  };

  return (
    <Card className="max-w-2xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="SMTP Host"><input className="input" value={cfg.host || ""} onChange={(e) => setCfg({ ...cfg, host: e.target.value })} placeholder="smtp.gmail.com" /></Field>
        <Field label="SMTP Port"><input className="input" type="number" value={cfg.port || 587} onChange={(e) => setCfg({ ...cfg, port: +e.target.value })} placeholder="587" /></Field>
        <Field label="Username"><input className="input" value={cfg.username || ""} onChange={(e) => setCfg({ ...cfg, username: e.target.value })} placeholder="SMTP username / email" /></Field>
        <Field label={`Password ${cfg.hasPassword ? "(set — leave blank to keep)" : ""}`}>
          <input className="input" type="password" value={cfg.password || ""} onChange={(e) => setCfg({ ...cfg, password: e.target.value })} placeholder={cfg.hasPassword ? "•••••••• (unchanged)" : "SMTP password / app password"} />
        </Field>
        <Field label="Encryption"><Select value={cfg.encryption || "tls"} onChange={(v) => setCfg({ ...cfg, encryption: v })} options={ENCRYPTION} /></Field>
        <Field label="Sender Name"><input className="input" value={cfg.senderName || ""} onChange={(e) => setCfg({ ...cfg, senderName: e.target.value })} placeholder="e.g. RepoGuard Security" /></Field>
        <Field label="Sender Email"><input className="input" value={cfg.senderEmail || ""} onChange={(e) => setCfg({ ...cfg, senderEmail: e.target.value })} placeholder="noreply@yourcompany.com" /></Field>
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
  );
}

function TemplatesTab() {
  const toast = useToast();
  const [templates, setTemplates] = useState(null);
  const [editing, setEditing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = () => api.get("/email-templates").then(setTemplates).catch(() => setTemplates([]));
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    try { await api.put(`/email-templates/${editing._id}`, editing); setEditing(null); setPreview(null); load(); toast.success("Template saved"); }
    catch (e) { toast.error("Save failed", e.message); }
    finally { setSaving(false); }
  };
  const toggleEnabled = async (t) => {
    setTemplates((list) => list.map((x) => (x._id === t._id ? { ...x, enabled: !x.enabled } : x)));
    try { await api.put(`/email-templates/${t._id}`, { enabled: !t.enabled }); }
    catch (e) { toast.error("Update failed", e.message); load(); }
  };
  const doPreview = async () => { setPreview(await api.post(`/email-templates/${editing._id}/preview`, { vars: {} })); };

  if (!templates) return <Spinner />;

  const editRecipientsInvalid = editing ? (editing.recipients || []).filter((e) => !isEmail(e)).length : 0;
  const groups = CAT_ORDER
    .map((c) => [c, templates.filter((t) => (t.category || "system") === c)])
    .filter(([, arr]) => arr.length);

  return (
    <div className="space-y-8">
      {groups.map(([cat, list]) => (
        <div key={cat}>
          <div className="flex items-center gap-3 mb-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted">{CAT_LABELS[cat]}</h2>
            <span className="text-[11px] text-muted bg-surface2 border border-line rounded-full px-2 py-0.5">{list.length}</span>
            <div className="flex-1 h-px bg-line" />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {list.map((t) => (
              <Card key={t._id}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-ink">{t.name}</h3>
                  <Badge tone={t.enabled ? "green" : "slate"}>{t.enabled ? "enabled" : "disabled"}</Badge>
                </div>
                <p className="text-xs text-muted mt-1 min-h-[32px]">{t.description || t.subject}</p>
                {(t.recipients?.length > 0) && (
                  <p className="text-[11px] text-brand mt-1 flex items-center gap-1"><Icon name="users" className="w-3 h-3" /> {t.recipients.length} custom recipient(s)</p>
                )}
                <div className="flex items-center justify-between mt-3">
                  <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => setEditing({ ...t, recipients: t.recipients || [] })}>Edit</button>
                  <Switch on={t.enabled} onChange={() => toggleEnabled(t)} title={t.enabled ? "Disable" : "Enable"} />
                </div>
              </Card>
            ))}
          </div>
        </div>
      ))}

      <Modal open={!!editing} onClose={() => { setEditing(null); setPreview(null); }} wide
        title={editing ? `Edit · ${editing.name}` : ""}
        footer={<>
          <button className="btn-ghost" onClick={doPreview}>Preview</button>
          <button className="btn-primary" onClick={save} disabled={saving || editRecipientsInvalid > 0}>{saving ? <Spinner /> : "Save"}</button>
        </>}>
        {editing && (
          <div className="space-y-4">
            <Field label="Template name"><input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Welcome email" /></Field>
            <Field label="Subject"><input className="input" value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} placeholder="e.g. Welcome to {{appName}}" /></Field>
            <Field label="Body (HTML, supports {{variables}})">
              <textarea className="input font-mono text-xs" rows={8} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} placeholder="<p>Hello {{name}}, …</p>" />
            </Field>
            <Field label="Recipients override (optional)">
              <EmailChips value={editing.recipients || []} onChange={(r) => setEditing({ ...editing, recipients: r })}
                placeholder="Leave empty to use the global recipients…" />
              <p className="text-xs text-muted mt-1">Comma-separated. When empty, this template uses the global list from the <b>Recipients</b> tab.{editRecipientsInvalid > 0 && <span className="text-danger"> Remove invalid address(es) to save.</span>}</p>
            </Field>
            <label className="flex items-center gap-2 text-sm text-dim">
              <input type="checkbox" checked={editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} /> Enabled
            </label>
            {preview && (
              <div className="card overflow-hidden" style={{ padding: 0 }}>
                <p className="text-xs text-muted px-3 py-2 border-b border-line">Subject · <span className="text-ink font-medium">{preview.subject}</span></p>
                <iframe title="Email preview" srcDoc={preview.body} className="w-full bg-white" style={{ height: 440, border: 0 }} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function RecipientsTab() {
  const toast = useToast();
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [bulk, setBulk] = useState("");

  useEffect(() => { api.get("/notification-settings").then(setCfg).catch(() => setCfg({ recipients: [], notifySuperAdmins: true })); }, []);
  if (!cfg) return <Spinner />;

  const invalid = cfg.recipients.filter((e) => !isEmail(e));
  const setRecipients = (recipients) => setCfg({ ...cfg, recipients });

  const applyBulk = () => {
    const tokens = bulk.split(/[\s,;]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    const next = [...cfg.recipients];
    for (const t of tokens) if (!next.includes(t)) next.push(t);
    setRecipients(next); setBulk("");
  };
  const save = async () => {
    setSaving(true);
    try { const u = await api.put("/notification-settings", cfg); setCfg(u); toast.success("Recipients saved"); }
    catch (e) { toast.error("Save failed", e.message); } finally { setSaving(false); }
  };
  const test = async () => {
    setTesting(true);
    try {
      const r = await api.post("/notification-settings/test");
      r.ok ? toast.success("Test email sent", `Delivered to ${r.count} recipient(s).`) : toast.error("Test failed", r.message);
    } catch (e) { toast.error("Test failed", e.data?.message || e.message); } finally { setTesting(false); }
  };

  return (
    <Card className="max-w-2xl">
      <h3 className="font-semibold text-ink">Notification recipients</h3>
      <p className="text-sm text-muted mt-1 mb-5">Who receives system emails (scan results, security alerts, schedule failures). Add as many addresses as you like — separate them with commas.</p>

      <Field label="Recipient email addresses">
        <EmailChips value={cfg.recipients} onChange={setRecipients} />
        <p className="text-xs text-muted mt-1">
          Press <b>comma</b> or <b>Enter</b> to add. Paste a whole comma-separated list and it splits automatically.
          {invalid.length > 0 && <span className="text-danger"> {invalid.length} invalid address(es) — fix or remove before saving.</span>}
        </p>
      </Field>

      <Field label="Or paste a comma-separated list">
        <div className="flex gap-2">
          <textarea className="input text-xs" rows={2} value={bulk} onChange={(e) => setBulk(e.target.value)}
            placeholder="alerts@acme.com, security@acme.com, devops@acme.com" />
          <button className="btn-ghost self-start" onClick={applyBulk} disabled={!bulk.trim()}>Add</button>
        </div>
      </Field>

      <label className="flex items-center gap-3 bg-surface2 border border-line rounded-xl px-4 py-3 mt-2 cursor-pointer">
        <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={cfg.notifySuperAdmins}
          onChange={(e) => setCfg({ ...cfg, notifySuperAdmins: e.target.checked })} />
        <span className="flex-1">
          <span className="block text-sm text-ink font-medium">Also send to all Super Admins</span>
          <span className="block text-xs text-muted">Every super admin always gets a copy, in addition to the addresses above.</span>
        </span>
      </label>

      <div className="flex items-center gap-3 mt-5">
        <button className="btn-primary" onClick={save} disabled={saving || invalid.length > 0}>{saving ? <Spinner /> : "Save recipients"}</button>
        <button className="btn-ghost" onClick={test} disabled={testing}>{testing ? <Spinner /> : "Send test email"}</button>
      </div>
    </Card>
  );
}

function DataFlushTab() {
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api.get("/admin/data-stats").then(setStats).catch(() => setStats({ flushable: {}, protected: {} }));
  useEffect(() => { load(); }, []);

  const toggle = (k) => setSelected((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const flush = async () => {
    setBusy(true);
    try {
      const res = await api.post("/admin/flush", { targets: [...selected], confirm: confirmText });
      const total = Object.values(res.deleted).reduce((a, b) => a + b, 0);
      toast.success("Data flushed", `${total} record(s) removed.`);
      setSelected(new Set()); setConfirmOpen(false); setConfirmText(""); load();
    } catch (e) { toast.error("Flush failed", e.message); } finally { setBusy(false); }
  };

  if (!stats) return <Spinner />;
  const items = Object.entries(stats.flushable || {});

  return (
    <div className="max-w-2xl space-y-4">
      <div className="flex items-start gap-2.5 text-sm rounded-lg px-3 py-2.5 bg-warn/10 border border-warn/25 text-warn">
        <Icon name="alert" className="w-4 h-4 mt-0.5 shrink-0" />
        <span>Flushing permanently deletes the selected data. <b>Projects and repositories are protected</b> and never removed.</span>
      </div>

      <Card pad={false} className="overflow-hidden">
        <div className="px-5 py-3 border-b border-line text-xs font-bold uppercase tracking-wide text-muted">Flushable data</div>
        {items.map(([key, { label, count }]) => (
          <label key={key} className="flex items-center gap-3 px-5 py-3 border-b border-line/60 last:border-0 hover:bg-surface2/40 cursor-pointer">
            <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={selected.has(key)} onChange={() => toggle(key)} disabled={count === 0} />
            <span className="flex-1 text-ink">{label}</span>
            <Badge tone={count ? "blue" : "slate"}>{count}</Badge>
          </label>
        ))}
      </Card>

      <Card pad={false} className="overflow-hidden opacity-80">
        <div className="px-5 py-3 border-b border-line text-xs font-bold uppercase tracking-wide text-muted">Protected (never flushed)</div>
        {Object.entries(stats.protected || {}).map(([key, count]) => (
          <div key={key} className="flex items-center gap-3 px-5 py-3 border-b border-line/60 last:border-0">
            <Icon name="lock" className="w-4 h-4 text-muted" />
            <span className="flex-1 text-dim capitalize">{key}</span>
            <Badge tone="green">{count}</Badge>
          </div>
        ))}
      </Card>

      <button className="btn-danger" disabled={selected.size === 0} onClick={() => { setConfirmText(""); setConfirmOpen(true); }}>
        <Icon name="trash" className="w-4 h-4" /> Flush selected ({selected.size})
      </button>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm data flush"
        footer={<>
          <button className="btn-ghost" onClick={() => setConfirmOpen(false)}>Cancel</button>
          <button className="btn-danger" onClick={flush} disabled={busy || confirmText !== "FLUSH"}>{busy ? <Spinner /> : "Flush data"}</button>
        </>}>
        <div className="space-y-3">
          <p className="text-sm text-dim">You're about to permanently delete:</p>
          <ul className="text-sm text-ink list-disc pl-5 space-y-0.5">
            {[...selected].map((k) => <li key={k}>{stats.flushable[k]?.label} <span className="text-muted">({stats.flushable[k]?.count})</span></li>)}
          </ul>
          <Field label='Type "FLUSH" to confirm'>
            <input className="input font-mono" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="FLUSH" autoFocus />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

export default function Settings() {
  const { can } = useAuth();
  const [tab, setTab] = useState("smtp");
  const tabs = [["smtp", "SMTP"], ["templates", "Email Templates"], ["recipients", "Recipients"]];
  if (can("manage:system")) tabs.push(["data", "Data Flush"]);

  return (
    <div>
      <PageHeader title="Settings" subtitle="SMTP, email templates, recipients and data management." />
      <div className="flex gap-2 mb-5 border-b border-line">
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${tab === k ? "border-brand text-ink" : "border-transparent text-dim hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "smtp" && <SmtpTab />}
      {tab === "templates" && <TemplatesTab />}
      {tab === "recipients" && <RecipientsTab />}
      {tab === "data" && <DataFlushTab />}
    </div>
  );
}
