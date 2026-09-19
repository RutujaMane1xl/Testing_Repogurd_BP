import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { API_BASE, tokenStore, orgStore, impersonateStore } from "../api.js";
import { useAuth } from "../auth.jsx";

// Page Performance — measures every page the signed-in user opens and reports
// it to POST /api/page-performance/track (stored under the user's organisation).
//
// What is measured, per route change (and for the first, full load):
//   • loadMs      route change → the page's API calls settled and the next paint
//   • apis[]      every /api call the page made: duration, wait, bytes, status,
//                 and the API's own time / database time from the X-RG-* headers
//   • ttfb / DOMContentLoaded / FCP / LCP (full loads), CLS and INP (session)
// How: the page's fetches are observed through a wrapper around window.fetch
// that only records timings and passes everything through untouched; timings
// come from the Performance API. Reports are batched and sent in the
// background (keepalive) and never block a page. A report is kept until the
// server has accepted it: a failed send (backend restarting, network gone,
// token being refreshed) is retried with a backoff, and whatever is still
// unsent when the tab closes is kept in localStorage for the same user's
// next visit — each report carries its own time, so a late one is stored at
// the moment it happened. No query strings, form values or personal data are
// ever sent; the server hashes the user per day.
const TRACK_PATH = "/page-performance/track";
const IDLE_MS = 500; // no API call in flight for this long → the page has settled
const MAX_WAIT_MS = 20000; // a page is reported at the latest after this
const FLUSH_MS = 3000;
const MAX_APIS = 40;
const RETRY_MS = [5000, 15000, 45000, 120000, 300000]; // backoff after a failed send
const STORE_KEY = "rg_pageperf_queue"; // + ":<user id>" — unsent reports, kept for that user's next visit
const STORE_MAX = 200; // reports kept at most
const STORE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // older ones are dropped (the server would not date them anyway)

let installed = false;
let pending = null; // the page being measured
let firstRoute = true;
const queue = [];
let flushTimer = null;
let retryTimer = null;
let retries = 0; // failed sends in a row
let userId = ""; // whose reports these are (the persisted queue is per user)
let sendFetch = null; // the original fetch, for our own report
const vitals = { fcp: null, lcp: null, cls: 0, inp: null };

const now = () => performance.now();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const pathOf = (url) => { try { return new URL(url, window.location.origin).pathname; } catch { return String(url || "").split("?")[0]; } };

function sessionId() {
  try {
    const KEY = "awt_visit_sid"; // the visitor tracker's per-tab id — one session across both
    let id = sessionStorage.getItem(KEY);
    if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem(KEY, id); }
    return id;
  } catch { return ""; }
}

function install(uid) {
  const id = uid ? String(uid) : "";
  if (installed && id !== userId) { persist(); queue.length = 0; userId = id; restore(); return; } // another user signed in in this tab: their reports stay theirs
  userId = id;
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  restore();
  const orig = window.fetch.bind(window);
  sendFetch = orig;
  window.fetch = function trackedFetch(input, init) {
    const p = orig(input, init);
    try {
      const url = typeof input === "string" ? input : input?.url || "";
      const page = pending;
      if (!page || !url.includes("/api/") || url.includes(TRACK_PATH) || page.apis.length >= MAX_APIS) return p;
      const rec = { method: String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase(), path: pathOf(url), url, start: now(), end: null, status: 0, serverMs: 0, dbMs: 0, dbOps: 0, dbTop: "" };
      page.apis.push(rec);
      page.inflight++;
      p.then((res) => {
        rec.end = now(); rec.status = res.status;
        try {
          rec.serverMs = num(res.headers.get("x-rg-server-ms")); rec.dbMs = num(res.headers.get("x-rg-db-ms"));
          rec.dbOps = num(res.headers.get("x-rg-db-ops")); rec.dbTop = res.headers.get("x-rg-db-top") || "";
        } catch { /* headers are optional */ }
      }, () => { rec.end = now(); rec.status = 0; }).finally(() => { page.inflight--; touch(page); }).catch(() => {});
    } catch { /* measuring must never break a request */ }
    return p;
  };
  try { performance.setResourceTimingBufferSize(1000); } catch { /* optional */ }
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") vitals.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) vitals.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) vitals.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) vitals.inp = Math.max(vitals.inp || 0, e.duration); }).observe({ type: "event", buffered: true, durationThreshold: 40 });
  } catch { /* an older browser: the load timings still work */ }
  window.addEventListener("pagehide", () => { finalize(true); flush(true); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { finalize(true); flush(true); } });
  window.addEventListener("online", () => { retries = 0; flush(false); }); // the network is back: try again now
}

