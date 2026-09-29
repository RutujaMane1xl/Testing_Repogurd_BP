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
      { b: "Scope dropdown", t: "beside the organisation filter — every project, with \"All of <project>\" and each of its repositories beneath. Every number, chart and list on the page follows the project or the single repository you pick; \"All projects & repositories\" is the default." },
      { b: "Overview cards", t: "key counts for your workspace. Open and critical findings are the same figures as the scan chips and Reports — each repository's latest scan, with what was resolved or skipped on Similar Bugs Groups already taken out." },
      { b: "Findings & severity", t: "the trend of findings raised over the window — Today (default), Recently (last 24 hours), 7, 30 or 90 days — and open findings by severity level." },
      { b: "Recent activity", t: "your latest scans and most-active repositories at a glance." },
      { t: "Every number re-syncs every 15 seconds while the tab is open (and when you return to it) — the Live pill in the header shows the last sync." },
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
  "/form-validation-audit": {
    icon: "check", title: "How the Form Validation Audit works",
    pdf: { href: "/guides/form-validation-audit-user-guide.pdf", label: "Download the full user guide (PDF)" },
    bullets: [
      { t: "It scans your connected repositories and lists every form field, comparing its frontend (browser) validation against its backend (server) validation." },
      { b: "Run a scan", t: "pick a project and one or more repositories, then scan to detect the forms across your code.", perm: "manage:form_validation_audit" },
      { b: "Schedule audits", t: "open Scheduled audits to run the audit automatically (e.g. nightly) — each run updates the report and emails the PDF.", perm: "manage:form_validation_audit" },
      { b: "Frontend vs backend", t: "each field shows the browser-form validation (blue) beside the server / API validation (violet), with the rules and error messages used." },
      { b: "Spot the gaps", t: "a field validated only on the frontend is flagged — the client can be bypassed, so the backend needs the same checks." },
      { b: "Standard validation", t: "for each input type (email, password, URL…) it recommends the standard rules and shows what to add or strengthen." },
      { b: "AI fix prompt", t: "generate a ready-to-use prompt for one or many forms, copy or download it, and give it to Claude to apply the fixes." },
      { b: "Filter & clean up", t: "filter by project, repository or severity, and bulk-delete forms from the report.", perm: "manage:form_validation_audit" },
      { t: "Read-only — RepoGuard never edits your code, and each organisation sees only its own data." },
    ],
  },
  "/ai-usage": {
    icon: "activity", title: "How AI Cost & Usage works",
    bullets: [
      { t: "It tracks every AI request RepoGuard makes on your behalf (today: the Form Validation Audit fix prompt) and turns token counts into an estimated cost." },
      { b: "Spend & tokens", t: "the tiles show total spend, tokens used, requests and the projected run-rate for the period you pick (7 / 30 / 90 days)." },
      { b: "By provider & model", t: "see how spend splits across Anthropic, OpenAI, Google and Azure, and which models cost the most." },
      { b: "Per user & per project", t: "the breakdown table attributes usage to each team member and each project — switch tabs to compare." },
      { b: "Model performance", t: "the By model tab adds average latency and success rate alongside cost." },
      { b: "Export", t: "download the current view as PDF, Excel or CSV for finance or reporting." },
      { t: "Read-only, and org-isolated — each organisation sees only its own AI usage. Costs are estimates from published provider pricing." },
    ],
    super: {
      title: "How platform AI Cost & Usage works",
      bullets: [
        { t: "Monitor AI spend, tokens and model performance across organisations." },
        { b: "By organisation", t: "in the All organisations view, the breakdown compares spend, tokens and requests for each tenant — click Open to drill into one." },
        { b: "Pick an organisation", t: "use the Organisation filter to scope the whole page to one tenant, or view the platform total." },
        { t: "Read-only, and isolated — you oversee AI cost across the platform; organisations manage their own AI keys and see only their own data." },
      ],
    },
  },
  "/database-advisor": {
    icon: "braces", title: "How the Database Advisor works",
    pdf: { href: "/guides/database-advisor-user-guide.pdf", label: "Download the full user guide (PDF)" },
    bullets: [
      { t: "It scans your connected repositories' code — Mongoose, Prisma, Sequelize, raw SQL and Django/SQLAlchemy — and suggests the MongoDB and PostgreSQL / SQL indexes your queries need. It never touches your live database." },
      { b: "Run a scan", t: "pick a project and one or more repositories, then scan to analyse their code.", perm: "manage:database_advisor" },
      { b: "Index suggestions", t: "for each collection or table, the exact index to add — schema.index() for Mongo, CREATE INDEX for SQL — chosen by the ESR rule (equality, then sort, then range)." },
      { b: "Query findings", t: "N+1 queries, unanchored regex searches, unbounded finds and data-modelling issues, with the fix." },
      { b: "Declared indexes", t: "the indexes already in your code, compared against the queries found — so you can see what's covered." },
      { t: "Read-only, and org-isolated — each organisation sees only its own scans; RepoGuard never edits your code." },
    ],
  },
  "/dependency-security": {
    icon: "shield", title: "How Dependency Security works",
    bullets: [
      { t: "Your code depends on packages other people wrote. This page reads what your repositories install and tells you which of those packages are a problem — it never changes anything." },
      { b: "Run a check", t: "pick a project and one or more repositories, then run it. Only the repositories you pick are read.", perm: "manage:dependency_security" },
      { b: "Where the versions come from", t: "package.json says which packages you asked for, but only as a range like ^4.17.20. The lockfile holds the exact installed version, which is what an advisory can actually be matched against." },
      { b: "Vulnerable", t: "the installed version falls inside a published advisory's affected range. Each one carries its GHSA id, the CVE where there is one, and the version that fixes it." },
      { b: "Outdated", t: "behind the latest release. Not a vulnerability on its own — the cost is that the upgrade gets harder the longer it waits." },
      { b: "Unused", t: "declared in package.json but imported by no file. Extra code you would have to audit if it were ever compromised." },
      { b: "Suspicious", t: "an install script, a deprecated release, a package published days ago, or a name one character from a far more popular one." },
      { b: "Confusion risk", t: "an internal-looking package name that also exists on the public registry — which is how a public package gets installed in place of your private one." },
      { b: "Open, Resolved, Ignored", t: "click any row for the full detail, the risk in plain words, and the command to fix it. A status you set survives the next check.", perm: "manage:dependency_security" },
      { t: "Read-only and org-isolated — each organisation sees only its own findings, and RepoGuard never edits your code, installs a package or runs one." },
    ],
    super: {
      title: "How Dependency Security works",
      bullets: [
        { b: "Pick an organisation", t: "findings are shown one organisation at a time, so nothing of one tenant's appears beside another's." },
        { b: "Where the versions come from", t: "package.json gives a range; the lockfile gives the exact installed version, which is what an advisory is matched against." },
        { b: "The five checks", t: "vulnerable (GitHub Advisory Database), outdated and suspicious (npm registry), unused (the repository's own imports) and dependency-confusion risk." },
        { b: "The advisory source is yours to configure", t: "the token, the cache lifetime and which checks run live on Dependency Settings, under Platform." },
        { t: "Read-only here — you can view every organisation's findings, but running a check and changing a status belong to the organisation." },
      ],
    },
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
  "/issue-groups": {
    icon: "columns", title: "How Similar Bugs Groups work",
    bullets: [
      { t: "The bugs of a repository's latest scan, grouped by the rule that raised them — or by rule + matched value, or by file." },
      { b: "Act on a group", t: "choose Resolved, Ignored or Open on a group row and every bug in it changes at once.", perm: "view:similar_bugs_groups" },
      { b: "Select several", t: "tick groups and use the bulk bar to resolve, ignore or reopen them together.", perm: "view:similar_bugs_groups" },
      { b: "Look inside", t: "expand a group to see its bugs; click one to open it in full — evidence, why it fired, how to fix it — and change it on its own. The group then reads Partly.", perm: "view:similar_bugs_groups" },
      { t: "Resolved and Ignored are skipped on the repository's future scans, exactly as on Scan Detail. Common Features still missing at the next scan come back as Open." },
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
      { t: "The same figures as the chips on Scan Detail and Similar Bugs Groups, summed over each repository's latest scan, and refreshed every minute while the page is open." },
      { b: "Two rows", t: "status (All findings, Open, Resolved, Ignored, Skipped, Implemented) and severity (Critical, Security Risk, Major, Minor, Common Features); the small arrow is the change against the end of the period before. A tile opens Similar Bugs Groups on the same project, with that status or severity chip selected.", perm: "view:reports" },
      { b: "Narrow the view", t: "pick a project and a period; the chart shows open findings per day against the period before.", perm: "view:reports" },
      { b: "Export or email", t: "PDF, Excel or CSV from Export; Email report sits beside the project dropdown — tick \"send a copy to me\" and/or list other addresses, comma-separated. Schedules sit under the ⋯ button. All carry the same project and period.", perm: "view:reports" },
      { t: "Each repository row opens that repository on Similar Bugs Groups, where its findings can be resolved, ignored or reopened in groups." },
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
  "/repository-security": {
    icon: "lock", title: "How Repository Security works",
    bullets: [
      { t: "Watches every connected GitHub repository in your organization for security problems. Each check runs independently and sends its own alert." },
      { b: "Visibility change", t: "flags a repository that changes from Private to Public." },
      { b: "Vulnerable dependencies", t: "flags known CVEs that GitHub Dependabot reports for a repository." },
      { b: "Default branch", t: "flags a repository whose default branch isn't main." },
      { b: "Schedule this check", t: "run a check on your own frequency, time and timezone — each check is scheduled separately.", perm: "manage:security" },
      { b: "Always-on too", t: "checks also run in the background (visibility roughly every 15 minutes, dependencies hourly), so alerts arrive even between scheduled runs." },
      { b: "Check now", t: "scan every repository immediately instead of waiting for the schedule.", perm: "manage:security" },
      { b: "When you get email", t: "only when a check actually finds something — a clean run sends nothing. Each issue emails once, then stays quiet until it's resolved." },
      { b: "The toggles", t: "ENABLED runs the check, EMAIL sends its alert, AUDIT records it in the audit log.", perm: "manage:security" },
      { t: "Alerts are sent from the platform's configured email sender to your organization owner. You only ever see your own organization's repositories and events." },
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
      { b: "Search by person", t: "type a collaborator's username, name or email to see every repository they have access to — across linked and not-linked repos. Also works from the all-organizations view, where each organization then shows how many of its repos that person is on." },
      { b: "Drill down", t: "expand an organization to see its repositories, then expand a repository to see the full collaborator table (name, @username, email, access, invitation status, dates)." },
      { b: "Server-side", t: "organizations, repositories and collaborators are each paginated on the server, so large accounts load one page at a time." },
      { t: "Each organization only sees its own connected GitHub account — super admins see every organization." },
    ],
  },
  "/google-sso": {
    icon: "lock", title: "How Google SSO works",
    bullets: [
      { t: "One Google OAuth app serves the whole platform — you configure it here, once, and every organization signs in through it." },
      { b: "Enable", t: "turns \"Sign in with Google\" on for every organization's login page. It stays hidden until both credentials are saved." },
      { b: "Client ID & Secret", t: "from Google Cloud Console → APIs & Services → Credentials. The secret is encrypted at rest and never sent back to your browser — leave it blank to keep the stored one." },
      { b: "Redirect URI", t: "copy it into your Google OAuth client exactly, or sign-in fails with redirect_uri_mismatch." },
      { b: "Test connection", t: "asks Google whether it accepts your Client ID and Secret, without needing a real sign-in." },
      { t: "Google only proves who someone is — it never creates accounts. An email with no RepoGuard account is refused, and every change here is written to the Audit Log." },
      { t: "This page is Super Admin only. Organizations can use Google sign-in but can never see or change it." },
    ],
  },
  "/ip-security": {
    icon: "lock", title: "How IP Security works",
    bullets: [
      { t: "Controls which IP addresses can reach your organization, and records every sign-in attempt." },
      { b: "Blocked IPs", t: "deny access from a single address or a CIDR range." },
      { b: "Whitelist", t: "always allow an address or CIDR range." },
      { b: "Add a rule", t: "enter an IP or CIDR with a reason — leave Active on to enforce it straight away.", perm: "manage:security" },
      { b: "Pause, don't delete", t: "switch a rule off to stop enforcing it while keeping it for later.", perm: "manage:security" },
      { b: "Login Attempts", t: "review every sign-in — Success, Failed (wrong credentials) or Blocked (stopped by a rule)." },
      { t: "IP addresses are masked on screen and appear in full only in the CSV export. Super admins are never blocked by a rule, and can create platform-wide rules that apply to every organization." },
    ],
  },
  "/page-performance": {
    icon: "activity", title: "How Page Performance works",
    bullets: [
      { t: "Every page a signed-in user opens is measured by the app itself and stored with that user's organization — nothing to install, and an organization's figures never include another's." },
      { b: "Organization filter", t: "view all organizations or narrow to one; every tab follows it." },
      { b: "Pages", t: "RepoGuard's own routes with loads, users, Avg, P50/P95/P99, TTFB, LCP and errors — click a row for the page view." },
      { b: "Page view", t: "the timeline, where the time goes (database / API / network / render), the API calls and database commands behind the page, and the suspected causes." },
      { b: "Incidents & alerts", t: "a page over its threshold for the configured minutes opens an incident and emails the page's developers and the System Admins; a recovery email follows." },
      { b: "Thresholds & Settings", t: "global defaults, per-organization and per-page overrides, detection rules, cooldown, recipients." },
      { t: "Raw loads are kept 30 days; daily history 13 months. Users are hashed per day and no query strings, form values or personal data are recorded." },
    ],
  },
  "/visitor-logs": {
    icon: "activity", title: "How Visitor Logs work",
    bullets: [
      { t: "A platform-wide record of which pages people visit, across every organization and member." },
      { b: "Range", t: "switch between 24 hours, 7 days and 30 days — it drives both the stats and the table." },
      { b: "Session journey", t: "open a row to replay that session page by page, with the time spent on each." },
      { b: "Top pages & devices", t: "see the most-visited pages and the device and browser mix." },
      { b: "Filter & search", t: "narrow by organization, role or device, or search by email, IP or page." },
      { t: "IP addresses are masked on screen, and logs expire automatically after 90 days." },
    ],
  },
  "/notifications": {
    icon: "bell", title: "How Notifications work",
    bullets: [
      { t: "Your own feed of system and scan activity — these are personal to you." },
      { b: "Mark one read", t: "click any unread notification to mark it read." },
      { b: "Mark all read", t: "clear every unread notification at once." },
      { b: "Severity", t: "Info is routine, Warning is worth a look, Danger is a security issue to act on." },
    ],
  },
  "/profile": {
    icon: "users", title: "How your Profile works",
    bullets: [
      { t: "Your own account details, sign-in security and appearance settings." },
      { b: "Contact information", t: "update your name, mobile, job title and timezone. Your email is managed by an administrator and can't be changed here." },
      { b: "Change password", t: "confirm your current password, then set a new one of at least 8 characters." },
      { b: "Preferences", t: "theme, accent colour, font size and density — saved to this browser only, not to your account." },
      { b: "Reset guides", t: "brings back every \"How it works\" panel you've closed or collapsed." },
      { b: "Recent activity", t: "your latest sign-ins and account changes, with the device and IP used." },
    ],
  },
  "/support": {
    icon: "mail", title: "How Support works",
    bullets: [
      { t: "Raise tickets and track them through to resolution, with a full conversation on each." },
      { b: "New ticket", t: "describe the issue, then set a category and priority.", perm: "create:support" },
      { b: "Open a ticket", t: "click any row to read the whole thread — opening it clears the unread badge." },
      { b: "Reply", t: "continue the conversation on a ticket.", perm: "create:support" },
      { b: "Status, priority & assignee", t: "change these from the ticket — each saves immediately.", perm: "edit:support" },
      { b: "Delete a ticket", t: "permanently removes the ticket and every reply on it.", perm: "delete:support" },
      { t: "Resolved tickets are locked — set the status back to Open to continue the conversation." },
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
// `action` (optional): { label, icon, onClick } — a button under the bullets,
// e.g. the Page Performance guide's "How Page Performance measures things".
export function HowItWorks({ action } = {}) {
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
        <div className="bg-surface px-5 py-3">
          <ul className="space-y-1">
            {bullets.map((bl, i) => (
              <li key={i} className="relative pl-4 text-[13px] text-dim leading-relaxed">
                <span className="absolute left-0 top-[9px] w-1 h-1 rounded-full bg-muted" />
                {bl.b && <b className="text-ink font-medium">{bl.b}</b>}{bl.b ? " — " : ""}{bl.t}
              </li>
            ))}
          </ul>
          {g.pdf && (
            <a href={g.pdf.href} download className="inline-flex items-center gap-2 mt-3 text-[12.5px] font-semibold text-brand border border-brand/30 rounded-lg px-3 py-1.5 hover:bg-brand/10">
              <Icon name="download" className="w-3.5 h-3.5" /> {g.pdf.label || "Download user guide (PDF)"}
            </a>
          )}
          {action && (
            <button type="button" onClick={action.onClick} className="inline-flex items-center gap-2 mt-3 text-[12.5px] font-semibold text-brand border border-brand/30 rounded-lg px-3 py-1.5 hover:bg-brand/10">
              <Icon name={action.icon || "info"} className="w-3.5 h-3.5" /> {action.label}
            </button>
          )}
        </div>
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
