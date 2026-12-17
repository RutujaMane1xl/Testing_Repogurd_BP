import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { Icon } from "./icons.jsx";
import { Menu, MenuItem } from "./ui.jsx";
import ThemeMenu from "./ThemeMenu.jsx";
import HeaderClock from "./HeaderClock.jsx";
import CommandPalette from "./CommandPalette.jsx";
import NotificationCenter from "./NotificationCenter.jsx";
import OrgSwitcher from "./OrgSwitcher.jsx";
import ProductTour from "./ProductTour.jsx";
import { TOUR_STEPS } from "../tour/tourSteps.js";
import { GuideProvider } from "../guides.jsx";
import { useVisitorTracker } from "../utils/visitorTracker.js";
import { usePagePerfTracker } from "../utils/pagePerfTracker.js";
import { api } from "../api.js";

// Grouped, permission-aware navigation. A group renders only if the user can see
// at least one of its items; items marked superOnly show only for super admins.
const NAV = [
  { group: "Overview", items: [
    { to: "/", label: "Dashboard", icon: "dashboard", perm: "view:dashboard", end: true, tour: "dashboard" },
    { to: "/reports", label: "Reports", icon: "reports", perm: "view:reports" },
  ]},
  { group: "Workspace", items: [
    { to: "/projects", label: "Projects", icon: "projects", perm: "view:projects", tour: "projects" },
    { to: "/repositories", label: "Repositories", icon: "repo", perm: "view:repositories", tour: "repositories" },
    { to: "/form-validation-audit", label: "Form Validation Audit", icon: "check", perm: ["view:form_validation_audit", "view:repositories"] },
    { to: "/database-advisor", label: "Database Advisor", icon: "braces", perm: ["view:database_advisor", "view:repositories"] },
    { to: "/dependency-security", label: "Dependency Security", icon: "shield", perm: ["view:dependency_security", "view:repositories"] },
    { to: "/schedules", label: "Schedules", icon: "schedule", perm: "view:schedules", tour: "schedules" },
    { to: "/scans", label: "Scans", icon: "scan", perm: "view:reports", tour: "scans" },
    { to: "/issue-groups", label: "Similar Bugs Groups", icon: "columns", perm: "view:similar_bugs_groups" },
    { to: "/bug-history", label: "Bug History", icon: "bug", perm: "view:bug_history" },
    // "Bugs" removed from the sidebar on request. The /bugs route, its
    // permission and the page itself are all untouched — the page is still
    // reachable by URL, and restoring this one line brings the menu item back.
  ]},
  { group: "Security", items: [
    { to: "/ip-security", label: "IP Security", icon: "lock", perm: "view:security" },
    { to: "/repository-security", label: "Repository Security", icon: "radar", perm: "view:security" },
    { to: "/team-access", label: "Team Access Audit", icon: "users", perm: "view:security" },
    { to: "/github-audit", label: "GitHub Admin Audit", icon: "eye", superOnly: true },
    { to: "/custom-patterns", label: "Custom Patterns", icon: "braces", perm: "manage:patterns" },
    { to: "/roles", label: "Roles & Permissions", icon: "shield", perm: "manage:roles" },
    { to: "/visitor-logs", label: "Visitor Logs", icon: "route", superOnly: true },
    { to: "/audit", label: "Audit Log", icon: "activity", superOnly: true },
  ]},
  { group: "Organization", items: [
    { to: "/members", label: "Organization Members", icon: "users", perm: "view:members" },
    { to: "/organization", label: "Plan & Billing", icon: "reports", perm: "view:billing" },
    { to: "/ai-settings", label: "AI Assistant", icon: "command", perm: "manage:organization" },
    { to: "/ai-usage", label: "AI Cost & Usage", icon: "activity", perm: ["view:ai_usage", "manage:organization"] },
  ]},
  { group: "Communication", items: [
    { to: "/support", label: "Support Tickets", icon: "lifebuoy", perm: "view:support", tour: "support" },
    { to: "/email-logs", label: "Email Logs", icon: "mail", perm: "manage:organization" },
    { to: "/email-preferences", label: "Email Preferences", icon: "bell", perm: "manage:organization" },
  ]},
  { group: "Platform", superOnly: true, items: [
    { to: "/platform", label: "All Organizations", icon: "globe" },
    { to: "/users", label: "System Users", icon: "users" },
    { to: "/page-performance", label: "Page Performance", icon: "activity" },
    { to: "/maintenance", label: "Maintenance", icon: "pause" },
    { to: "/google-sso", label: "Google SSO", icon: "lock" },
    { to: "/data-platforms", label: "Data Platforms", icon: "globe" },
    { to: "/common-features", label: "Common Features", icon: "shield" },
    { to: "/feature-status-api", label: "Webhook Settings", icon: "send" },
    { to: "/error-hub", label: "Error Hub", icon: "alert" }, // super admin only (Platform group) — error-hub-integration@1.1.0
    { to: "/dependency-settings", label: "Dependency Settings", icon: "shield" },
    { to: "/settings", label: "Settings", icon: "settings" },
  ]},
  { group: "Explore", items: [
    // No `perm` → visible to every role (super admin, owner, custom roles, member).
    { to: "/our-other-products", label: "Our Other Products", icon: "grip" },
  ]},
  { group: "Account", items: [
    { to: "/profile", label: "My Profile", icon: "user" }, // no perm — everyone
  ]},
];