// ── keeping reports until they are accepted ──────────────────────────────
const storeKey = () => `${STORE_KEY}:${userId}`;
function persist() {
  try {
    if (!userId) return;
    if (!queue.length) { localStorage.removeItem(storeKey()); return; }
    const cutoff = Date.now() - STORE_MAX_AGE_MS;
    const events = queue.filter((e) => e.at >= cutoff).slice(-STORE_MAX);
    localStorage.setItem(storeKey(), JSON.stringify({ uid: userId, events }));
  } catch { /* storage unavailable: the reports stay in memory only */ }
}
function restore() {
  try {
    if (!userId) return;
    const raw = localStorage.getItem(storeKey());
    if (!raw) return;
    localStorage.removeItem(storeKey());
    const saved = JSON.parse(raw);
    if (!saved || saved.uid !== userId || !Array.isArray(saved.events)) return; // only this user's own reports are sent
    const cutoff = Date.now() - STORE_MAX_AGE_MS;
    for (const e of saved.events) if (e && typeof e === "object" && e.at >= cutoff) queue.push(e);
    if (queue.length && !flushTimer) flushTimer = setTimeout(() => flush(false), FLUSH_MS);
  } catch { /* nothing to restore */ }
}
function scheduleRetry() {
  persist();
  if (retryTimer) return;
  const wait = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
  retries++;
  retryTimer = setTimeout(() => { retryTimer = null; flush(false); }, wait);
}

function touch(page) {
  if (page !== pending) return;
  clearTimeout(page.idle);
  if (page.inflight === 0) {
    requestAnimationFrame(() => { if (page === pending) page.paintAt = now(); });
    page.idle = setTimeout(() => finalize(false), IDLE_MS);
  }
}

// The first route is a full page load only when the document has just
// loaded. After a sign-in the app has been open for a while (the login form)
// and the first route is an in-app navigation, measured from now — otherwise
// the time spent typing a password would count as the Dashboard's load time.
function firstIsFullLoad() {
  try {
    const nav = performance.getEntriesByType("navigation")[0];
    const loadedAt = nav?.loadEventEnd || 0;
    return now() - loadedAt < 2000;
  } catch { return false; }
}

function routeChanged(pathname, search) {
  finalize(true);
  const q = new URLSearchParams(search || "");
  const scope = q.get("repository") ? `r:${q.get("repository")}` : q.get("project") ? `p:${q.get("project")}` : "";
  const full = firstRoute && firstIsFullLoad();
  const page = { path: pathname, scope, kind: full ? "load" : "nav", start: full ? 0 : now(), apis: [], inflight: 0, painted: null, paintAt: null, idle: null, max: null };
  firstRoute = false;
  pending = page;
  requestAnimationFrame(() => { if (page === pending) page.painted = now(); });
  page.idle = setTimeout(() => finalize(false), IDLE_MS);
  page.max = setTimeout(() => finalize(true), MAX_WAIT_MS);
}

function resourceFor(rec) {
  try {
    const entries = performance.getEntriesByType("resource");
    let best = null;
    for (const e of entries) {
      if (e.initiatorType !== "fetch" && e.initiatorType !== "xmlhttprequest") continue;
      if (!e.name.includes(rec.path)) continue;
      const d = Math.abs(e.startTime - rec.start);
      if (d < 60 && (!best || d < Math.abs(best.startTime - rec.start))) best = e;
    }
    return best;
  } catch { return null; }
}

