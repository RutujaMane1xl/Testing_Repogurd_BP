// error-hub-integration@1.1.0 — updated for error-hub-integration@1.2.0
//
// Browser error capture for Error Hub. The browser never talks to Error Hub and
// never sees its key: errors are posted to RepoGuard's own backend
// (POST /api/error-hub/client-errors), which stores and forwards them.
//
// Captured: `error` events (window.onerror), unhandled promise rejections, and
// render errors caught by <ErrorHubBoundary>. Ignored: browser-extension
// errors, "ResizeObserver loop" warnings, and the same message again within
// 10 seconds. Reporting never throws and never blocks the page.
//
// 1.2.0 adds:
//   • console.error → `warning`, console.warn → `info` (G2), output unchanged;
//   • API failures and slow requests from src/api.js (utils/errorHubHttp.js);
//   • the calling page's stack for a failed API call (B2);
//   • repeats of the same error counted, not silently dropped (G10);
//   • an offline queue in localStorage (max 50) resent on the next load or
//     when the browser is back online, and sendBeacon when the page closes (G8);
//   • at most 60 reports a minute per tab, and each new source switchable
//     (GET /api/error-hub/client-errors/config).
import { Component } from "react";
import { API_BASE, tokenStore, orgStore } from "../api.js";
import { setErrorHubReporter, setErrorHubHttpConfig, callOf, routePattern } from "./errorHubHttp.js"; // error-hub-integration@1.2.0
import { addCrumb, crumbs, installBreadcrumbRecorders } from "./errorHubBreadcrumbs.js"; // error-hub-integration@1.2.0 (20 Nov)

const ENDPOINT = `${API_BASE}/error-hub/client-errors`;
const DEDUPE_MS = 10 * 1000;
const PER_MINUTE = 60; // error-hub-integration@1.2.0
const QUEUE_KEY = "errorHub.queue"; // error-hub-integration@1.2.0
const QUEUE_MAX = 50;
const recent = new Map(); // message -> { at, kind, suppressed, last, timer }
let minuteStart = 0;
let inMinute = 0;
let config = { console: true, browserApi: true, slowRequests: true, slowRequestSeconds: 30 };

function isNoise(message, stack, filename) {
  const text = `${message || ""}\n${stack || ""}\n${filename || ""}`;
  return /(chrome|moz|safari(-web)?)-extension:\/\//i.test(text) || /ResizeObserver loop/i.test(text) || message === "Script error.";
}

/* ── §7.7 / §7.1 (updated 19 Nov) — circumstances, not bugs ─────────────────
   Error Hub emails the developers about every new issue, so a failure caused by
   the USER's situation — no internet, a request they cancelled, the page
   closing — is never reported. A real code error while offline still is (it is
   queued and sent once the browser is back online). */
let closing = false; // set when the page is being closed / navigated away
const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
// What a failed request looks like in each browser — the text alone can't tell
// "backend down" from "user offline", so being online is checked as well.
const NETWORK_FAILURE = /Failed to fetch|NetworkError when attempting to fetch|Load failed|Network request failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|^Network error:/i;
const CANCELLED = /AbortError|aborted a request|signal is aborted|\bcancel(?:l)?ed\b/i;
// A page whose code file no longer exists after a deploy (§7.1).
const CHUNK_FAILURE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading (?:CSS )?chunk \S+ failed/i;
const ONLINE_RECHECK_MS = 2000;

/** This build's identity: the hashed entry script (or "dev"), so "once per release" holds. */
function releaseId() {
  try { return document.querySelector('script[type="module"][src]')?.getAttribute("src") || "dev"; } catch { return "dev"; }
}

/** A failed page load → one `warning` per release per tab, only when online. */
function chunkReport(r) {
  try {
    if (isOffline() || closing) return null;
    const key = `errorHub.chunk:${releaseId()}`;
    try { if (sessionStorage.getItem(key)) return null; sessionStorage.setItem(key, "1"); } catch { /* storage blocked: report anyway */ }
    const file = (/(https?:\/\/[^\s'")]+|\/[^\s'")]+\.(?:m?js|css))/.exec(r.message || "") || [])[1];
    const route = window.location.pathname;
    return { ...r, level: "warning", kind: "chunk", errorType: r.errorType || "ChunkLoadError", message: `Page code failed to load after a deploy: ${route}`, file, route, _checked: true };
  } catch {
    return null;
  }
}

/* ── delivery: XHR, offline queue, beacon (error-hub-integration@1.2.0) ──── */

function readQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]") || []; } catch { return []; }
}
function writeQueue(q) {
  try {
    if (q.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-QUEUE_MAX)));
    else localStorage.removeItem(QUEUE_KEY);
  } catch { /* storage full or blocked: the report is lost, nothing breaks */ }
}
function enqueue(body) {
  const q = readQueue();
  q.push({ ...body, queuedAt: new Date().toISOString() });
  writeQueue(q); // oldest dropped beyond 50
}

