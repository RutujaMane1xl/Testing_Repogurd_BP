import { useEffect, useMemo, useState } from "react";
import { api, qs } from "../api.js";
import { Card, Badge, Modal, Field, Select, Spinner, useToast } from "./ui.jsx";
import { Icon } from "./icons.jsx";

const SCOPES = [
  { key: "organization", label: "Organization", icon: "globe", desc: "Wipe one organization's data (and optionally its projects/repos)." },
  { key: "project", label: "Project", icon: "projects", desc: "Wipe a single project's scans, findings, bugs and history." },
  { key: "repository", label: "Repository", icon: "repo", desc: "Wipe a repository's scan results, findings and bugs." },
  { key: "system", label: "Full System", icon: "alert", desc: "Wipe ALL tenant data across the instance. Keeps only projects & repositories." },
];

// Per-scope data types. `off` = unchecked by default (kept unless explicitly selected).
const TARGETS = {
  organization: [
    { key: "scans", label: "Scans" }, { key: "bugs", label: "Findings & bugs" },
    { key: "notifications", label: "Notifications" }, { key: "activity", label: "Activity logs" },
    { key: "emailLogs", label: "Email logs" },
    { key: "schedules", label: "Schedules" }, { key: "suppressions", label: "Suppressions" },
    { key: "customPatterns", label: "Custom patterns" }, { key: "members", label: "Members" },
    { key: "projects", label: "Projects", danger: true, off: true }, { key: "repositories", label: "Repositories", danger: true, off: true },
  ],
  project: [
    { key: "scans", label: "Scans" }, { key: "bugs", label: "Findings & bugs" },
    { key: "schedules", label: "Schedules" }, { key: "suppressions", label: "Suppressions" },
    { key: "repositories", label: "Remove repositories", danger: true, off: true },
  ],
  repository: [
    { key: "scans", label: "Scans" }, { key: "bugs", label: "Findings & bugs" },
    { key: "schedules", label: "Schedules" }, { key: "suppressions", label: "Suppressions" },
    { key: "repository", label: "Delete the repository record", danger: true, off: true },
  ],
};
const PHRASE = "CONFIRM FLUSH";
const defaultTargets = (scope) => new Set((TARGETS[scope] || []).filter((x) => !x.off).map((x) => x.key));

