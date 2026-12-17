// Tiny fetch wrapper that injects the JWT + active-org header, and parses
// JSON/errors uniformly.
import { errorHubRequestStart, errorHubRequestEnd, errorHubNetworkFail, errorHubTagError } from "./utils/errorHubHttp.js"; // error-hub-integration@1.2.0
const TOKEN_KEY = "awt_token";
const ORG_KEY = "awt_org";
const IMPERSONATE_KEY = "awt_impersonate";

// The active organization id. Sent as `x-org-id` so the backend scopes every
// request to this tenant. Switching orgs = orgStore.set(id) + re-fetch /auth/me.
export const orgStore = {
  get: () => localStorage.getItem(ORG_KEY) || "",
  set: (id) => (id ? localStorage.setItem(ORG_KEY, id) : localStorage.removeItem(ORG_KEY)),
  clear: () => localStorage.removeItem(ORG_KEY),
};

// When a super admin "impersonates" an organization, this holds that org id. It
// makes the request read-only and locked to that single org (x-impersonate: 1).
export const impersonateStore = {
  get: () => localStorage.getItem(IMPERSONATE_KEY) || "",
  set: (id) => (id ? localStorage.setItem(IMPERSONATE_KEY, id) : localStorage.removeItem(IMPERSONATE_KEY)),
  clear: () => localStorage.removeItem(IMPERSONATE_KEY),
};

// API base URL — chosen by the VITE_APP_ENV flag in .env:
//   development -> VITE_DEV_API_URL  (dev: "/api", proxied to the backend)
//   production  -> VITE_PROD_API_URL (e.g. https://api.example.com/api)
const APP_ENV = import.meta.env.VITE_APP_ENV || "development";
// Exported because OAuth needs a real full-page navigation to the API (the
// browser must leave the SPA and land on Google), not an in-app fetch.
export const API_BASE =
  (APP_ENV === "production"
    ? import.meta.env.VITE_PROD_API_URL
    : import.meta.env.VITE_DEV_API_URL) || "/api";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request(method, path, body) {
  const ehCall = errorHubRequestStart(method, path); // error-hub-integration@1.2.0
  const headers = { "Content-Type": "application/json" };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  const org = orgStore.get();
  if (org) headers["x-org-id"] = org;
  if (impersonateStore.get()) headers["x-impersonate"] = "1";

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(errorHubNetworkFail(ehCall)); // error-hub-integration@1.2.0 — reports, then rejects with the same error
  errorHubRequestEnd(ehCall, res.status); // error-hub-integration@1.2.0 (status: breadcrumb, 20 Nov)

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!res.ok) {
    // A 401 on an authenticated request means the session is no longer valid
    // (token expired, password changed, or the member was disabled/removed).
    // Clear it and send them to the login screen. Login itself has no token yet,
    // so its "invalid credentials" 401 is left for the login form to handle.
    if (res.status === 401 && tokenStore.get()) {
      tokenStore.clear();
      orgStore.clear();
      impersonateStore.clear();
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }
    // Platform maintenance turned on mid-session (non-super users only — super
    // admins never receive this). End the session and show the maintenance screen.
    if (res.status === 503 && data?.maintenance && tokenStore.get()) {
      tokenStore.clear();
      orgStore.clear();
      impersonateStore.clear();
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }
    const message = data?.error || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    errorHubTagError(err, ehCall); // error-hub-integration@1.2.0
    throw err;
  }
  return data;
}

export const api = {
  get: (p) => request("GET", p),
  post: (p, b) => request("POST", p, b),
  put: (p, b) => request("PUT", p, b),
  patch: (p, b) => request("PATCH", p, b),
  del: (p) => request("DELETE", p),
};

// Download a file from an authenticated endpoint (sends the JWT + org headers,
// then triggers a browser download of the returned blob).
/**
 * The filename a `Content-Disposition` header asks for, or "" if it has none.
 *
 * Handles both forms: the plain `filename="x.csv"` and RFC 5987's
 * `filename*=UTF-8''x.csv`, which wins when both are present because it is the
 * one that can carry non-ASCII. Any directory part is dropped — a filename is
 * never allowed to steer where the browser writes.
 */
function filenameFromDisposition(header) {
  if (!header) return "";
  const star = /filename\*\s*=\s*[^']*''([^;]+)/i.exec(header);
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(header);
  let name = star ? star[1] : plain ? plain[1] || plain[2] : "";
  try {
    if (star) name = decodeURIComponent(name);
  } catch { /* malformed encoding — fall through with the raw value */ }
  return name.trim().replace(/^.*[\\/]/, "");
}

export async function downloadFile(path, filename) {
  const headers = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  const org = orgStore.get();
  if (org) headers["x-org-id"] = org;
  if (impersonateStore.get()) headers["x-impersonate"] = "1";
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  // The server names its own downloads — including the date-and-time stamp that
  // stops repeat exports colliding. `filename` is only the fallback for a route
  // that sends no Content-Disposition. (Readable cross-origin because the API
  // lists this header in the CORS `exposedHeaders`.)
  a.download = filenameFromDisposition(res.headers.get("content-disposition")) || filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Build a `?a=1&b=2` query string, skipping empty/null/undefined values.
export function qs(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.append(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
