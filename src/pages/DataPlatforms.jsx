import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Spinner, EmptyState, Modal, Field, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

/* ---------------------------------------------------------------------------
 * Data Platforms — super-admin surface for the SoftwareWatch Gateway's API
 * keys. External platforms read this product's data through those keys, so a
 * key is granted the narrowest scope that does the job: a whole domain, a
 * single resource, or everything (*).
 *
 * A generated key is shown exactly ONCE — it is stored only as a hash and can
 * never be retrieved again.
 * ------------------------------------------------------------------------- */

const STATUS_TONE = {
  active: "bg-ok/15 text-ok",
  disabled: "bg-surface2 text-muted border border-line",
  revoked: "bg-danger/15 text-danger",
  expired: "bg-warn/15 text-warn",
};

const PAGE_STYLE = `
.dp-page .catrow{ letter-spacing:.07em }
.dp-page .dcard.sel{ border-color: rgb(var(--c-accent) / .45); background: rgb(var(--c-accent) / .06); }
.dp-page .dcard.dis{ opacity:.4; pointer-events:none }
.dp-page .chev{ transition: transform .18s }
.dp-page .dcard.open .chev{ transform: rotate(180deg) }
`;

function StatusPill({ status }) {
  return (
    <span className={`inline-flex items-center text-[10.5px] font-bold px-2.5 py-1 rounded-full capitalize ${STATUS_TONE[status] || STATUS_TONE.disabled}`}>
      {status}
    </span>
  );
}

