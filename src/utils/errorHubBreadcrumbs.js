// error-hub-integration@1.2.0 — breadcrumbs, browser (§2.8, §7.8 — 20 Nov)
//
// The last 50 steps in this tab — page changes, clicks, API calls, console
// lines — attached to every report as `breadcrumbs`, oldest first, so a
// developer can see how the user got to the error.
//
// Recording never throws, never blocks and never changes what the app does.
// It never records passwords, tokens, form-field contents, query strings or
// request/response bodies: a click records only the visible label of the
// button or link (or its aria-label), never an input's value.

const MAX = 50;
const buf = [];

const cut = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** A path without its query string / hash, ids replaced by :id. */
export function crumbPath(p) {
  return String(p || "/")
    .split(/[?#]/)[0]
    .replace(/\/[0-9a-f]{24}(?=\/|$)/gi, "/:id")
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, "/:id")
    .replace(/\/\d+(?=\/|$)/g, "/:id") || "/";
}

/** Record one step. `level`: debug | info | warning | error. Never throws. */
export function addCrumb(category, message, level, data) {
  try {
    const c = { at: new Date().toISOString(), category: cut(category, 40), message: cut(message, 300) };
    if (level && level !== "info") c.level = level;
    if (data && typeof data === "object") {
      const json = JSON.stringify(data);
      if (json && json.length <= 2048) c.data = data;
    }
    buf.push(c);
    if (buf.length > MAX) buf.splice(0, buf.length - MAX);
  } catch { /* never throws */ }
}

/** A copy of the current steps, oldest first (≤ 50). */
export function crumbs() {
  try { return buf.slice(-MAX).map((c) => ({ ...c })); } catch { return []; }
}

/** The visible label of a clicked control — never an input's value. */
function labelOf(target) {
  const el = target && target.closest ? target.closest("button, a, [role='button'], [role='menuitem'], [role='tab'], summary, label") : null;
  if (!el) return "";
  if (el.matches("input, textarea, select")) return "";
  const aria = el.getAttribute("aria-label") || el.getAttribute("title");
  const text = aria || el.textContent || "";
  return cut(text, 60);
}

let installed = false;
/** Page changes and clicks. Called once from installErrorHubCapture(). */
export function installBreadcrumbRecorders() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  try {
    let last = "";
    const nav = () => {
      try {
        const p = crumbPath(window.location.pathname);
        if (p !== last) { last = p; addCrumb("navigation", p); }
      } catch { /* never throws */ }
    };
    nav();
    for (const m of ["pushState", "replaceState"]) {
      const original = window.history[m];
      if (typeof original !== "function") continue;
      window.history[m] = function (...args) {
        const r = original.apply(this, args); // existing behaviour first, always
        nav();
        return r;
      };
    }
    window.addEventListener("popstate", nav);
    document.addEventListener("click", (e) => {
      try {
        const label = labelOf(e.target);
        if (label) addCrumb("ui.click", label);
      } catch { /* never throws */ }
    }, true);
  } catch { /* never throws */ }
}
