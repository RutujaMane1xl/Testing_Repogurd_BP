import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api.js";

// A per-tab session id (resets when the tab/session ends).
function getSessionId() {
  const KEY = "awt_visit_sid";
  let id = sessionStorage.getItem(KEY);
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(KEY, id);
  }
  return id;
}

// Records a page view on every route change for the logged-in user. Strictly
// fire-and-forget: it never blocks rendering and swallows all errors, so it
// cannot affect existing functionality even if the endpoint is unavailable.
export function useVisitorTracker() {
  const location = useLocation();
  const lastPath = useRef(null);
  const prevPath = useRef("");

  useEffect(() => {
    const path = location.pathname;
    if (lastPath.current === path) return; // ignore duplicate fires for the same path
    const referrer = prevPath.current;
    lastPath.current = path;
    prevPath.current = path;
    api.post("/visitor-logs/track", { path, referrer, sessionId: getSessionId() }).catch(() => {});
  }, [location.pathname]);
}