/** One domain card in the access picker. */
function DomainCard({ domain, picked, onToggleDomain, onToggleResource, disabled }) {
  const [open, setOpen] = useState(false);
  const resScopes = domain.resources.map((r) => `${domain.slug}/${r}`);
  const pickedRes = resScopes.filter((s) => picked.has(s));
  const whole = picked.has(domain.slug);
  const selected = whole || pickedRes.length > 0;

  return (
    <div className={`dp-card dcard border border-line rounded-xl bg-surface overflow-hidden ${selected ? "sel" : ""} ${disabled ? "dis" : ""} ${open ? "open" : ""}`}>
      <div className="flex items-center gap-2.5 px-3 py-2.5 cursor-pointer" onClick={() => setOpen((o) => !o)}>
        <input
          type="checkbox"
          className="w-4 h-4 shrink-0 cursor-pointer accent-[rgb(var(--c-accent))]"
          checked={whole}
          ref={(el) => { if (el) el.indeterminate = !whole && pickedRes.length > 0; }}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggleDomain(domain)}
        />
        <span className="min-w-0">
          <b className="block text-[12.5px] font-semibold text-ink truncate">{domain.label}</b>
          <code className="text-[10.5px] text-muted font-mono">{domain.slug}</code>
        </span>
        {domain.pii && <span className="text-[8.5px] font-extrabold px-1.5 py-0.5 rounded bg-warn/15 text-warn border border-warn/30">PII</span>}
        <span className="ml-auto text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface2 text-muted border border-line whitespace-nowrap">
          {whole ? domain.resources.length : pickedRes.length}/{domain.resources.length}
        </span>
        <Icon name="chevronDown" className="chev w-3.5 h-3.5 text-muted shrink-0" />
      </div>
      {open && (
        <div className="border-t border-line bg-surface2 pl-9 pr-3 py-2">
          {domain.resources.length === 0 && <p className="text-[11.5px] text-muted italic py-1">No resources exposed yet.</p>}
          {domain.resources.map((r) => (
            <label key={r} className="flex items-center gap-2 py-1 text-xs cursor-pointer" onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                className="w-3.5 h-3.5 accent-[rgb(var(--c-accent))]"
                checked={whole || picked.has(`${domain.slug}/${r}`)}
                disabled={whole}
                onChange={() => onToggleResource(domain, r)}
              />
              <code className="font-mono text-dim">{domain.slug}/{r}</code>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DataPlatforms() {
  const toast = useToast();
  const [platforms, setPlatforms] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);

  // create dialog
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [wildcard, setWildcard] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [allowedIps, setAllowedIps] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  // reveal-once
  const [revealed, setRevealed] = useState(null); // { fullKey, platform }
  const [confirm, setConfirm] = useState(null); // { type, id, label }

  const load = () => api.get("/software-watch-admin/platforms").then(setPlatforms).catch(() => setPlatforms([]));
  useEffect(() => { load(); }, [reloadKey]);
  useEffect(() => {
    api.get("/software-watch-admin/scope-catalog").then((r) => setCatalog(r?.categories || [])).catch(() => setCatalog([]));
  }, []);

  const resetForm = () => {
    setName(""); setDescription(""); setQuery(""); setWildcard(false);
    setPicked(new Set()); setAllowedIps(""); setExpiresAt(""); setAdvanced(false);
  };

  const toggleDomain = (domain) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(domain.slug)) n.delete(domain.slug);
    else { n.add(domain.slug); domain.resources.forEach((r) => n.delete(`${domain.slug}/${r}`)); }
    return n;
  });
  const toggleResource = (domain, r) => setPicked((s) => {
    const n = new Set(s);
    const id = `${domain.slug}/${r}`;
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });

  const scopes = wildcard ? ["*"] : [...picked];
  const canCreate = name.trim() && scopes.length > 0 && !saving;

  // filter the catalogue by the search box
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    return catalog
      .map((c) => ({
        ...c,
        domains: c.domains.filter(
          (d) => d.slug.includes(q) || d.label.toLowerCase().includes(q) || d.resources.some((r) => r.toLowerCase().includes(q))
        ),
      }))
      .filter((c) => c.domains.length);
  }, [catalog, query]);

  const create = async () => {
    setSaving(true);
    try {
      const res = await api.post("/software-watch-admin/platforms", {
        name: name.trim(), description: description.trim(), scopes,
        allowedIps, expiresAt: expiresAt || null,
      });
      setOpen(false); resetForm();
      setRevealed({ fullKey: res.fullKey, platform: res.platform?.name || name.trim() });
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Could not create platform", e.message); }
    setSaving(false);
  };

  const rotate = async (p) => {
    try {
      const existing = p.keys.find((k) => k.status === "active") || p.keys[0];
      const res = await api.post(`/software-watch-admin/platforms/${p._id}/keys`, {
        scopes: existing?.scopes?.length ? existing.scopes : ["*"],
        allowedIps: existing?.allowedIps || [],
      });
      setRevealed({ fullKey: res.fullKey, platform: p.name });
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Could not issue key", e.message); }
  };

  const setKeyEnabled = async (key, enabled) => {
    try {
      await api.patch(`/software-watch-admin/keys/${key._id}`, { enabled });
      toast.success(enabled ? "Key enabled" : "Key disabled");
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Update failed", e.message); }
  };

  const doConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    try {
      if (c.type === "revoke") {
        await api.post(`/software-watch-admin/keys/${c.id}/revoke`);
        toast.success("Key revoked", "The gateway now rejects it with 401.");
      } else {
        await api.patch(`/software-watch-admin/platforms/${c.id}`, { enabled: false });
        toast.success("Platform disabled", "All of its keys stop working.");
      }
      setReloadKey((k) => k + 1);
    } catch (e) { toast.error("Action failed", e.message); }
  };

  const copyKey = async () => {
    try { await navigator.clipboard.writeText(revealed.fullKey); toast.success("Copied", "Paste it into the platform now."); }
    catch { toast.error("Copy failed", "Select the key and copy it manually."); }
  };

  const totalKeys = (platforms || []).reduce((n, p) => n + p.keys.filter((k) => k.status === "active").length, 0);

  if (!platforms) return <Spinner />;

  return (
    <div className="dp-page">
      <style>{PAGE_STYLE}</style>

      <PageHeader
        title="Data Platforms"
        subtitle="External platforms allowed to read this product's data through the SoftwareWatch Gateway. Each key grants only the scopes you choose."
        actions={<button className="btn-primary" onClick={() => { resetForm(); setOpen(true); }}><Icon name="plus" className="w-4 h-4" /> New data platform</button>}
      />

      {/* Standing reminder: keys expose real customer data. */}
      <div className="flex items-start gap-2.5 mb-5 px-4 py-3 rounded-xl border border-warn/40 bg-warn/8 text-[12.5px] text-dim">
        <Icon name="alert" className="w-4 h-4 text-warn shrink-0 mt-0.5" />
        <p>
          A key grants an outside system read access to <b className="text-ink">every organisation's data</b> within the scopes you tick — including member names, email addresses and activity. Grant the narrowest scope that does the job, and revoke keys you no longer use.
          {totalKeys === 0 && <> No active keys exist right now, so the gateway rejects every request.</>}
        </p>
      </div>

      {platforms.length === 0 ? (
        <EmptyState icon="🔌" title="No data platforms yet" hint="Create one to issue an API key for the SoftwareWatch Gateway." />
      ) : (
        <div className="space-y-3.5">
          {platforms.map((p) => (
            <Card key={p._id} pad={false} className="overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3 border-b border-line flex-wrap">
                <div className="w-9 h-9 rounded-lg grid place-items-center bg-brand/12 text-brand shrink-0"><Icon name="globe" className="w-4 h-4" /></div>
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-ink">{p.name}</p>
                  {p.description && <p className="text-[11.5px] text-muted">{p.description}</p>}
                </div>
                {!p.enabled && <StatusPill status="disabled" />}
                <div className="ml-auto flex items-center gap-2">
                  <button onClick={() => rotate(p)} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Issue new key</button>
                  {p.enabled && (
                    <button onClick={() => setConfirm({ type: "disable", id: p._id, label: p.name })}
                      className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-danger hover:border-danger/40">Disable platform</button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[13px]" style={{ minWidth: 720 }}>
                  <thead>
                    <tr className="border-b border-line bg-surface2/60">
                      {["Key", "Access", "Last used", "Status", ""].map((h, i) => (
                        <th key={h || i} className={`text-[10.5px] font-extrabold uppercase tracking-wide text-muted px-4 py-2.5 ${i === 4 ? "text-right" : "text-left"}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {p.keys.length === 0 && (
                      <tr><td colSpan={5} className="px-4 py-4 text-muted text-sm">No keys issued.</td></tr>
                    )}
                    {p.keys.map((k) => (
                      <tr key={k._id} className="border-b border-line/60 last:border-b-0">
                        <td className="px-4 py-3">
                          <code className="font-mono text-xs text-dim bg-bg border border-line rounded px-2 py-1">{k.masked}</code>
                          <span className="block text-[11px] text-muted mt-1">{k.label}</span>
                        </td>
                        <td className="px-4 py-3">
                          {k.scopes.includes("*")
                            ? <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-md bg-brand/12 text-brand border border-brand/30">★ Everything (*)</span>
                            : <span className="text-dim" title={k.scopes.join(", ")}>{k.scopes.length} scope{k.scopes.length === 1 ? "" : "s"}</span>}
                          {k.allowedIps?.length > 0 && <span className="block text-[10.5px] text-muted mt-1">IP-restricted ({k.allowedIps.length})</span>}
                        </td>
                        <td className="px-4 py-3 text-dim">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</td>
                        <td className="px-4 py-3"><StatusPill status={k.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex gap-2 justify-end">
                            {k.status === "active" && <button onClick={() => setKeyEnabled(k, false)} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Disable</button>}
                            {k.status === "disabled" && <button onClick={() => setKeyEnabled(k, true)} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-ink">Enable</button>}
                            {!k.revokedAt && <button onClick={() => setConfirm({ type: "revoke", id: k._id, label: k.masked })} className="px-2.5 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-semibold hover:text-danger hover:border-danger/40">Revoke</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* ---------- New data platform ---------- */}
      <Modal open={open} onClose={() => setOpen(false)} title="New data platform" wide>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Platform name">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Platform name (e.g. SoftwareWatch, Analytics-BI)" />
            </Field>
            <Field label="Description (optional)">
              <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this platform is for" />
            </Field>
          </div>

          <div>
            <p className="text-[13px] font-bold text-ink mb-2">What data can this platform access?</p>
            <div className="border border-line rounded-xl overflow-hidden bg-surface2">
              <div className="flex items-center gap-2 px-3 py-2.5 border-b border-line bg-surface">
                <div className="relative flex-1">
                  <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search data…"
                    className="w-full bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60" />
                </div>
                <span className="text-[11.5px] font-bold px-2.5 py-1 rounded-full bg-brand/12 text-brand border border-brand/30 whitespace-nowrap">
                  {scopes.length} selected
                </span>
              </div>

              <label className={`flex items-center gap-3 px-3.5 py-3 border-b border-line cursor-pointer ${wildcard ? "bg-brand/12" : "bg-surface"}`}>
                <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]" checked={wildcard} onChange={(e) => { setWildcard(e.target.checked); if (e.target.checked) setPicked(new Set()); }} />
                <span className="w-8 h-8 rounded-lg grid place-items-center bg-brand/12 text-brand border border-brand/30"><Icon name="globe" className="w-4 h-4" /></span>
                <span>
                  <b className="block text-[13px] font-bold text-ink">Everything</b>
                  <span className="text-[11.5px] text-muted">All domains + extensions — full access</span>
                </span>
                <code className="ml-auto font-mono text-sm font-bold text-brand">*</code>
              </label>

              <div className="max-h-[320px] overflow-auto p-3">
                {filtered.length === 0 && <p className="text-sm text-muted px-1 py-2">Nothing matches “{query}”.</p>}
                {filtered.map((cat) => (
                  <div key={cat.category} className="mb-3 last:mb-0">
                    <p className="catrow text-[10px] font-extrabold uppercase text-muted mb-2 px-0.5">{cat.category}</p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {cat.domains.map((d) => (
                        <DomainCard key={d.slug} domain={{ ...d, label: d.label || d.slug }} picked={picked}
                          onToggleDomain={toggleDomain} onToggleResource={toggleResource} disabled={wildcard} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="border border-line rounded-xl bg-surface">
            <button onClick={() => setAdvanced((a) => !a)} className="w-full flex items-center gap-2 px-3.5 py-2.5 text-[12px] font-bold text-dim hover:text-ink">
              <Icon name="chevronDown" className={`w-3.5 h-3.5 transition ${advanced ? "" : "-rotate-90"}`} /> Advanced
            </button>
            {advanced && (
              <div className="grid sm:grid-cols-[1fr_200px] gap-3 px-3.5 pb-3.5">
                <Field label="IP / CIDR allowlist (one per line — blank = any IP)">
                  <textarea value={allowedIps} onChange={(e) => setAllowedIps(e.target.value)} rows={3}
                    className="input font-mono text-xs" style={{ height: "auto" }} placeholder={"203.0.113.4\n198.51.100.0/24"} />
                </Field>
                <Field label="Expiry (optional)">
                  <input type="date" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
                </Field>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <span className="text-[11.5px] text-muted">
              {canCreate ? "The key is revealed once, immediately after creation." : "Enter a name and choose at least one scope."}
            </span>
            <div className="ml-auto flex gap-2.5">
              <button onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg bg-surface2 border border-line text-dim text-sm font-semibold hover:text-ink">Cancel</button>
              <button onClick={create} disabled={!canCreate} className="btn-primary disabled:opacity-45 disabled:cursor-not-allowed">
                {saving ? <Spinner className="w-4 h-4" /> : <Icon name="lock" className="w-4 h-4" />} Create + generate key
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* ---------- Reveal once ---------- */}
      <Modal open={!!revealed} onClose={() => setRevealed(null)} title="API key generated">
        {revealed && (
          <div className="space-y-4">
            <p className="text-sm text-dim">
              Copy this key now and paste it into <b className="text-ink">{revealed.platform}</b>. It is stored only as a hash — <b className="text-ink">it can never be shown again</b>.
            </p>
            <div className="flex items-center gap-2.5 bg-bg border border-line rounded-xl px-3.5 py-3">
              <code className="flex-1 font-mono text-[12.5px] font-semibold text-ink break-all">{revealed.fullKey}</code>
              <button onClick={copyKey} className="px-3 py-1.5 rounded-lg bg-surface border border-line text-dim text-xs font-bold hover:text-ink shrink-0">Copy</button>
            </div>
            <div className="flex items-start gap-2.5 border border-danger/40 bg-danger/8 rounded-xl px-3.5 py-3 text-[12.5px] text-dim">
              <Icon name="alert" className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <p><b className="text-ink">Treat this like a password.</b> Anyone holding it can read every scope you granted. If it leaks, revoke it here and issue a new one.</p>
            </div>
            <div className="flex justify-end">
              <button onClick={() => setRevealed(null)} className="btn-primary">Done</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ---------- Confirm destructive actions ---------- */}
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.type === "revoke" ? "Revoke this key?" : "Disable this platform?"}>
        {confirm && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-danger/12 text-danger grid place-items-center shrink-0"><Icon name="ban" className="w-5 h-5" /></div>
              <p className="text-sm text-dim">
                {confirm.type === "revoke"
                  ? <>Key <code className="font-mono text-ink">{confirm.label}</code> stops working immediately and <b className="text-ink">cannot be restored</b>. The gateway will answer it with 401.</>
                  : <><b className="text-ink">{confirm.label}</b> and all of its keys stop working until you re-enable it.</>}
              </p>
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setConfirm(null)} className="px-4 py-2 rounded-lg bg-surface2 border border-line text-dim text-sm font-semibold hover:text-ink">Cancel</button>
              <button onClick={doConfirm} className="px-4 py-2 rounded-lg bg-danger text-white text-sm font-bold">
                {confirm.type === "revoke" ? "Revoke key" : "Disable platform"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