/**
 * XMLHttpRequest rather than fetch on purpose: Page Performance
 * (utils/pagePerfTracker.js) wraps window.fetch to time the page's API calls,
 * and an error report is not one of the page's calls.
 */
function post(body) {
  try {
    // The page is closing: a beacon is the only request that survives it.
    if (typeof document !== "undefined" && document.visibilityState === "hidden" && navigator.sendBeacon) {
      const ok = navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(body)], { type: "application/json" }));
      if (!ok) enqueue(body);
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", ENDPOINT, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    // Backend down or offline: keep it for later (G8). A 4xx (e.g. 429) is not retried.
    xhr.onerror = () => { try { enqueue(body); } catch { /* never throws */ } };
    xhr.onload = () => { try { if (xhr.status === 0 || xhr.status >= 500) enqueue(body); } catch { /* never throws */ } };
    xhr.send(JSON.stringify(body));
  } catch {
    /* never throws */
  }
}

/** Resend what was queued while the backend could not be reached. */
function flushQueue({ beacon = false } = {}) {
  try {
    const q = readQueue();
    if (!q.length) return;
    writeQueue([]);
    for (const body of q) {
      if (beacon && navigator.sendBeacon) {
        if (!navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(body)], { type: "application/json" }))) enqueue(body);
      } else post(body);
    }
  } catch { /* never throws */ }
}

// error-hub-integration@1.2.0 (source maps, phase 0) — set by vite.config.js `define`; "" in tests / other bundlers.
// eslint-disable-next-line no-undef
const APP_RELEASE = typeof __APP_RELEASE__ === "string" ? __APP_RELEASE__ : "";

function bodyOf(r) {
  return {
    level: r.level || "error", message: r.message, errorType: r.errorType, kind: r.kind,
    stack: r.stack ? String(r.stack).slice(0, 20000) : undefined,
    componentStack: r.componentStack ? String(r.componentStack).slice(0, 5000) : undefined,
    page: r.page || window.location.pathname,
    organization: orgStore.get() || undefined,
    // error-hub-integration@1.2.0
    route: r.route || routePattern(window.location.pathname),
    file: r.file ? String(r.file).slice(0, 500) : undefined, // §7.1 (updated 19 Nov)
    caller: r.caller ? String(r.caller).slice(0, 5000) : undefined,
    repeated: r.repeated || undefined,
    windowSeconds: r.repeated ? Math.round(DEDUPE_MS / 1000) : undefined,
    release: APP_RELEASE || undefined, // this build (source maps, phase 0)
    breadcrumbs: crumbs(), // (20 Nov) the last 50 steps before the error, oldest first
  };
}

/* ── source maps, phase 1: real lines in DEVELOPMENT ─────────────────────────
   `vite dev` runs transformed modules, so stack lines point at the transformed
   code. Before sending, the stack (and the caller's stack) are mapped back to
   the real file:line:column with the source map Vite puts in each module
   (utils/devSourceMap.js). Never blocks a report: if mapping fails, takes
   longer than 1.5 s, or the page is closing, the report goes out as it was.
   `import.meta.env.DEV` is false in a production build, so this whole block —
   and the devSourceMap.js chunk — is left out of the bundle. */
const DEV_MAP_TIMEOUT_MS = 1500;
const devSend = import.meta.env && import.meta.env.DEV
  ? (() => {
      let mapper = null;
      const cache = new Map(); // module URL -> parsed map (or null)
      const fetchText = (url) => fetch(url).then((r) => (r.ok ? r.text() : ""));
      return (body) => {
        if (!body.stack && !body.caller) return post(body);
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return post(body);
        let done = false;
        const go = (b) => { if (!done) { done = true; post(b); } };
        setTimeout(() => go(body), DEV_MAP_TIMEOUT_MS);
        (mapper ||= import("./devSourceMap.js"))
          .then(async ({ mapStack }) => {
            const [s, c] = await Promise.all([mapStack(body.stack, fetchText, cache), mapStack(body.caller, fetchText, cache)]);
            if (!s.mapped && !c.mapped) return go(body);
            go({ ...body, ...(body.stack ? { stack: s.stack } : {}), ...(body.caller ? { caller: c.stack } : {}), sourcemap: "dev" });
          })
          .catch(() => go(body));
      };
    })()
  : null;