/* Time left in a read-only "view as" session. Display only — the session is
   ended by the server when the short-lived token expires, never by this timer. */
function ViewAsCountdown({ expiresAt }) {
  const [left, setLeft] = useState("");
  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const ms = new Date(expiresAt).getTime() - Date.now();
      if (ms <= 0) return setLeft("expiring…");
      const m = Math.floor(ms / 60000);
      setLeft(`${m}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  if (!left) return null;
  return <span className="shrink-0 text-xs font-bold text-warn tabular-nums">Ends in {left}</span>;
}

const CRUMB = {
  "/": "Dashboard", "/reports": "Reports", "/projects": "Projects", "/repositories": "Repositories",
  "/schedules": "Schedules", "/scans": "Scans", "/bugs": "Bugs", "/bug-history": "Bug History", "/issue-groups": "Similar Bugs Groups", "/users": "System Users",
  "/roles": "Roles & Permissions", "/settings": "Settings", "/notifications": "Notifications",
  "/custom-patterns": "Custom Patterns", "/audit": "Audit Log", "/form-validation-audit": "Form Validation Audit", "/database-advisor": "Database Advisor",
  "/dependency-security": "Dependency Security", "/dependency-settings": "Dependency Settings",
  "/members": "Organization Members", "/organization": "Plan & Billing", "/ai-settings": "AI Assistant", "/common-features": "Common Features", "/feature-status-api": "Webhook Settings", "/ai-usage": "AI Cost & Usage", "/platform": "All Organizations", "/email-logs": "Email Logs",
  "/profile": "My Profile", "/our-other-products": "Our Other Products", "/email-preferences": "Email Preferences", "/support": "Support Tickets",
  "/page-performance": "Page Performance", "/visitor-logs": "Visitor Logs", "/ip-security": "IP Security", "/repository-security": "Repository Security", "/team-access": "Team Access Audit", "/github-audit": "GitHub Admin Audit", "/maintenance": "Maintenance", "/google-sso": "Google SSO", "/data-platforms": "Data Platforms", "/error-hub": "Error Hub",
};

export default function Layout() {
  const { user, organizations, activeOrg, isImpersonating, impersonatedOrg, stopImpersonation, isViewingAs, viewAs, stopViewAs, logout, can } = useAuth();
  // Platform-only features are hidden while impersonating (the super admin is
  // browsing as the org, read-only).
  const effectiveSuper = !!user?.isSuperAdmin && !isImpersonating;
  // Role label for the active org: Super Admin / Owner / role name / Member.
  const activeOrgObj = (organizations || []).find((o) => String(o._id) === String(activeOrg));
  const roleLabel = user?.isSuperAdmin ? "Super Admin" : activeOrgObj?.isOwner ? "Owner" : activeOrgObj?.role || "Member";
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("awt_sidebar") === "1");
  // Which nav groups are collapsed (persisted per user).
  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem("awt_navgroups") || "[]")); } catch { return new Set(); }
  });
  const toggleGroup = (g) => setCollapsedGroups((prev) => {
    const next = new Set(prev);
    next.has(g) ? next.delete(g) : next.add(g);
    localStorage.setItem("awt_navgroups", JSON.stringify([...next]));
    return next;
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  // Record a page view on every authenticated navigation (fire-and-forget).
  useVisitorTracker();
  // Measure how long every page takes to load (fire-and-forget, super-admin Page Performance module).
  usePagePerfTracker();

  // Auto-start the product tour once for new users (per-user "seen" flag).
  useEffect(() => {
    let timer;
    api.get("/guide-preferences")
      .then((p) => { if (!p?.tourSeen) timer = setTimeout(() => setTourOpen(true), 600); })
      .catch(() => {});
    return () => clearTimeout(timer);
  }, []);

  const startTour = () => setTourOpen(true);
  const closeTour = () => { setTourOpen(false); api.post("/guide-preferences/tour-seen").catch(() => {}); };

  useEffect(() => { localStorage.setItem("awt_sidebar", collapsed ? "1" : "0"); }, [collapsed]);
  // close the mobile drawer whenever the route changes
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  const loadUnread = () => api.get("/notifications").then((d) => setUnread(d.unread)).catch(() => {});
  useEffect(() => { loadUnread(); const id = setInterval(loadUnread, 30000); return () => clearInterval(id); }, []);

  useEffect(() => {
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(true); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // hamburger: drawer on mobile, collapse on desktop
  const toggleSidebar = () => {
    if (window.innerWidth < 1024) setMobileOpen((o) => !o);
    else setCollapsed((c) => !c);
  };

  const isProject = location.pathname.startsWith("/projects/");
  const crumb = isProject ? "Project" : CRUMB[location.pathname] || "";
  // labels hide only on desktop when collapsed; always visible in the mobile drawer
  const labelHide = collapsed ? "lg:hidden" : "";

  return (
    <GuideProvider>
    <div className="h-full flex bg-bg">
      {/* mobile backdrop */}
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} />}

      {/* Sidebar — static on desktop, slide-in drawer on mobile */}
      <aside className={`fixed lg:static inset-y-0 left-0 z-50 w-64 ${collapsed ? "lg:w-[72px]" : "lg:w-64"}
        shrink-0 border-r border-line bg-panel lg:bg-panel/60 backdrop-blur flex flex-col
        transform transition-all duration-200 lg:translate-x-0 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="h-16 flex items-center gap-2.5 px-4 border-b border-line">
          <div className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-white font-bold shadow-lg shadow-brand/30"
            style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
            <Icon name="scan" className="w-4 h-4" />
          </div>
          <span className={`font-semibold text-ink whitespace-nowrap ${labelHide}`}>RepoGuard</span>
          <button onClick={() => setMobileOpen(false)} className="ml-auto lg:hidden w-8 h-8 grid place-items-center rounded-lg text-muted hover:text-ink">
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>

        <OrgSwitcher collapsed={collapsed} />

        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-5">
          {NAV.map((section) => {
            if (section.superOnly && !effectiveSuper) return null;
            const items = section.items.filter(
              // `perm` may be a string, or an array (visible if the user has ANY of them).
              (i) => (!i.superOnly || effectiveSuper) && (!i.perm || (Array.isArray(i.perm) ? i.perm.some(can) : can(i.perm)))
            );
            if (!items.length) return null;
            // Collapsing applies only when labels are visible (not in the icon rail).
            const groupCollapsed = collapsedGroups.has(section.group);
            const showItems = collapsed || !groupCollapsed;
            return (
              <div key={section.group}>
                <button type="button" onClick={() => toggleGroup(section.group)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted hover:text-dim transition">
                  <span className={labelHide}>{section.group}</span>
                  {!collapsed && <Icon name="chevronDown" className={`w-3 h-3 shrink-0 transition-transform ${groupCollapsed ? "-rotate-90" : ""}`} />}
                </button>
                {showItems && items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} title={item.label} data-tour={item.tour}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm font-medium mb-0.5 transition ${
                        isActive ? "bg-brand/15 text-ink" : "text-dim hover:text-ink hover:bg-surface2"}`}>
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full"
                          style={{ backgroundImage: "linear-gradient(to bottom, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }} />}
                        <Icon name={item.icon} className={`w-[18px] h-[18px] shrink-0 ${isActive ? "text-brand" : ""}`} />
                        <span className={`truncate ${labelHide}`}>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-line">
          <Menu align="left" width="w-52" trigger={
            <button className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-surface2 transition">
              <div className="w-8 h-8 rounded-full grid place-items-center text-white text-sm font-bold shrink-0"
                style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
                {(user?.name || "?")[0].toUpperCase()}
              </div>
              <div className={`min-w-0 flex-1 text-left ${labelHide}`}>
                <p className="text-sm font-medium text-ink truncate">{user?.name}</p>
                <p className="text-[11px] text-muted truncate">{roleLabel}</p>
              </div>
            </button>
          }>
            <div className="px-3 py-2 text-xs text-muted border-b border-line mb-1">{user?.email}</div>
            <MenuItem onClick={() => navigate("/profile")}>
              <Icon name="users" className="w-4 h-4" /> My Profile
            </MenuItem>
            <MenuItem onClick={async () => { await logout(); navigate("/login"); }}>
              <Icon name="logout" className="w-4 h-4" /> Sign out
            </MenuItem>
          </Menu>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="relative z-30 h-16 shrink-0 border-b border-line bg-panel/50 backdrop-blur flex items-center gap-2 sm:gap-3 px-3 sm:px-6">
          <button onClick={toggleSidebar} className="w-9 h-9 grid place-items-center rounded-lg text-dim hover:text-ink hover:bg-surface2 transition shrink-0" title="Menu">
            <Icon name="menu" className="w-5 h-5" />
          </button>
          <nav className="hidden md:flex items-center gap-1.5 text-sm text-muted">
            <span>Workspace</span><span className="text-line2">/</span><span className="text-ink font-medium">{crumb}</span>
          </nav>
          <h2 className="md:hidden text-sm font-semibold text-ink truncate">{crumb}</h2>
          <div className="flex-1" />

          <HeaderClock />

          <button onClick={() => setPaletteOpen(true)}
            className="flex items-center gap-2 w-9 sm:w-72 justify-center sm:justify-start bg-surface border border-line rounded-lg sm:px-3 h-9 text-sm text-muted hover:border-line2 transition shrink-0">
            <Icon name="search" className="w-4 h-4 shrink-0" />
            <span className="hidden sm:block flex-1 text-left">Search…</span>
            <kbd className="hidden sm:inline text-[10px] bg-bg border border-line rounded px-1.5 py-0.5">⌘K</kbd>
          </button>

          <ThemeMenu />

          <button onClick={() => setNotifOpen(true)} className="relative w-9 h-9 grid place-items-center rounded-lg text-dim hover:text-ink hover:bg-surface2 transition shrink-0" title="Notifications">
            <Icon name="bell" className="w-[18px] h-[18px]" />
            {unread > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 grid place-items-center text-[10px] font-bold rounded-full bg-danger text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>

          <Menu align="right" width="w-52" trigger={
            <button className="w-9 h-9 rounded-full grid place-items-center text-white text-sm font-bold shrink-0 ring-2 ring-transparent hover:ring-line2 transition"
              style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }} title="Account">
              {(user?.name || "?")[0].toUpperCase()}
            </button>
          }>
            <div className="px-3 py-2 border-b border-line mb-1">
              <p className="text-sm font-medium text-ink truncate">{user?.name}</p>
              <p className="text-xs text-muted truncate">{user?.email}</p>
            </div>
            <MenuItem onClick={() => navigate("/profile")}>
              <Icon name="user" className="w-4 h-4" /> My Profile
            </MenuItem>
            <MenuItem onClick={() => { navigate("/"); startTour(); }}>
              <Icon name="route" className="w-4 h-4" /> Take the tour
            </MenuItem>
            <MenuItem onClick={async () => { await logout(); navigate("/login"); }}>
              <Icon name="logout" className="w-4 h-4" /> Sign out
            </MenuItem>
          </Menu>
        </header>

        {/* Read-only "view as" session. Rendered here in the shell so it is on
            every page — including modals and error pages — and cannot be
            dismissed. The countdown is display only; the session actually ends
            server-side when the short-lived token expires. */}
        {isViewingAs && (
          <div className="shrink-0 flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-warn/20 border-b border-warn/40 text-sm">
            <Icon name="user" className="w-4 h-4 text-warn shrink-0" />
            <span className="text-ink flex-1">
              Viewing as <b>{viewAs?.targetName || "this member"}</b>
              <span className="text-dim"> — you are {viewAs?.actorName || "yourself"}. This session is read-only.</span>
            </span>
            <ViewAsCountdown expiresAt={viewAs?.expiresAt} />
            <button onClick={stopViewAs} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-ink text-bg text-xs font-bold hover:opacity-90 transition">
              <Icon name="logout" className="w-3.5 h-3.5" /> Stop viewing
            </button>
          </div>
        )}

        {isImpersonating && (
          <div className="shrink-0 flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-warn/15 border-b border-warn/30 text-sm">
            <Icon name="eye" className="w-4 h-4 text-warn shrink-0" />
            <span className="text-ink flex-1">
              You are currently viewing <b>{impersonatedOrg?.name || "this organization"}</b> in impersonation mode (read-only).
            </span>
            <button onClick={stopImpersonation} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface border border-line2 text-ink hover:border-warn/50 transition text-xs font-semibold">
              <Icon name="logout" className="w-3.5 h-3.5" /> Exit impersonation
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 isolate">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <NotificationCenter open={notifOpen} onClose={() => setNotifOpen(false)} onChanged={loadUnread} />
      <ProductTour open={tourOpen} steps={TOUR_STEPS} onClose={closeTour} />
    </div>
    </GuideProvider>
  );
}
