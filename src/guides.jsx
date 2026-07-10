import { createContext, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "./api.js";
import { useAuth } from "./auth.jsx";
import { Icon } from "./components/icons.jsx";

/* ---------------- Per-page guide content (role + permission aware) ----------------
   Keyed by route path. Each guide: { icon, title, bullets:[{b?, t, perm?}] }.
   • A bullet with `perm` is only shown if the user has that RBAC permission
     (so we never describe an action the user can't perform — this also drops
     create/edit/run steps for read-only super admins).
   • Bullets without `perm` are informational and always shown.
   • `super` overrides title/bullets for super admins where a page differs. */
const GUIDES = {
  "/": {
    icon: "dashboard", title: "How the dashboard works",
    bullets: [
      { b: "Overview cards", t: "key counts for your workspace, with 30-day change indicators." },
      { b: "Findings & severity", t: "charts summarizing open issues and their risk levels." },
      { b: "Recent activity", t: "your latest scans and most-active repositories at a glance." },
      { t: "Numbers refresh automatically as new scans complete." },
    ],
    super: {
      title: "How the platform dashboard works",
      bullets: [
        { b: "Platform totals", t: "counts aggregated across every organization." },
        { b: "Organization health", t: "monitor scans, findings and activity across all tenants." },
        { t: "You oversee the platform — organizations operate their own workspaces." },
      ],
    },
  },
  "/projects": {
    icon: "projects", title: "How Projects work",
    bullets: [
      { t: "Projects group related repositories so you can scan and manage them together." },
      { b: "Create a project", t: "name it and pick an environment.", perm: "create:projects" },
      { b: "Assign members", t: "control who can access the project and its repositories.", perm: "edit:projects" },
      { b: "Add repositories", t: "open the project and connect public or private repos.", perm: "create:repositories" },
      { b: "Configure scans", t: "run a manual scan or set a recurring schedule.", perm: "run:scans" },
      { t: "Owners & admins see all projects; members see only the ones assigned to them." },
    ],
  },
  "/repositories": {
    icon: "repo", title: "How Repositories work",
    bullets: [
      { t: "Repositories are the GitHub repos RepoGuard scans." },
      { b: "Connect repository", t: "add a public or private GitHub repo to a project.", perm: "create:repositories" },
      { b: "Configure branch", t: "choose which branch RepoGuard scans.", perm: "edit:repositories" },
      { b: "Run scan", t: "start a manual scan or let a schedule run it.", perm: "run:scans" },
      { b: "Review findings", t: "open results to triage by severity and status.", perm: "view:bugs" },
    ],
  },
  "/schedules": {
    icon: "schedule", title: "How Schedules work",
    bullets: [
      { t: "Schedules run recurring scans automatically, in a timezone-aware window." },
      { b: "Create a schedule", t: "pick a repository, frequency and time.", perm: "create:schedules" },
      { b: "Pause or resume", t: "turn a schedule on or off anytime.", perm: "edit:schedules" },
      { b: "Run now", t: "trigger a scheduled scan on demand.", perm: "run:scans" },
    ],
  },
  "/scans": {
    icon: "scan", title: "How Scans work",
    bullets: [
      { t: "Scans check your repositories for secrets and risky patterns." },
      { b: "Run a scan", t: "manually or on a schedule against a repository.", perm: "run:scans" },
      { b: "Open a scan", t: "click any row to see every finding it produced.", perm: "view:reports" },
      { b: "Delete a scan", t: "remove old scan results when no longer needed.", perm: "delete:scans" },
    ],
  },
  "/bugs": {
    icon: "bug", title: "How Findings work",
    bullets: [
      { t: "Findings are the issues surfaced by your scans." },
      { b: "Review the finding", t: "inspect the match, file and line.", perm: "view:bugs" },
      { b: "Change status", t: "mark it Resolved or Ignored to suppress it next scan.", perm: "view:bugs" },
      { b: "Reopen anytime", t: "set it back to Open to un-suppress.", perm: "view:bugs" },
    ],
  },
  "/custom-patterns": {
    icon: "braces", title: "How Custom Patterns work",
    bullets: [
      { t: "Custom patterns add your own scanning rules on top of the built-ins." },
      { b: "Define a rule", t: "match by keyword or regular expression.", perm: "manage:patterns" },
      { b: "Use the generator", t: "pick a preset or build a regex from a sample value.", perm: "manage:patterns" },
      { b: "Test & enable", t: "try it against sample text, then turn it on for scans.", perm: "manage:patterns" },
    ],
  },
  "/members": {
    icon: "users", title: "How Organization Members work",
    bullets: [
      { t: "Members are the people who can access your organization." },
      { b: "Invite members", t: "they get an email to join your organization.", perm: "manage:members" },
      { b: "Assign a role", t: "roles decide what each member can do.", perm: "manage:members" },
      { b: "Assign projects", t: "give members access to specific projects only.", perm: "edit:projects" },
      { t: "Owners have full access; disabled members keep their place but lose access." },
    ],
  },
  "/roles": {
    icon: "shield", title: "How Roles & Permissions work",
    bullets: [
      { t: "Roles are private to your organization and decide what members can do." },
      { b: "Create a role", t: "name it and pick permissions from the matrix.", perm: "manage:roles" },
      { b: "Assign on invite", t: "give a member a role from the Members page.", perm: "manage:members" },
      { t: "Use least privilege — grant only the permissions a role needs." },
    ],
  },
  "/reports": {
    icon: "reports", title: "How Reports work",
    bullets: [
      { b: "Read the posture", t: "KPIs, severity mix, top finding types and repo health.", perm: "view:reports" },
      { b: "Export", t: "download as PDF, Excel or CSV from the Export menu.", perm: "view:reports" },
      { t: "Use the organization filter (super admin) to focus the data." },
    ],
  },
  "/organization": {
    icon: "reports", title: "How Plan & Billing works",
    bullets: [
      { b: "Current plan", t: "see your plan and live usage against its limits.", perm: "view:billing" },
      { b: "Switch plans", t: "upgrade or change plan when you need more capacity.", perm: "manage:billing" },
      { t: "Usage bars turn red when you approach a limit." },
    ],
  },
  "/email-logs": {
    icon: "mail", title: "How Email Logs work",
    bullets: [
      { t: "A delivery record of every report and alert email RepoGuard sends." },
      { b: "Status meaning", t: "Sent = handed to the relay; Muted = suppressed by a preference; Failed = rejected.", perm: "manage:organization" },
      { b: "Filter & export", t: "narrow by type or delivery, and export the log.", perm: "manage:organization" },
    ],
  },
  "/email-preferences": {
    icon: "bell", title: "How Email Preferences work",
    bullets: [
      { b: "Master switch", t: "turn all emails on or off for a scope.", perm: "manage:organization" },
      { b: "Per-event toggles", t: "mute individual notifications you don't want.", perm: "manage:organization" },
      { t: "Super admins also control platform emails; organizations control their own." },
    ],
  },
  "/platform": {
    icon: "globe", title: "How the Organizations console works",
    bullets: [
      { b: "Create organizations", t: "onboard a company; the owner gets an activation email." },
      { b: "Suspend or activate", t: "control each organization's access." },
      { b: "Change plan", t: "set an organization's subscription plan." },
      { t: "Deleting an organization removes all of its data — use with care." },
    ],
  },
  "/users": {
    icon: "users", title: "How System Users work",
    bullets: [
      { b: "Platform accounts", t: "manage admins and sub-admins for the platform." },
      { b: "Create a user", t: "set name, email, a temporary password and a role." },
      { b: "Super admin", t: "grant full access, or scope access with a role." },
    ],
  },
  "/settings": {
    icon: "settings", title: "How Settings work",
    bullets: [
      { b: "SMTP", t: "configure the mail server used for all emails." },
      { b: "Email Templates", t: "edit and enable/disable each email type." },
      { b: "Recipients", t: "set the default notification recipient list." },
      { b: "Data Management", t: "flush data by organization, project, repository or the whole system." },
    ],
  },
  "/audit": {
    icon: "activity", title: "How the Audit Log works",
    bullets: [
      { b: "Activity trail", t: "a record of sign-ins, changes and admin actions." },
      { b: "Search & filter", t: "find events by user, action or time." },
      { t: "Use it to investigate who did what, and when." },
    ],
  },
  "/team-access": {
    icon: "users", title: "How Team Access Audit works",
    bullets: [
      { t: "On a schedule (and when you press Sync) it reads each connected GitHub repository's collaborators and pending invitations, then compares them to the last snapshot." },
      { b: "Over threshold", t: "flags any repo with more collaborators than your Collaborator threshold — a larger access surface to review." },
      { b: "Multiple admins", t: "flags any repo where 2 or more collaborators have Admin access; keep admins to a minimum." },
      { b: "Inactive collaborators", t: "flags collaborators whose last activity is older than your Inactivity window (only when GitHub reports last activity)." },
      { b: "Access changes", t: "detects added, removed, permission-changed and invitation accepted/revoked — the first sync only imports the baseline, so it never alerts on everyone at once." },
      { b: "On a change", t: "always adds an in-app notification; emails the organization owner and writes an audit-log entry only when those flags are on." },
      { b: "Settings", t: "set the collaborator threshold, inactivity window, and toggle monitor / email / audit.", perm: "manage:security" },
      { t: "You only ever see your own organization's collaborators — super admins can view all organizations." },
    ],
  },
  "/github-audit": {
    icon: "eye", title: "How GitHub Admin Audit works",
    bullets: [
      { t: "A full inventory of every repository on the connected GitHub account — not just the ones linked into RepoGuard. Each shows its owner, visibility, default branch, collaborators and access levels, tagged Linked or Not linked." },
      { b: "Sync now", t: "lists every repository the account's token can see, refreshes each snapshot, and (for linked repos) detects added/removed collaborators, permission changes and Private → Public visibility flips. Removed repos are dropped.", perm: "manage:security" },
      { b: "Not-linked repos", t: "discovered on the account but not added to RepoGuard — their collaborators are fetched live from GitHub when you expand them; link them to store snapshots and get change alerts." },
      { b: "On a change", t: "adds an in-app notification, emails the organization owner and writes an audit-log entry — reusing the Team Access and Repository Security pipelines." },
      { b: "Drill down", t: "expand an organization to see its repositories, then expand a repository to see the full collaborator table (name, @username, email, access, invitation status, dates)." },
      { b: "Server-side", t: "organizations, repositories and collaborators are each paginated on the server, so large accounts load one page at a time." },
      { t: "Each organization only sees its own connected GitHub account — super admins see every organization." },
    ],
  },
};

/* ---------------- Preference provider ---------------- */
const GuideCtx = createContext(null);

export function GuideProvider({ children }) {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState({ hidden: new Set(), collapsed: new Set() });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!user) { setReady(false); return; }
    api.get("/guide-preferences")
      .then((p) => setPrefs({ hidden: new Set(p.hidden || []), collapsed: new Set(p.collapsed || []) }))
      .catch(() => {})
      .finally(() => setReady(true));
  }, [user]);

  const apply = (next) => {
    setPrefs(next);
    api.put("/guide-preferences", { hidden: [...next.hidden], collapsed: [...next.collapsed] }).catch(() => {});
  };
  const hide = (k) => { const n = { hidden: new Set(prefs.hidden), collapsed: new Set(prefs.collapsed) }; n.hidden.add(k); apply(n); };
  const toggleCollapse = (k) => {
    const n = { hidden: new Set(prefs.hidden), collapsed: new Set(prefs.collapsed) };
    n.collapsed.has(k) ? n.collapsed.delete(k) : n.collapsed.add(k);
    apply(n);
  };
  const reset = () => { setPrefs({ hidden: new Set(), collapsed: new Set() }); return api.post("/guide-preferences/reset").catch(() => {}); };

  const value = { ready, isHidden: (k) => prefs.hidden.has(k), isCollapsed: (k) => prefs.collapsed.has(k), hide, toggleCollapse, reset };
  return <GuideCtx.Provider value={value}>{children}</GuideCtx.Provider>;
}
export const useGuides = () => useContext(GuideCtx);