function finalize(force) {
  const page = pending;
  if (!page) return;
  if (!force && page.inflight > 0) return;
  pending = null;
  clearTimeout(page.idle); clearTimeout(page.max);
  try {
    const done = page.apis.filter((a) => a.end != null);
    const lastEnd = done.length ? Math.max(...done.map((a) => a.end)) : null;
    const firstStart = page.apis.length ? Math.min(...page.apis.map((a) => a.start)) : null;
    const end = page.paintAt && lastEnd && page.paintAt >= lastEnd ? page.paintAt : lastEnd || page.painted || now();
    const loadMs = Math.max(0, end - page.start);
    const nav = page.kind === "load" ? performance.getEntriesByType("navigation")[0] : null;
    const event = {
      at: Date.now(), // when the page settled — a late delivery keeps this time
      path: page.path, scope: page.scope, kind: page.kind, loadMs,
      ttfbMs: nav ? Math.max(0, nav.responseStart - nav.requestStart) : null,
      dclMs: nav ? nav.domContentLoadedEventEnd : null,
      fcpMs: page.kind === "load" ? vitals.fcp : null,
      lcpMs: page.kind === "load" ? vitals.lcp : null,
      cls: Math.round(vitals.cls * 1000) / 1000,
      inpMs: vitals.inp,
      renderMs: lastEnd ? Math.max(0, end - lastEnd) : Math.max(0, (page.painted || page.start) - page.start),
      apiWallMs: lastEnd && firstStart != null ? Math.max(0, lastEnd - firstStart) : 0,
      apis: page.apis.map((a) => {
        const r = resourceFor(a);
        return { method: a.method, path: a.path, status: a.status, ms: Math.max(0, (a.end ?? now()) - a.start), waitMs: r ? Math.max(0, r.responseStart - r.requestStart) : 0, bytes: r ? r.encodedBodySize || r.transferSize || 0 : 0, serverMs: a.serverMs, dbMs: a.dbMs, dbOps: a.dbOps, dbTop: a.dbTop };
      }),
      sessionId: sessionId(),
      connection: (navigator.connection && navigator.connection.effectiveType) || "",
    };
    queue.push(event);
    try { performance.clearResourceTimings(); } catch { /* optional */ }
    if (queue.length >= 10) flush(false);
    else if (!flushTimer) flushTimer = setTimeout(() => flush(false), FLUSH_MS);
  } catch { /* a report is never worth an error */ }
}

function flush(urgent) {
  clearTimeout(flushTimer); flushTimer = null;
  if (!queue.length) return;
  try {
    const token = tokenStore.get();
    if (!token) { persist(); return; } // signed out (or the token being refreshed): kept for the same user's next session
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const org = orgStore.get();
    if (org) headers["x-org-id"] = org;
    if (impersonateStore.get()) headers["x-impersonate"] = "1";
    const events = queue.splice(0, 20); // in flight: back to the front of the queue if the send fails
    persist(); // what is left behind survives a tab close; a keepalive send is delivered even after unload
    (sendFetch || window.fetch)(`${API_BASE}${TRACK_PATH}`, { method: "POST", headers, body: JSON.stringify({ events }), keepalive: !!urgent })
      .then((res) => {
        const rejected = res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 408 && res.status !== 429; // a bad payload: not worth keeping
        if (res.ok || rejected) { retries = 0; persist(); if (queue.length && !flushTimer) flushTimer = setTimeout(() => flush(false), FLUSH_MS); }
        else { queue.unshift(...events); scheduleRetry(); }
      })
      .catch(() => { queue.unshift(...events); scheduleRetry(); }); // network error / backend restarting
  } catch { /* measuring must never break the page */ }
}

/**
 * Mount once inside the authenticated layout: measures every page the user
 * opens. A page is a pathname, as in the visitor log — a change of query
 * string alone (a tab, a filter, a sort) is the same visit, not a new one; the
 * query is only read for the page's selected scope.
 */
export function usePagePerfTracker() {
  const location = useLocation();
  const { user } = useAuth();
  const last = useRef("");
  useEffect(() => {
    if (!user) return;
    if (last.current === location.pathname) return; // StrictMode / duplicate fires for the same page
    last.current = location.pathname;
    try { install(user._id || user.id); routeChanged(location.pathname, location.search); } catch { /* never affects the page */ }
  }, [location.pathname, user]); // eslint-disable-line react-hooks/exhaustive-deps
}
