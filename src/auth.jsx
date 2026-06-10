import { createContext, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api, tokenStore } from "./api.js";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!tokenStore.get()) return setLoading(false);
      try {
        const { user } = await api.get("/auth/me");
        setUser(user);
      } catch {
        tokenStore.clear();
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = async (email, password) => {
    const { token, user } = await api.post("/auth/login", { email, password });
    tokenStore.set(token);
    setUser(user);
  };

  const logout = async () => {
    try { await api.post("/auth/logout"); } catch { /* best effort */ }
    tokenStore.clear();
    setUser(null);
  };

  // Merge fresh fields into the current user (after a profile update).
  const updateUser = (patch) => setUser((u) => ({ ...u, ...patch }));

  // Super admins ("*") pass every check.
  const can = (perm) =>
    !!user && (user.permissions?.includes("*") || user.permissions?.includes(perm));

  return (
    <AuthCtx.Provider value={{ user, loading, login, logout, updateUser, can }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

export function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="h-full grid place-items-center text-muted">Loading…</div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}