/* ---------------- The per-page guide banner ---------------- */
export function HowItWorks() {
  const loc = useLocation();
  const { user, can } = useAuth();
  const guides = useGuides();
  if (!guides) return null;
  const base = GUIDES[loc.pathname];
  if (!base) return null; // no guide for this page

  const isSuper = !!user?.isSuperAdmin;
  const g = isSuper && base.super ? { icon: base.icon, ...base.super } : base;
  const key = loc.pathname;

  // RBAC: only show bullets whose required permission the user actually holds.
  const bullets = (g.bullets || []).filter((b) => !b.perm || can(b.perm));
  if (bullets.length === 0) return null;

  const { ready, isHidden, isCollapsed, hide, toggleCollapse } = guides;
  if (!ready || isHidden(key)) return null;
  const collapsed = isCollapsed(key);

  return (
    <div className="mb-5 rounded-xl border border-brand/25 overflow-hidden animate-pop">
      <div className="flex items-center gap-2.5 px-4 py-2.5 bg-brand/10">
        <span className="text-brand"><LightbulbIcon /></span>
        <h3 className="text-[13.5px] font-semibold text-brand">{g.title}</h3>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => hide(key)} title="Close" className="w-7 h-7 grid place-items-center rounded-md text-brand/80 hover:text-brand hover:bg-brand/10">
            <Icon name="x" className="w-4 h-4" />
          </button>
          <button onClick={() => toggleCollapse(key)} title={collapsed ? "Expand" : "Collapse"} className="w-7 h-7 grid place-items-center rounded-md text-brand/80 hover:text-brand hover:bg-brand/10">
            <Icon name="chevronDown" className={`w-4 h-4 transition-transform ${collapsed ? "" : "rotate-180"}`} />
          </button>
        </div>
      </div>
      {!collapsed && (
        <ul className="bg-surface px-5 py-3 space-y-1">
          {bullets.map((bl, i) => (
            <li key={i} className="relative pl-4 text-[13px] text-dim leading-relaxed">
              <span className="absolute left-0 top-[9px] w-1 h-1 rounded-full bg-muted" />
              {bl.b && <b className="text-ink font-medium">{bl.b}</b>}{bl.b ? " — " : ""}{bl.t}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LightbulbIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.5.5 1 1.5 1 2.5h6c0-1 .5-2 1-2.5A6 6 0 0 0 12 3z" />
    </svg>
  );
}
