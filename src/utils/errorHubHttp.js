// error-hub-integration@1.2.0
//
// Hooks for the shared HTTP helper (src/api.js). Four one-line calls there:
//   const ehCall = errorHubRequestStart(method, path)  — notes the caller, starts the watchdog
//   fetch(...).catch(errorHubNetworkFail(ehCall))      — reports a network error, rethrows it unchanged
//   errorHubRequestEnd(ehCall)                          — stops the watchdog
//   errorHubTagError(err, ehCall)                       — remembers which page started a failed call
//
// What it reports (each switchable, through utils/errorHubClient.jsx):
//   • a network error, and a 502 / 503 / 504 that did NOT come from our own
//     backend (no JSON `error` body) — the backend is down and cannot report
//     it itself (G7); a maintenance 503 is never reported;
//   • a request still pending after N s (default 30) — not aborted (G4);
//   • for a failed call, the stack of the code that STARTED it, so Error Hub
//     names the calling page instead of api.js (B2).
//
// No imports from the app: errorHubClient.jsx registers the sender with
// setErrorHubReporter(), so api.js ↔ errorHubClient.jsx never import each other.
// errorHubBreadcrumbs.js imports nothing, so it adds no cycle (20 Nov).
import { addCrumb } from "./errorHubBreadcrumbs.js";
// Nothing here throws, and nothing changes what a request returns.

let reporter = null;
let cfg = { browserApi: true, slowRequests: true, slowRequestSeconds: 30 };
const callers = new WeakMap(); // Error -> call

export function setErrorHubReporter(fn) { reporter = typeof fn === "function" ? fn : null; }
export function setErrorHubHttpConfig(c) { if (c && typeof c === "object") cfg = { ...cfg, ...c }; }

/** "/api/plans/64f…" → "/api/plans/:id" */
export function routePattern(p) {
  return String(p || "").split("?")[0].split("#")[0].split("/").map((seg) =>
    /^[0-9a-f]{24}$/i.test(seg) || /^\d+$/.test(seg) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) ? ":id" : seg
  ).join("/");
}

function send(r) {
  try { if (reporter) reporter(r); } catch { /* never throws */ }
}

export function errorHubRequestStart(method, path) {
  try {
    const call = {
      method: String(method || "GET"),
      path: routePattern(`/api${String(path || "").startsWith("/") ? "" : "/"}${path || ""}`),
      page: typeof window !== "undefined" ? window.location.pathname : "",
      caller: new Error("caller").stack,
      startedAt: Date.now(),
      timer: null,
      done: false,
    };
    if (cfg.slowRequests && reporter) {
      const secs = Number(cfg.slowRequestSeconds) || 30;
      call.timer = setTimeout(() => {
        if (call.done) return;
        send({ level: "warning", kind: "slow", message: `Request still running after ${secs}s: ${call.method} ${call.path}`, route: call.path, caller: call.caller, page: call.page });
      }, secs * 1000);
    }
    return call;
  } catch {
    return null;
  }
}

export function errorHubRequestEnd(call, status) {
  try {
    if (!call) return;
    if (!call.done && status !== undefined) {
      // (20 Nov) breadcrumb: METHOD /path (no query string), status and time
      const s = Number(status) || 0;
      addCrumb("http", `${call.method} ${call.path}`, s >= 500 ? "error" : s >= 400 ? "warning" : undefined, { status: s, ms: Date.now() - (call.startedAt || Date.now()) });
    }
    call.done = true;
    if (call.timer) clearTimeout(call.timer);
  } catch { /* never throws */ }
}

/** A `.catch` handler for the fetch: reports the network error, then rejects with the SAME error. */
export function errorHubNetworkFail(call) {
  return (e) => {
    try {
      if (call && !call.done) addCrumb("http", `${call.method} ${call.path}`, "error", { status: 0, ms: Date.now() - (call.startedAt || Date.now()) }); // (20 Nov) breadcrumb
      errorHubRequestEnd(call);
      if (call && e && typeof e === "object") callers.set(e, call);
      if (call && cfg.browserApi && e?.name !== "AbortError") {
        send({ level: "error", kind: "http", errorType: e?.name || "TypeError", message: `Network error: ${call.method} ${call.path} — ${e?.message || e}`, route: call.path, caller: call.caller, page: call.page });
      }
    } catch { /* never throws */ }
    throw e;
  };
}

/** Called with the Error api.js is about to throw. Changes nothing on it. */
export function errorHubTagError(err, call) {
  try {
    if (!call || !err || typeof err !== "object") return;
    callers.set(err, call);
    const fromOurBackend = err.data && typeof err.data.error === "string";
    if (cfg.browserApi && [502, 503, 504].includes(err.status) && !fromOurBackend && !err.data?.maintenance) {
      send({ level: "error", kind: "http", errorType: "HttpError", message: `HTTP ${err.status} ${call.method} ${call.path}`, route: call.path, caller: call.caller, page: call.page });
    }
  } catch { /* never throws */ }
}

/** The call that produced this error (for the caller stack), if any. */
export function callOf(err) {
  try { return err && typeof err === "object" ? callers.get(err) : undefined; } catch { return undefined; }
}
