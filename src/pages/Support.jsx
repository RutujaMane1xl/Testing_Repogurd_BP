import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import RichText, { RichTextView } from "../components/RichText.jsx";
import {
  PageHeader, Card, Badge, Stat, Modal, Field, Select, Spinner, ErrorText,
  useToast, useConfirm, validateRequired, inputCls,
} from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { orgColumn, useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import { relativeTime } from "../utils/relativeTime.js";

const STATUSES = ["open", "in_progress", "waiting", "resolved"];
const PRIORITIES = ["urgent", "high", "medium", "low"];
const CATEGORIES = ["general", "scanning", "patterns", "account", "billing", "bug", "feature", "other"];

const STATUS_LABEL = { open: "Open", in_progress: "In progress", waiting: "Waiting", resolved: "Resolved" };
const STATUS_TONE = { open: "blue", in_progress: "yellow", waiting: "slate", resolved: "green" };
const PRIORITY_TONE = { urgent: "red", high: "yellow", medium: "blue", low: "slate" };
const catLabel = (c) => (c ? c.charAt(0).toUpperCase() + c.slice(1) : "—");

const blank = { subject: "", category: "general", priority: "medium", description: "" };

// The two kinds of submission. One collection, one queue, one form — the tab is
// a filter, not a storage boundary.
const TYPES = [
  { value: "support_ticket", label: "Support Tickets", icon: "lifebuoy", noun: "support ticket",
    hint: "Something is broken or you need help." },
  { value: "feature_request", label: "Feature Requests", icon: "command", noun: "feature request",
    hint: "Suggest an improvement or something new." },
];
const typeOf = (v) => TYPES.find((t) => t.value === v) || TYPES[0];
const initials = (name) => (name || "?").trim()[0]?.toUpperCase() || "?";

export default function Support() {
  const { user, can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();

  // Tab state lives in the URL so it is deep-linkable, shareable, and survives a
  // refresh or back/forward. An unknown value falls back to the default tab.
  const [sp, setSp] = useSearchParams();
  const activeType = TYPES.some((t) => t.value === sp.get("type")) ? sp.get("type") : TYPES[0].value;
  const setActiveType = (v) => { const n = new URLSearchParams(sp); n.set("type", v); setSp(n, { replace: true }); };

  const [filters, setFilters] = useState({ status: "", priority: "", category: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const [stats, setStats] = useState(null);

  // New-ticket modal
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Detail / conversation modal
  const [detail, setDetail] = useState(null);
  const [members, setMembers] = useState([]);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);
  // Only offered when the server says this caller may manage the submission.
  const [internalNote, setInternalNote] = useState(false);

  const reload = () => setReloadKey((k) => k + 1);
  const loadStats = useCallback(() => {
    api.get("/support/stats" + qs({ organization: orgParam })).then(setStats).catch((err) => {
      // INJECTED CONSOLE ERROR #15 (browser console.error with an Error object):
      // the failed stats call is caught and only logged to the console.
      console.error("[support] Failed to load ticket stats:", err);
      setStats(null);
    });
  }, [orgParam]);
  useEffect(() => { loadStats(); }, [loadStats, reloadKey]);

  const fetcher = useCallback(
    ({ page, pageSize, sort, dir, q }) =>
      api.get("/support" + qs({
        page, pageSize, sort, dir, q,
        type: activeType,
        status: filters.status, priority: filters.priority, category: filters.category,
        organization: orgParam,
      })),
    [filters, orgParam, activeType]
  );

  // Super admins act within each ticket's own organization.
  const ticketOrg = (t) => (isSuper ? t?.organization?._id || t?.organization : undefined);

  /* ---------- create ---------- */
  const create = async () => {
    // The editor posts "<p></p>" when it looks empty, so require real text.
    const plain = form.description.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
    const errs = validateRequired({ ...form, description: plain }, { subject: "Subject", description: "Description" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setFormError("");
    try {
      await api.post("/support", { ...form, type: activeType });
      setOpen(false); setForm(blank);
      reload();
      toast.success(`${typeOf(activeType).noun === "feature request" ? "Feature request" : "Ticket"} created`);
    } catch (e) {
      // Keep the modal open and the editor content intact — losing a long body
      // to a validation error is the worst failure this form can have.
      setFormError(e.message);
    } finally { setSaving(false); }
  };

  /* ---------- detail ---------- */
  const openDetail = async (row) => {
    try {
      const full = await api.get(`/support/${row._id}` + qs({ organization: ticketOrg(row) }));
      setDetail(full);
      setReply(""); setInternalNote(false);
      reload(); // server marked the ticket read → refresh the list so the badge clears
      // Load org members for the assignee dropdown (best effort — needs view:members).
      api.get("/members" + qs({ organization: isSuper ? ticketOrg(row) : undefined }))
        .then((list) => setMembers(Array.isArray(list) ? list : list?.rows || []))
        .catch(() => setMembers([]));
    } catch (e) { toast.error("Could not open ticket", e.message); }
  };

  const patchDetail = async (patch) => {
    try {
      const updated = await api.patch(`/support/${detail._id}` + qs({ organization: ticketOrg(detail) }), patch);
      setDetail((d) => ({ ...d, ...updated }));
      reload();
    } catch (e) { toast.error("Update failed", e.message); }
  };

  const sendReply = async () => {
    if (!reply.replace(/<[^>]*>/g, "").trim()) return;
    setReplying(true);
    try {
      const updated = await api.post(`/support/${detail._id}/messages` + qs({ organization: ticketOrg(detail) }), { body: reply, isInternal: internalNote });
      setDetail(updated);
      setReply(""); setInternalNote(false);
      reload();
    } catch (e) { toast.error("Reply failed", e.message); } finally { setReplying(false); }
  };

  const remove = async () => {
    if (!(await confirm({ title: `Delete ticket "${detail.subject}"?`, message: "This support ticket and its replies will be permanently removed. This can't be undone.", danger: true, confirmText: "Delete" }))) return;
    try {
      await api.del(`/support/${detail._id}` + qs({ organization: ticketOrg(detail) }));
      setDetail(null); reload();
      toast.success("Ticket deleted");
    } catch (e) { toast.error("Delete failed", e.message); }
  };

  /* ---------- conversation bubbles ---------- */
  // The opening `description` is the first bubble; replies follow.
  const thread = useMemo(() => {
    if (!detail) return [];
    const open = {
      author: detail.requester,
      authorName: detail.requester?.name || "Requester",
      body: detail.description,
      bodyHtml: detail.descriptionHtml,
      createdAt: detail.createdAt,
    };
    // The server has already removed internal notes for anyone who may not see
    // them — this never filters, so the two can't disagree.
    return [open, ...(detail.messages || [])];
  }, [detail]);

  const columns = [
    ...(showOrg ? [orgColumn] : []),
    { key: "subject", header: "Subject", sortable: true, className: "max-w-sm",
      exportValue: (t) => t.subject,
      render: (t) => (
        <div>
          <div className="flex items-center gap-2">
            <p className="text-ink font-medium line-clamp-1">{t.subject}</p>
            {t.unreadCount > 0 && (
              <span title={`${t.unreadCount} new message${t.unreadCount > 1 ? "s" : ""}`}
                className="shrink-0 min-w-[18px] h-[18px] px-1 grid place-items-center text-[10px] font-bold rounded-full bg-danger text-white">
                {t.unreadCount > 9 ? "9+" : t.unreadCount}
              </span>
            )}
          </div>
          <p className="text-xs text-muted mt-0.5">#{String(t._id).slice(-6).toUpperCase()} · {catLabel(t.category)}</p>
        </div>
      ) },
    { key: "requester", header: "Requester", sortable: false,
      exportValue: (t) => t.requester?.name || "—",
      render: (t) => (
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-semibold bg-brand/15 text-brand shrink-0">{initials(t.requester?.name)}</span>
          <span className="text-dim">{t.requester?.name || "—"}</span>
        </div>
      ) },
    { key: "priority", header: "Priority", sortable: true,
      render: (t) => <Badge tone={PRIORITY_TONE[t.priority]} dot>{t.priority}</Badge> },
    { key: "status", header: "Status", sortable: true,
      render: (t) => <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status] || t.status}</Badge> },
    { key: "assignee", header: "Assignee", sortable: false, hideable: true,
      exportValue: (t) => t.assignee?.name || "Unassigned",
      render: (t) => t.assignee
        ? <span className="text-dim">{t.assignee.name}</span>
        : <span className="text-muted">Unassigned</span> },
    { key: "lastReplyAt", header: "Updated", sortable: true,
      exportValue: (t) => new Date(t.lastReplyAt || t.createdAt).toLocaleString(),
      render: (t) => <span className="text-muted" title={new Date(t.lastReplyAt || t.createdAt).toLocaleString()}>{relativeTime(t.lastReplyAt || t.createdAt)}</span> },
  ];

  const toolbar = (
    <>
      {isSuper && (
        <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />
      )}
      <FilterSelect value={filters.status} onChange={(v) => setFilters({ ...filters, status: v })}
        options={[{ value: "", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]} />
      <FilterSelect value={filters.priority} onChange={(v) => setFilters({ ...filters, priority: v })}
        options={[{ value: "", label: "All priorities" }, ...PRIORITIES.map((s) => ({ value: s, label: s }))]} />
      <FilterSelect icon="filter" value={filters.category} onChange={(v) => setFilters({ ...filters, category: v })}
        options={[{ value: "", label: "All categories" }, ...CATEGORIES.map((s) => ({ value: s, label: catLabel(s) }))]} />
    </>
  );

  const activeChips = [
    filters.status && { key: "status", label: `Status: ${STATUS_LABEL[filters.status]}` },
    filters.priority && { key: "priority", label: `Priority: ${filters.priority}` },
    filters.category && { key: "category", label: `Category: ${catLabel(filters.category)}` },
  ].filter(Boolean);
  const facets = activeChips.length ? (
    <>
      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold mr-1">Filters</span>
      {activeChips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-brand/10 text-brand">
          {c.label}
          <button onClick={() => setFilters({ ...filters, [c.key]: "" })} className="hover:text-ink"><Icon name="x" className="w-3 h-3" /></button>
        </span>
      ))}
      <button onClick={() => setFilters({ status: "", priority: "", category: "" })} className="text-xs text-muted hover:text-ink ml-1">Clear all</button>
    </>
  ) : null;

  const canEdit = can("edit:support");
  const canReply = can("create:support");

  return (
    <div>
      <PageHeader
        title="Support"
        subtitle={can("view:all_submissions")
          ? "Every submission in your organization — triage, assign and reply."
          : "Raise a ticket or suggest a feature, and track your submissions."}
        actions={can("create:support") && (
          <button className="btn-primary" onClick={() => { setForm(blank); setErrors({}); setFormError(""); setOpen(true); }}>
            <Icon name="plus" className="w-4 h-4" /> New {typeOf(activeType).noun}
          </button>
        )} />

      {/* Tabs — anchors carrying the URL state, so they are shareable and
          keyboard/back-button friendly without extra ARIA plumbing. */}
      <div className="flex items-center gap-1 border-b border-line mb-5">
        {TYPES.map((t) => (
          <button
            key={t.value}
            onClick={() => setActiveType(t.value)}
            aria-current={activeType === t.value ? "page" : undefined}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition ${
              activeType === t.value ? "text-brand border-brand" : "text-muted border-transparent hover:text-ink"
            }`}
          >
            <Icon name={t.icon} className="w-4 h-4" /> {t.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-muted hidden sm:block">{typeOf(activeType).hint}</span>
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Stat icon={<Icon name="bug" className="w-5 h-5" />} tone="blue" label="Open" value={stats?.byStatus?.open ?? "—"} />
        <Stat icon={<Icon name="refresh" className="w-5 h-5" />} tone="yellow" label="In progress" value={stats?.byStatus?.in_progress ?? "—"} />
        <Stat icon={<Icon name="pause" className="w-5 h-5" />} tone="slate" label="Waiting" value={stats?.byStatus?.waiting ?? "—"} />
        <Stat icon={<Icon name="check" className="w-5 h-5" />} tone="green" label="Resolved" value={stats?.byStatus?.resolved ?? "—"} />
      </div>

      <DataTable columns={columns} fetcher={fetcher} filterDeps={[filters, orgParam, reloadKey]} exportName="support-tickets"
        searchPlaceholder="Search subject, description…" toolbar={toolbar} facets={facets}
        initialSort={{ key: "lastReplyAt", dir: "desc" }} pageSize={25} onRowClick={openDetail}
        rowActions={(t) => (
          <button onClick={() => openDetail(t)} className="text-muted hover:text-ink" title="Open ticket"><Icon name="eye" className="w-4 h-4" /></button>
        )}
        emptyIcon="🎫" emptyTitle="No support tickets" emptyHint="Raise a ticket to get help from your team." />

      {/* ---------- New ticket ---------- */}
      {/* One form for both kinds — only the wording changes. */}
      <Modal open={open} onClose={() => setOpen(false)} wide title={`New ${typeOf(activeType).noun}`}
        footer={<>
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={saving || !form.subject || !form.description}>
            {saving ? <Spinner /> : `Submit ${typeOf(activeType).noun}`}
          </button>
        </>}>
        <div className="space-y-4">
          <Field label="Subject" required error={errors.subject}>
            <input className={inputCls(errors.subject)} value={form.subject}
              onChange={(e) => { setForm({ ...form, subject: e.target.value }); if (errors.subject) setErrors({ ...errors, subject: undefined }); }}
              placeholder="Brief summary of the issue" />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Category">
              <Select value={form.category} onChange={(v) => setForm({ ...form, category: v })}
                options={CATEGORIES.map((c) => ({ value: c, label: catLabel(c) }))} />
            </Field>
            <Field label="Priority">
              <Select value={form.priority} onChange={(v) => setForm({ ...form, priority: v })}
                options={PRIORITIES.map((p) => ({ value: p, label: p.charAt(0).toUpperCase() + p.slice(1) }))} />
            </Field>
          </div>
          <Field label="Description" required error={errors.description}>
            <RichText
              value={form.description}
              invalid={!!errors.description}
              onChange={(html) => { setForm((f) => ({ ...f, description: html })); if (errors.description) setErrors((e) => ({ ...e, description: undefined })); }}
              placeholder={activeType === "feature_request"
                ? "What should it do, and why would it help?"
                : "What's happening, the steps to reproduce it, and what you expected."}
            />
          </Field>
          <ErrorText>{formError}</ErrorText>
        </div>
      </Modal>

      {/* ---------- Ticket detail & conversation ---------- */}
      <Modal open={!!detail} onClose={() => setDetail(null)} wide title="Ticket details">
        {detail && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <Badge tone={STATUS_TONE[detail.status]}>{STATUS_LABEL[detail.status] || detail.status}</Badge>
                  <Badge tone={PRIORITY_TONE[detail.priority]} dot>{detail.priority}</Badge>
                  <Badge tone="slate">{catLabel(detail.category)}</Badge>
                </div>
                <h3 className="text-lg font-semibold text-ink break-words">{detail.subject}</h3>
                <p className="text-xs text-muted mt-1">
                  #{String(detail._id).slice(-6).toUpperCase()} · opened by {detail.requester?.name || "—"} · {relativeTime(detail.createdAt)}
                </p>
              </div>
              {can("delete:support") && (
                <button onClick={remove} className="btn-danger shrink-0"><Icon name="trash" className="w-4 h-4" /> Delete</button>
              )}
            </div>

            {/* Controls */}
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Status">
                <select className="input" value={detail.status} disabled={!canEdit} onChange={(e) => patchDetail({ status: e.target.value })}>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </Field>
              <Field label="Priority">
                <select className="input" value={detail.priority} disabled={!canEdit} onChange={(e) => patchDetail({ priority: e.target.value })}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
                </select>
              </Field>
              <Field label="Assignee">
                <select className="input" value={detail.assignee?._id || ""} disabled={!canEdit}
                  onChange={(e) => patchDetail({ assignee: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.user?._id || m._id} value={m.user?._id || m._id}>{m.user?.name || m.user?.email || "—"}</option>
                  ))}
                  {/* Keep the current assignee visible even if not in the loaded member list. */}
                  {detail.assignee && !members.some((m) => (m.user?._id || m._id) === detail.assignee._id) && (
                    <option value={detail.assignee._id}>{detail.assignee.name}</option>
                  )}
                </select>
              </Field>
            </div>

            {/* Conversation */}
            <div>
              <p className="label">Conversation</p>
              <div className="space-y-4 rounded-xl border border-line bg-bg p-4 max-h-[340px] overflow-auto">
                {thread.map((m, i) => {
                  const mine = (m.author?._id || m.author) && String(m.author?._id || m.author) === String(user?._id);
                  return (
                    <div key={m._id || i} className={`flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
                      <span className={`w-8 h-8 rounded-full grid place-items-center text-[11px] font-semibold shrink-0 ${mine ? "bg-warn/15 text-warn" : "bg-brand/15 text-brand"}`}>
                        {initials(m.author?.name || m.authorName)}
                      </span>
                      <div className="min-w-0 max-w-[80%]">
                        <div className={`flex items-baseline gap-2 ${mine ? "justify-end" : ""}`}>
                          <span className="text-[13px] font-medium text-ink truncate">{m.author?.name || m.authorName || "—"}</span>
                          {m.isInternal && (
                            <span className="text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded bg-warn text-bg shrink-0">Internal</span>
                          )}
                          <span className="text-[11px] text-muted shrink-0">{relativeTime(m.createdAt)}</span>
                        </div>
                        {/* Internal notes are visually unmistakable — the reason
                            being that mistaking one for a reply is how a private
                            remark reaches the submitter. */}
                        <div className={`mt-1 rounded-xl px-3 py-2 text-sm break-words ${
                          m.isInternal ? "bg-warn/10 border border-warn/40 border-l-[3px] border-l-warn text-dim"
                          : mine ? "bg-brand/10 border border-brand/25 text-dim"
                          : "bg-surface2 border border-line text-dim"}`}>
                          {/* bodyHtml is server-sanitised; older replies only have plain text. */}
                          {m.bodyHtml ? <RichTextView html={m.bodyHtml} /> : <span className="whitespace-pre-wrap">{m.body}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Reply composer */}
            {canReply && detail.status !== "resolved" && (
              <div>
                <RichText value={reply} onChange={setReply}
                  placeholder={internalNote ? "Internal note — the submitter will not see this…" : "Write a reply…"} />
                <div className="flex items-center gap-3 mt-2">
                  {detail.canManage && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-dim cursor-pointer select-none">
                      <input type="checkbox" className="w-4 h-4 accent-[rgb(var(--c-accent))]"
                        checked={internalNote} onChange={(e) => setInternalNote(e.target.checked)} />
                      Internal note <span className="text-muted font-normal">— visible only to support</span>
                    </label>
                  )}
                  <button className="btn-primary ml-auto" onClick={sendReply}
                    disabled={replying || !reply.replace(/<[^>]*>/g, "").trim()}>
                    {replying ? <Spinner /> : <><Icon name="send" className="w-4 h-4" /> {internalNote ? "Add note" : "Send reply"}</>}
                  </button>
                </div>
              </div>
            )}
            {detail.status === "resolved" && (
              <Card className="!bg-ok/8 border-ok/25">
                <p className="text-sm text-ok flex items-center gap-2"><Icon name="check" className="w-4 h-4" /> This ticket is resolved. Reopen it (set status to Open) to continue the conversation.</p>
              </Card>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
