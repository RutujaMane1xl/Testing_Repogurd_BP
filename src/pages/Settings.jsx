import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Modal, Field, Select, Spinner, ErrorText, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import EmailChips, { isEmail } from "../components/EmailChips.jsx";
import FlushPanel from "../components/FlushPanel.jsx";
import { useGuides } from "../guides.jsx";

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

/* The same cleaning the server applies, so a pasted "Host: smtp.x.com" is
   tidied as you leave the field rather than being rejected after a save. */
const cleanHost = (v) =>
  String(v ?? "").trim()
    .replace(/^(?:smtp\s+)?(?:host|server|hostname|smtp[\s_-]*host)\s*[:=]\s*/i, "")
    .replace(/^[a-z][\w+.-]*:\/\//i, "")
    .replace(/\/+$/, "")
    .replace(/:\d+$/, "")
    .trim();
const hostLooksValid = (v) => {
  const h = String(v ?? "").trim();
  return !!h && !/[\s:@/\\,;"'<>()[\]{}]/.test(h);
};

/* One mail server's form. Collapsed to a row until opened, so a list of three
   does not become three screens of fields. */
function ServerRow({ s, index, total, onSave, onTest, onDelete, onMove }) {
  const [draft, setDraft] = useState(s);
  const [open, setOpen] = useState(!s.host);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);
  useEffect(() => { setDraft(s); }, [s]);

  const save = async () => {
    const host = cleanHost(draft.host);
    if (!host) return setMsg({ ok: false, text: "SMTP host is required." });
    if (!hostLooksValid(host)) return setMsg({ ok: false, text: `"${draft.host}" is not a valid hostname. Enter only the server name, such as smtp.example.com.` });
    const port = Number(draft.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return setMsg({ ok: false, text: "Port must be a number between 1 and 65535." });
    if (draft.senderEmail && !isEmail(draft.senderEmail)) return setMsg({ ok: false, text: "Enter a valid sender email address." });
    setBusy("save"); setMsg(null);
    try { await onSave({ ...draft, host }); setMsg({ ok: true, text: "Saved." }); }
    catch (e) { setMsg({ ok: false, text: e.message }); } finally { setBusy(""); }
  };
  const test = async () => {
    setBusy("test"); setMsg(null);
    try { const r = await onTest(); setMsg({ ok: r.ok, text: r.message }); }
    catch (e) { setMsg({ ok: false, text: e.data?.message || e.message }); } finally { setBusy(""); }
  };

  const disabled = s.status === "disabled";
  const role = disabled ? ["Disabled", "slate"] : index === 0 ? ["Active · in use", "green"] : ["Standby", "blue"];

  return (
    <div className={`border border-line rounded-xl mb-3 overflow-hidden ${disabled ? "opacity-70" : ""}`}>
      <div className="flex items-center gap-3 px-4 py-3 bg-surface2/40">
        <span className="w-6 h-6 rounded-md bg-surface2 border border-line grid place-items-center text-[11px] font-bold text-dim shrink-0">{index + 1}</span>
        <button className="text-left min-w-0 flex-1" onClick={() => setOpen((v) => !v)}>
          <p className="text-[13px] font-semibold text-ink truncate">{s.name || s.host || "New mail server"}</p>
          <p className="text-[11.5px] text-muted font-mono truncate">
            {s.host ? `${s.host}:${s.port} · ${String(s.encryption || "tls").toUpperCase()}${s.senderEmail ? ` · ${s.senderEmail}` : ""}` : "not configured yet"}
          </p>
        </button>
        <Badge tone={role[1]}>{role[0]}</Badge>
        {s.lastTestStatus && s.lastTestStatus !== "untested" && (
          <Badge tone={s.lastTestStatus === "success" ? "green" : "red"}>last test: {s.lastTestStatus}</Badge>
        )}
        <div className="flex items-center gap-1 shrink-0">
          <button className="btn-ghost !px-2 !py-1 text-[11px]" disabled={index === 0} onClick={() => onMove(-1)} title="Try this one earlier">↑</button>
          <button className="btn-ghost !px-2 !py-1 text-[11px]" disabled={index === total - 1} onClick={() => onMove(1)} title="Try this one later">↓</button>
          <button className="btn-ghost !px-2.5 !py-1 text-[11px]" onClick={() => setOpen((v) => !v)}>{open ? "Close" : "Edit"}</button>
        </div>
      </div>

      {open && (
        <div className="p-4 border-t border-line">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Name"><input className="input" value={draft.name || ""} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. ZeptoMail — primary" /></Field>
            <Field label="Status"><Select value={draft.status || "active"} onChange={(v) => setDraft({ ...draft, status: v })}
              options={[{ value: "active", label: "Active" }, { value: "disabled", label: "Disabled — never used" }]} /></Field>
            <Field label="SMTP Host">
              {/* Cleaned on blur: pasting a whole "Host: smtp.x.com" line from
                  provider docs is what produced the EBADNAME outage. */}
              <input className="input" value={draft.host || ""} placeholder="smtp.gmail.com"
                onChange={(e) => setDraft({ ...draft, host: e.target.value })}
                onBlur={(e) => setDraft({ ...draft, host: cleanHost(e.target.value) })} />
            </Field>
            <Field label="SMTP Port"><input className="input" type="number" value={draft.port || 587} onChange={(e) => setDraft({ ...draft, port: +e.target.value })} placeholder="587" /></Field>
            <Field label="Username"><input className="input" value={draft.username || ""} onChange={(e) => setDraft({ ...draft, username: e.target.value })} placeholder="SMTP username / email" /></Field>
            <Field label={`Password ${draft.hasPassword ? "(set — leave blank to keep)" : ""}`}>
              <input className="input" type="password" value={draft.password || ""} onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                placeholder={draft.hasPassword ? "•••••••• (unchanged)" : "SMTP password / app password"} />
            </Field>
            <Field label="Encryption"><Select value={draft.encryption || "tls"} onChange={(v) => setDraft({ ...draft, encryption: v })} options={ENCRYPTION} /></Field>
            <Field label="Sender Name"><input className="input" value={draft.senderName || ""} onChange={(e) => setDraft({ ...draft, senderName: e.target.value })} placeholder="e.g. RepoGuard Security" /></Field>
            <Field label="Sender Email"><input className="input" value={draft.senderEmail || ""} onChange={(e) => setDraft({ ...draft, senderEmail: e.target.value })} placeholder="noreply@yourcompany.com" /></Field>
          </div>
          <div className="flex items-center gap-3 mt-5 flex-wrap">
            <button className="btn-primary" onClick={save} disabled={!!busy}>{busy === "save" ? <Spinner /> : "Save"}</button>
            <button className="btn-ghost" onClick={test} disabled={!!busy || !s.host}>{busy === "test" ? <Spinner /> : "Test this server"}</button>
            <span className="flex-1" />
            <button className="btn-ghost !text-danger" onClick={onDelete} disabled={total <= 1}
              title={total <= 1 ? "The only mail server cannot be deleted — disable it instead" : "Delete this server"}>Delete</button>
          </div>
          {msg && <p className={`text-sm mt-3 ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
          {!msg && s.lastTestMessage && s.lastTestStatus === "failed" && (
            <p className="text-sm mt-3 text-danger">{s.lastTestMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}

function SmtpTab() {
  const [servers, setServers] = useState(null);
  const [msg, setMsg] = useState(null);

  const load = () => api.get("/smtp").then((r) => setServers(r.servers || [])).catch(() => setServers([]));
  useEffect(() => { load(); }, []);
  if (!servers) return <Spinner />;

  const saveOne = async (s) => {
    const updated = s._id ? await api.put(`/smtp/${s._id}`, s) : await api.post("/smtp", s);
    setServers((list) => (s._id ? list.map((x) => (x._id === updated._id ? updated : x)) : [...list.filter((x) => x._id), updated]));
  };
  const testOne = async (s) => {
    const r = await api.post(`/smtp/${s._id}/test`);
    await load();
    return r;
  };
  const removeOne = async (s) => {
    if (!s._id) return setServers((l) => l.filter((x) => x._id));
    setMsg(null);
    try { await api.del(`/smtp/${s._id}`); await load(); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  const move = async (i, by) => {
    const next = [...servers];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setServers(next); // optimistic, so the row does not jump back while saving
    try { const r = await api.put("/smtp/order", { ids: next.map((s) => s._id).filter(Boolean) }); setServers(r.servers || next); }
    catch (e) { setMsg({ ok: false, text: e.message }); await load(); }
  };
  const addBlank = () => setServers((l) => [...l, { port: 587, encryption: "tls", status: "active", senderName: "RepoGuard" }]);

  const active = servers.filter((s) => s.status !== "disabled" && s.host);
  return (
    <Card className="max-w-3xl">
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div>
          <p className="text-[13.5px] font-semibold text-ink">Mail servers</p>
          <p className="text-[12px] text-muted mt-0.5">
            Tried in order. If one fails, the next takes over — so a single provider being down no longer stops every email.
          </p>
        </div>
        <button className="btn-primary !py-1.5 !px-3 text-[13px]" onClick={addBlank}>+ Add server</button>
      </div>

      {servers.length === 0 && <p className="text-sm text-muted">No mail server configured yet.</p>}
      {servers.map((s, i) => (
        <ServerRow key={s._id || `new-${i}`} s={s} index={i} total={servers.length}
          onSave={(d) => saveOne(d)} onTest={() => testOne(s)} onDelete={() => removeOne(s)} onMove={(by) => move(i, by)} />
      ))}

      {active.length === 1 && (
        <p className="text-[12px] text-muted mt-1">
          Only one server can send. Add a second so email keeps working if this one fails.
        </p>
      )}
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

export default function Settings() {
  const { user } = useAuth();
  // The whole Settings area is platform configuration — super admins only.
  const tabs = [["smtp", "SMTP"], ["templates", "Email Templates"], ["recipients", "Recipients"], ["data", "Data Management"], ["preferences", "Preferences"]];
  const [tab, setTab] = useState("smtp");

  if (!user?.isSuperAdmin) {
    return (
      <div>
        <PageHeader title="Settings" subtitle="Platform configuration." />
        <Card><p className="text-dim text-sm">These settings are managed by a platform super admin.</p></Card>
      </div>
    );
  }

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
      {tab === "data" && <FlushPanel />}
      {tab === "preferences" && <PreferencesTab />}
    </div>
  );
}

/* ---------------- Preferences (guides) ---------------- */
function PreferencesTab() {
  const guides = useGuides();
  const toast = useToast();
  return (
    <Card className="max-w-2xl">
      <h3 className="font-semibold text-ink">Guides</h3>
      <p className="text-xs text-muted mt-1 mb-4">Control the "How it works" guide cards shown across the app.</p>
      <div className="flex items-center justify-between gap-3 pt-4 border-t border-line">
        <div>
          <p className="text-sm font-medium text-ink">Reset Guides</p>
          <p className="text-[11px] text-muted mt-0.5">Restore every hidden or collapsed guide and show all "How it works" cards again.</p>
        </div>
        <button className="btn-ghost !py-1.5 !px-3 text-xs shrink-0"
          onClick={async () => { await guides?.reset(); toast.success("Guides reset", "All How-it-works guides are visible again."); }}>
          <Icon name="refresh" className="w-3.5 h-3.5" /> Reset Guides
        </button>
      </div>
    </Card>
  );
}
