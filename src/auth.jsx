import { createContext, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api, tokenStore, orgStore, impersonateStore } from "./api.js";

const AuthCtx = createContext(null);

// Workspace write actions denied to super admins (read-only overseers). Keep in
// sync with SUPERADMIN_DENIED_PERMISSIONS in Backend/src/utils/permissions.js.
const SUPERADMIN_DENIED = new Set([
  "create:projects", "edit:projects", "delete:projects",
  "create:repositories", "edit:repositories", "delete:repositories",
  "create:schedules", "edit:schedules", "delete:schedules",
  "run:scans", "delete:scans",
]);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [activeOrg, setActiveOrg] = useState(orgStore.get() || null);
  const [impersonating, setImpersonating] = useState(impersonateStore.get() || null);
  const [loading, setLoading] = useState(true);

  // Apply an auth/me/login/register response: user + permissions (for the active
  // org), the org list, and the active org (also persisted for the x-org-id header).
  // A super admin may be impersonating an org (read-only); that wins over the home org.
  const applyAuth = (data) => {
    setUser(data.user || null);
    setOrganizations(data.organizations || []);
    const imp = impersonateStore.get();
    if (data.user?.isSuperAdmin && imp) {
      setImpersonating(imp);
      setActiveOrg(imp);
      orgStore.set(imp);
    } else {
      setImpersonating(null);
      impersonateStore.clear();
      const active = data.activeOrg ? String(data.activeOrg) : "";
      setActiveOrg(active || null);
      orgStore.set(active);
    }
  };

  useEffect(() => {
    (async () => {
      if (!tokenStore.get()) return setLoading(false);
      try {
        applyAuth(await api.get("/auth/me"));
      } catch {
        tokenStore.clear();
        orgStore.clear();
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = async (email, password) => {
    const data = await api.post("/auth/login", { email, password });
    tokenStore.set(data.token);
    applyAuth(data);
  };

  // Adopt a session issued elsewhere — currently the Google SSO callback, which
  // hands the token back in the URL fragment. The token is already signed by the
  // API; /auth/me is what actually proves it and loads the org context.
  const loginWithToken = async (token) => {
    tokenStore.set(token);
    try {
      applyAuth(await api.get("/auth/me"));
    } catch (e) {
      tokenStore.clear();
      orgStore.clear();
      throw e;
    }
  };

  const register = async (payload) => {
    const data = await api.post("/auth/register", payload);
    tokenStore.set(data.token);
    applyAuth(data);
  };

  // Accept an invitation (set password for new users) and sign in.
  const acceptInvite = async (payload) => {
    const data = await api.post("/auth/accept-invite", payload);
    tokenStore.set(data.token);
    applyAuth(data);
  };

  const logout = async () => {
    try { await api.post("/auth/logout"); } catch { /* best effort */ }
    tokenStore.clear();
    orgStore.clear();
    impersonateStore.clear();
    setUser(null);
    setOrganizations([]);
    setActiveOrg(null);
    setImpersonating(null);
  };

  // Switch tenant: persist the new org and hard-reload so every page re-fetches
  // its data scoped to the new organization (and /auth/me re-issues permissions).
  const switchOrg = (orgId) => {
    const target = orgId ? String(orgId) : "";
    if (target === String(activeOrg || "")) return;
    if (target) orgStore.set(target);
    else orgStore.clear();
    window.location.assign("/");
  };

  // Impersonation (super admin only): "enter" an org as read-only, scoped to it.
  const startImpersonation = (orgId) => {
    if (!orgId) return;
    impersonateStore.set(String(orgId));
    orgStore.set(String(orgId));
    window.location.assign("/");
  };
  const stopImpersonation = () => {
    impersonateStore.clear();
    orgStore.clear(); // /auth/me resets the home org on reload
    window.location.assign("/");
  };

  // "View as" (support): browse the app as another member, read-only. Distinct
  // from org impersonation above — this swaps the TOKEN for a short-lived one
  // whose `act` claim names the real actor, so the server always knows who is
  // genuinely here. A hard reload follows so every page refetches as that user.
  const startViewAs = async (userId) => {
    const res = await api.post("/impersonation/start", { userId });
    tokenStore.set(res.token);
    window.location.assign("/");
  };
  const stopViewAs = async () => {
    try {
      const res = await api.post("/impersonation/stop");
      tokenStore.set(res.token); // a fresh token for the real actor
    } catch {
      // If stop fails the view-as token still expires on its own; falling back
      // to a clean logout is safer than leaving the user stuck inside it.
      tokenStore.clear();
      orgStore.clear();
      impersonateStore.clear();
    }
    window.location.assign("/");
  };

  const updateUser = (patch) => setUser((u) => ({ ...u, ...patch }));

  // Set from GET /auth/me when the caller is inside a view-as session.
  const viewAs = user?.viewAs || null;
  const isViewingAs = !!viewAs;

  const isImpersonating = !!user?.isSuperAdmin && !!impersonating;
  const impersonatedOrg = isImpersonating ? organizations.find((o) => String(o._id) === String(impersonating)) || null : null;

  // Permission gate. Super admins / org owners carry "*". BUT in impersonation
  // mode everything is read-only, so only "view:*" permissions are granted.
  // Super admins are also read-only inside org workspaces: creating/modifying/
  // running projects, repositories, scans & schedules belongs to organizations,
  // so those actions are denied (keep this in sync with the backend list).
  const can = (perm) => {
    if (!user) return false;
    // Both impersonation modes are read-only, so only view permissions pass.
    // This runs BEFORE the "*" wildcard on purpose — an owner being viewed must
    // not hand write access to whoever is viewing them.
    if (isImpersonating || isViewingAs) return typeof perm === "string" && perm.startsWith("view:");
    if (user.isSuperAdmin && SUPERADMIN_DENIED.has(perm)) return false;
    return user.permissions?.includes("*") || user.permissions?.includes(perm);
  };

  return (
    <AuthCtx.Provider value={{ user, organizations, activeOrg, loading, login, loginWithToken, register, acceptInvite, logout, switchOrg, startImpersonation, stopImpersonation, isImpersonating, impersonatedOrg, startViewAs, stopViewAs, isViewingAs, viewAs, updateUser, can }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

export function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return <div className="h-full grid place-items-center text-muted">Loading…</div>;
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}
