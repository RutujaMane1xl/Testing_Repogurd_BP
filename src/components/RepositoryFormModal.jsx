import { useState, useEffect } from "react";
import { api } from "../api.js";
import { Modal, Field, Select, Segmented, Spinner, ErrorText, validateRequired, inputCls } from "./ui.jsx";
import { Icon } from "./icons.jsx";
import CategoryPicker, { isNoneSelected } from "./CategoryPicker.jsx";

// Mirrors the backend isRepoUrl() check (utils/validate.js): https(s), ssh:// or git@host:path.
const isRepoUrl = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return false;
  return /^https?:\/\/[^\s]+\.[^\s]+/i.test(s) || /^ssh:\/\/[^\s]+/i.test(s) || /^git@[^\s:]+:[^\s]+/i.test(s);
};

const PROVIDERS = [
  { value: "github", label: "GitHub" },
  { value: "gitlab", label: "GitLab" },
  { value: "bitbucket", label: "Bitbucket" },
  { value: "azure", label: "Azure DevOps" },
];

const blank = {
  project: "", name: "", url: "", provider: "github",
  branch: "main", visibility: "public", accessToken: "", scanCategories: [],
};

/**
 * Add/Edit repository.
 * props: open, onClose, onSaved, projects[], lockedProject (id to force/hide selector), editing (repo or null)
 */
export default function RepositoryFormModal({ open, onClose, onSaved, projects = [], lockedProject, editing }) {
  const [form, setForm] = useState(blank);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({ ...blank, ...editing, project: editing.project?._id || editing.project, accessToken: "" });
    } else {
      setForm({ ...blank, project: lockedProject || "" });
    }
    setError(""); setErrors({});
  }, [open, editing, lockedProject]);

  const isPrivate = form.visibility === "private";

  const save = async () => {
    const errs = validateRequired(form, {
      ...(lockedProject ? {} : { project: "Project" }),
      name: "Repository name",
      url: "Repository URL",
      ...(isPrivate && !editing ? { accessToken: "Access token" } : {}),
    });
    if (form.url && !isRepoUrl(form.url)) errs.url = "Enter a valid repository URL (https://, ssh:// or git@host:path).";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setError("");
    try {
      const payload = { ...form };
      if (!isPrivate) payload.accessToken = "";
      if (editing) await api.put(`/repositories/${editing._id}`, payload);
      else await api.post("/repositories", payload);
      onSaved?.();
      onClose();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const valid = form.name && form.url && (lockedProject || form.project) && (!isPrivate || form.accessToken || editing)
    && !isNoneSelected(form.scanCategories); // "Unselect all" in the picker: pick at least one category

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={editing ? "Edit Repository" : "Add Repository"}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving || !valid}>
            {saving ? <Spinner /> : editing ? "Save changes" : "Add repository"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {!lockedProject && (
          <Field label="Project" required error={errors.project}>
            <Select value={form.project} invalid={!!errors.project} onChange={(v) => { setForm({ ...form, project: v }); if (errors.project) setErrors({ ...errors, project: undefined }); }}
              options={[{ value: "", label: "Select a project…" }, ...projects.map((p) => ({ value: p._id, label: p.name }))]} />
          </Field>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Repository name" required error={errors.name}>
            <input className={inputCls(errors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (errors.name) setErrors({ ...errors, name: undefined }); }} placeholder="My Service" />
          </Field>
          <Field label="Provider">
            <Select value={form.provider} onChange={(v) => setForm({ ...form, provider: v })} options={PROVIDERS} />
          </Field>
        </div>

        <Field label="Repository URL or owner/repo" required error={errors.url}>
          <input className={`${inputCls(errors.url)} font-mono`} value={form.url} onChange={(e) => { setForm({ ...form, url: e.target.value }); if (errors.url) setErrors({ ...errors, url: undefined }); }} placeholder="octocat/Hello-World" />
        </Field>

        <div className="grid sm:grid-cols-2 gap-4 items-end">
          <Field label="Branch">
            <input className="input" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder="main" />
          </Field>
          <Field label="Visibility">
            <Segmented
              value={form.visibility}
              onChange={(v) => setForm({ ...form, visibility: v })}
              options={[
                { value: "public", label: "Public", icon: <Icon name="globe" className="w-4 h-4" /> },
                { value: "private", label: "Private", icon: <Icon name="lock" className="w-4 h-4" /> },
              ]}
            />
          </Field>
        </div>

        {isPrivate ? (
          <Field label="Access token (required for private repos)" required={!editing} error={errors.accessToken}>
            <input className={`${inputCls(errors.accessToken)} font-mono`} type="password"
              placeholder={editing ? "•••••• (leave blank to keep current)" : "ghp_… / glpat-… / token"}
              value={form.accessToken} onChange={(e) => { setForm({ ...form, accessToken: e.target.value }); if (errors.accessToken) setErrors({ ...errors, accessToken: undefined }); }} />
            <p className="text-[11px] text-muted mt-1">Stored encrypted-at-rest scope and never returned to the browser.</p>
          </Field>
        ) : (
          <div className="flex items-center gap-2 text-sm text-ok/90 bg-ok/10 border border-ok/20 rounded-lg px-3 py-2.5">
            <Icon name="globe" className="w-4 h-4" /> Public repository — no access token needed.
          </div>
        )}

        <div>
          <label className="label">Default patterns to scan</label>
          <CategoryPicker value={form.scanCategories} onChange={(v) => setForm({ ...form, scanCategories: v })} />
        </div>

        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