const send = (body) => (devSend ? devSend(body) : post(body));

/** A window closed with repeats of a report that were counted, not sent (G10). */
function flushRepeats(msg) {
  try {
    const e = recent.get(msg);
    if (!e) return;
    e.timer = null;
    if (e.suppressed > 0 && e.last) {
      const repeated = e.suppressed;
      e.suppressed = 0;
      send(bodyOf({ ...e.last, repeated }));
    }
  } catch { /* never throws */ }
}

/** Post one error. */
export function reportClientError(input = {}) {
  try {
    // §7.7 / §7.1 (updated 19 Nov) — circumstances first, then failed page loads.
    const first = String(input.message || "");
    if (!first || closing) return;
    if (input.errorType === "AbortError" || CANCELLED.test(first)) return;
    if (!input._checked && (input.kind === "chunk" || CHUNK_FAILURE.test(first))) {
      const c = chunkReport(input);
      if (c) reportClientError(c);
      return;
    }
    if (!input._checked && NETWORK_FAILURE.test(first)) {
      if (isOffline()) return; // the user's internet, not a bug
      // Online now — but the connection may be dropping: look again before sending.
      setTimeout(() => { if (!isOffline() && !closing) reportClientError({ ...input, _checked: true }); }, ONLINE_RECHECK_MS);
      return;
    }
    const { message, errorType, stack, kind, componentStack, level = "error", filename, route, caller, page, file } = input;
    const msg = String(message || "").slice(0, 2000);
    if (!msg || isNoise(msg, stack, filename)) return;
    const now = Date.now();
    const report = { message: msg, errorType, stack, kind, componentStack, level, route, caller, page, file };
    const e = recent.get(msg);
    if (e && now - e.at < DEDUPE_MS) {
      // The same report again: counted, and sent as `repeated` when the window
      // closes (G10). The same message from ANOTHER capture path (React
      // re-throwing a render error the boundary already reported) is dropped,
      // exactly as in 1.1.0.
      if (e.kind === kind) {
        e.suppressed += 1;
        e.last = report;
        if (!e.timer) e.timer = setTimeout(() => flushRepeats(msg), Math.max(0, DEDUPE_MS - (now - e.at)));
      }
      return;
    }
    if (now - minuteStart >= 60_000) { minuteStart = now; inMinute = 0; }
    if (inMinute >= PER_MINUTE) return;
    inMinute += 1;
    if (e?.timer) { clearTimeout(e.timer); flushRepeats(msg); }
    recent.set(msg, { at: now, kind, suppressed: 0, last: null, timer: null });
    if (recent.size > 200) for (const [k, t] of recent) if (now - t.at > DEDUPE_MS && !t.timer) recent.delete(k);

    send(bodyOf(report));
  } catch {
    /* never throws */
  }
}

/* ── console capture (error-hub-integration@1.2.0) ───────────────────────── */

// Development noise: React dev warnings, DevTools hints, Vite / HMR lines
// ("[vite]", "[hmr]", "[HMR]"), React Router's "Future Flag" upgrade notices,
// and React's own log of a render error the boundary reports anyway.
const CONSOLE_NOISE = /^(Warning:|Download the React DevTools|\[vite\]|\[hmr\]|⚠️ React Router Future Flag Warning|The above error occurred|Consider adding an error boundary)/i;

function safeJson(v) {
  try { return JSON.stringify(v); } catch { return String(v); }
}