export default function FlushPanel() {
  const toast = useToast();
  const [scope, setScope] = useState("organization");
  const [orgs, setOrgs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [repos, setRepos] = useState([]);
  const [orgId, setOrgId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [repoId, setRepoId] = useState("");
  const [targets, setTargets] = useState(defaultTargets("organization"));
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [summary, setSummary] = useState(null);

  useEffect(() => { api.get("/platform/organizations").then(setOrgs).catch(() => setOrgs([])); }, []);
  // Load projects when an org is chosen (for project/repository scope).
  useEffect(() => {
    setProjectId(""); setProjects([]); setRepoId(""); setRepos([]);
    if (!orgId || scope === "organization" || scope === "system") return;
    api.get("/projects" + qs({ organization: orgId })).then((d) => setProjects(Array.isArray(d) ? d : d.rows || [])).catch(() => setProjects([]));
  }, [orgId, scope]);
  // Load repositories for repository scope (by org, optionally narrowed by project).
  useEffect(() => {
    setRepoId(""); setRepos([]);
    if (scope !== "repository" || !orgId) return;
    api.get("/repositories" + qs({ organization: orgId, project: projectId || undefined })).then((d) => setRepos(Array.isArray(d) ? d : d.rows || [])).catch(() => setRepos([]));
  }, [scope, orgId, projectId]);

  const pickScope = (s) => { setScope(s); setTargets(defaultTargets(s)); setPreview(null); setSummary(null); };
  const toggle = (k) => setTargets((t) => { const n = new Set(t); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const targetId = scope === "organization" ? orgId : scope === "project" ? projectId : scope === "repository" ? repoId : "";
  const ready = scope === "system" ? true : !!targetId;
  const body = useMemo(() => ({ scope, targetId: targetId || undefined, targets: scope === "system" ? undefined : [...targets] }), [scope, targetId, targets]);

  const runPreview = async () => {
    setBusy(true); setSummary(null);
    try { setPreview(await api.post("/platform/flush/preview", body)); }
    catch (e) { toast.error("Preview failed", e.message); } finally { setBusy(false); }
  };
  const execute = async () => {
    setBusy(true);
    try {
      const res = await api.post("/platform/flush", { ...body, confirm: confirmText });
      setSummary(res); setPreview(null); setConfirmOpen(false); setConfirmText("");
      toast.success("Flush complete", `${res.total} record(s) deleted.`);
    } catch (e) { toast.error("Flush failed", e.message); } finally { setBusy(false); }
  };

  const targetName = scope === "organization" ? orgs.find((o) => o._id === orgId)?.name
    : scope === "project" ? projects.find((p) => p._id === projectId)?.name
      : scope === "repository" ? repos.find((r) => r._id === repoId)?.name
        : "the entire instance";

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex items-start gap-2.5 text-sm rounded-lg px-3 py-2.5 bg-danger/10 border border-danger/25 text-danger">
        <Icon name="alert" className="w-4 h-4 mt-0.5 shrink-0" />
        <span>Flushing permanently deletes data and cannot be undone. Only super admins can run these operations. Always preview first.</span>
      </div>

      {/* scope picker */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {SCOPES.map((s) => {
          const on = scope === s.key;
          const sys = s.key === "system";
          return (
            <button key={s.key} onClick={() => pickScope(s.key)}
              className={`text-left p-3 rounded-xl border transition ${on ? (sys ? "border-danger bg-danger/10" : "border-brand bg-brand/10") : "border-line hover:border-line2 bg-surface"}`}>
              <div className="flex items-center gap-2 mb-1">
                <Icon name={s.icon} className={`w-4 h-4 ${sys ? "text-danger" : on ? "text-brand" : "text-muted"}`} />
                <span className="font-semibold text-ink text-sm">{s.label}</span>
              </div>
              <p className="text-[11px] text-muted leading-snug">{s.desc}</p>
            </button>
          );
        })}
      </div>

      {/* target pickers */}
      {scope !== "system" && (
        <Card className="space-y-4">
          <Field label="Organization" required>
            <Select value={orgId} onChange={setOrgId}
              options={[{ value: "", label: "Select an organization…" }, ...orgs.map((o) => ({ value: o._id, label: o.name }))]} />
          </Field>
          {(scope === "project" || scope === "repository") && (
            <Field label="Project" required={scope === "project"}>
              <Select value={projectId} onChange={setProjectId}
                options={[{ value: "", label: scope === "repository" ? "All projects" : "Select a project…" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
            </Field>
          )}
          {scope === "repository" && (
            <Field label="Repository" required>
              <Select value={repoId} onChange={setRepoId}
                options={[{ value: "", label: "Select a repository…" }, ...repos.map((r) => ({ value: r._id, label: r.name }))]} />
            </Field>
          )}

          <div>
            <p className="label">Data to delete</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {(TARGETS[scope] || []).map((x) => (
                <label key={x.key} className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border cursor-pointer ${targets.has(x.key) ? (x.danger ? "border-danger/40 bg-danger/5" : "border-brand/40 bg-brand/5") : "border-line"}`}>
                  <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={targets.has(x.key)} onChange={() => toggle(x.key)} />
                  <span className={`text-sm ${x.danger ? "text-danger font-medium" : "text-ink"}`}>{x.label}</span>
                </label>
              ))}
            </div>
          </div>
        </Card>
      )}

      {scope === "system" && (
        <Card className="border-danger/40">
          <p className="text-sm text-ink"><b>Full system flush</b> deletes every organization (except the default), all members, all user accounts except super admins, and all scans, findings, bugs, notifications, schedules, suppressions, org-specific custom patterns, activity logs and email logs across the instance.</p>
          <p className="text-sm text-muted mt-2">Projects and repositories are <b>kept</b> (re-homed to the Super Admin organization). Built-in patterns and the super admin account are preserved.</p>
        </Card>
      )}

      <div className="flex items-center gap-2">
        <button className="btn-ghost" onClick={runPreview} disabled={busy || !ready || (scope !== "system" && targets.size === 0)}>
          {busy && !confirmOpen ? <Spinner /> : <><Icon name="eye" className="w-4 h-4" /> Preview</>}
        </button>
        <button className="btn-danger" onClick={() => { setConfirmText(""); setConfirmOpen(true); }} disabled={!ready || (scope !== "system" && targets.size === 0)}>
          <Icon name="trash" className="w-4 h-4" /> Flush data
        </button>
      </div>

      {/* preview results */}
      {preview && (
        <Card pad={false} className="overflow-hidden">
          <div className="px-5 py-3 border-b border-line text-xs font-bold uppercase tracking-wide text-muted flex items-center justify-between">
            <span>Preview — will delete</span><Badge tone={preview.total ? "red" : "slate"}>{preview.total} total</Badge>
          </div>
          {Object.entries(preview.counts).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between px-5 py-2.5 border-b border-line/60 last:border-0 text-sm">
              <span className="text-ink">{v.label}</span><Badge tone={v.count ? "blue" : "slate"}>{v.count}</Badge>
            </div>
          ))}
        </Card>
      )}

      {/* success summary */}
      {summary && (
        <Card pad={false} className="overflow-hidden border-ok/40">
          <div className="px-5 py-3 border-b border-line text-xs font-bold uppercase tracking-wide text-ok flex items-center justify-between">
            <span className="flex items-center gap-1.5"><Icon name="check" className="w-4 h-4" /> Flush complete</span><Badge tone="green">{summary.total} deleted</Badge>
          </div>
          {Object.entries(summary.deleted).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between px-5 py-2.5 border-b border-line/60 last:border-0 text-sm">
              <span className="text-ink">{v.label}</span><Badge tone={v.count ? "green" : "slate"}>{v.count}</Badge>
            </div>
          ))}
        </Card>
      )}

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm data flush"
        footer={<>
          <button className="btn-ghost" onClick={() => setConfirmOpen(false)}>Cancel</button>
          <button className="btn-danger" onClick={execute} disabled={busy || confirmText !== PHRASE}>{busy ? <Spinner /> : "Flush data"}</button>
        </>}>
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 text-sm rounded-lg px-3 py-2.5 bg-danger/10 border border-danger/25 text-danger">
            <Icon name="alert" className="w-4 h-4 mt-0.5 shrink-0" />
            <span>This permanently deletes the selected data for <b>{targetName || "—"}</b>. This cannot be undone.</span>
          </div>
          <Field label={<>Type <b className="text-ink">{PHRASE}</b> to confirm</>} required
            error={confirmText && confirmText !== PHRASE ? `Type ${PHRASE} exactly to proceed` : undefined}>
            <input className={`input font-mono${confirmText && confirmText !== PHRASE ? " border-danger focus:border-danger focus:ring-danger/20" : ""}`}
              value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={PHRASE} autoFocus />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