let consoleInstalled = false;
/** console.error → `warning`, console.warn → `info`. The console output itself is unchanged. */
export function installConsoleCapture(target = console) {
  if (consoleInstalled) return;
  consoleInstalled = true;
  let inside = false;
  for (const method of ["error", "warn"]) {
    const original = target[method];
    target[method] = function errorHubConsole(...args) {
      const out = original.apply(this === undefined ? target : this, args); // existing behaviour first
      if (inside || !config.console) return out;
      inside = true;
      try {
        const err = args.find((a) => a instanceof Error);
        const message = args.map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : safeJson(a))).join(" ").trim();
        if (message && !CONSOLE_NOISE.test(message)) {
          addCrumb("console", message.slice(0, 200), method === "error" ? "error" : "warning"); // (20 Nov) breadcrumb
          reportClientError({ level: method === "error" ? "warning" : "info", kind: `console.${method}`, message, errorType: err?.name, stack: err?.stack });
        }
      } catch { /* never throws */ } finally { inside = false; }
      return out;
    };
  }
}

/** The switches set on the Connection tab. Until they arrive, everything is on. */
function loadConfig() {
  try {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", `${ENDPOINT}/config`, true);
    xhr.onload = () => {
      try {
        if (xhr.status !== 200) return;
        const c = JSON.parse(xhr.responseText || "{}");
        config = { ...config, ...c };
        setErrorHubHttpConfig({ browserApi: c.browserApi !== false, slowRequests: c.slowRequests !== false, slowRequestSeconds: c.slowRequestSeconds });
      } catch { /* keep the defaults */ }
    };
    xhr.onerror = () => {};
    xhr.send();
  } catch { /* never throws */ }
}

let installed = false;
/** Window listeners. Observe only — default browser handling is unchanged. */
export function installErrorHubCapture() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  installBreadcrumbRecorders(); // error-hub-integration@1.2.0 (20 Nov) — page changes + clicks
  window.addEventListener("error", (e) => {
    try {
      // Resource load failures (img/script) fire `error` with no message/error.
      if (!e.error && !e.message) return;
      const err = e.error;
      const report = {
        kind: "onerror",
        message: err?.message || e.message,
        errorType: err?.name,
        stack: err?.stack || (e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : undefined),
        filename: e.filename,
      };
      // Deferred: in development React re-throws a render error to `window`
      // BEFORE the boundary's componentDidCatch runs. Waiting a moment lets the
      // boundary's report (with the component stack) go first; this one is
      // then dropped as a duplicate of the same message.
      setTimeout(() => reportClientError(report), 100);
    } catch { /* never throws */ }
  });
  window.addEventListener("unhandledrejection", (e) => {
    try {
      const r = e.reason;
      const call = callOf(r); // error-hub-integration@1.2.0 — the page that started a failed API call
      reportClientError({
        kind: "unhandledrejection",
        message: r instanceof Error ? r.message : typeof r === "string" ? r : (() => { try { return JSON.stringify(r); } catch { return String(r); } })(),
        errorType: r instanceof Error ? r.name : "UnhandledRejection",
        stack: r instanceof Error ? r.stack : undefined,
        caller: call?.caller,
        route: call?.path,
      });
    } catch { /* never throws */ }
  });

  // error-hub-integration@1.2.0
  try {
    setErrorHubReporter(reportClientError);
    loadConfig();
    installConsoleCapture();
    flushQueue();
    window.addEventListener("online", () => flushQueue());
    window.addEventListener("pagehide", () => { closing = true; flushQueue({ beacon: true }); });
    // §7.7 / §7.1 (updated 19 Nov) — failures while the page closes are not bugs;
    // a page restored from the back/forward cache is open again.
    // (A download link also fires beforeunload while the page stays open, so the
    // flag clears itself if the page is still here 3 s later.)
    window.addEventListener("beforeunload", () => { closing = true; setTimeout(() => { closing = false; }, 3000); });
    window.addEventListener("pageshow", () => { closing = false; });
    // Vite: a lazy page whose code file is gone after a deploy (observe only —
    // the app's own handling is unchanged).
    window.addEventListener("vite:preloadError", (e) => {
      try { reportClientError({ kind: "chunk", message: e?.payload?.message || "Failed to fetch dynamically imported module", errorType: e?.payload?.name }); } catch { /* never throws */ }
    });
  } catch { /* never throws */ }
}

/**
 * Root error boundary. Before it existed, a render error unmounted the whole
 * app and left an empty page; it renders exactly that — nothing — so what the
 * user sees is unchanged. The only addition is the report.
 */
export class ErrorHubBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error, info) {
    reportClientError({
      kind: "react",
      message: error?.message || String(error),
      errorType: error?.name,
      stack: error?.stack,
      componentStack: info?.componentStack,
    });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
