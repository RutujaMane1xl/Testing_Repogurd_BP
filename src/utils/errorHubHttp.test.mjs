// error-hub-integration@1.2.0
// The frontend has no test framework, so this runs on Node's built-in runner
// (errorHubHttp.js has no imports and no React):
//   node --test src/utils/errorHubHttp.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window = { location: { pathname: "/platform" } };
const m = await import("./errorHubHttp.js");

const sent = [];
m.setErrorHubReporter((r) => sent.push(r));
m.setErrorHubHttpConfig({ browserApi: true, slowRequests: false });

test("routePattern replaces ids", () => {
  assert.equal(m.routePattern("/api/plans/64f0c0ffee0000000000abcd?x=1"), "/api/plans/:id");
});

test("network error: reported, and the SAME error is rethrown", async () => {
  sent.length = 0;
  const call = m.errorHubRequestStart("GET", "/roles?x=1");
  const e = new TypeError("Failed to fetch");
  await assert.rejects(Promise.reject(e).catch(m.errorHubNetworkFail(call)), (got) => got === e);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message, "Network error: GET /api/roles — Failed to fetch");
  assert.equal(sent[0].kind, "http");
  assert.match(sent[0].caller, /errorHubHttp\.test\.mjs/);
  assert.equal(m.callOf(e), call);
});

test("502/503/504 reported only when they did NOT come from our backend; never maintenance", () => {
  sent.length = 0;
  const call = m.errorHubRequestStart("GET", "/x");
  const proxy = Object.assign(new Error("Request failed (502)"), { status: 502, data: null });
  const ours = Object.assign(new Error("Permission catalogue service is unavailable."), { status: 502, data: { error: "Permission catalogue service is unavailable." } });
  const maint = Object.assign(new Error("Maintenance"), { status: 503, data: { maintenance: true } });
  const notFound = Object.assign(new Error("Not found."), { status: 404, data: null });
  for (const err of [proxy, ours, maint, notFound]) m.errorHubTagError(err, call);
  assert.deepEqual(sent.map((s) => s.message), ["HTTP 502 GET /api/x"]);
  // Nothing on the error object changed.
  assert.deepEqual(Object.keys(ours), ["status", "data"]);
});

test("switched off: nothing is reported", () => {
  sent.length = 0;
  m.setErrorHubHttpConfig({ browserApi: false });
  m.errorHubTagError(Object.assign(new Error("x"), { status: 504, data: null }), m.errorHubRequestStart("GET", "/x"));
  assert.equal(sent.length, 0);
  m.setErrorHubHttpConfig({ browserApi: true });
});

test("slow request: one warning after the threshold, cleared when the request ends", async () => {
  sent.length = 0;
  m.setErrorHubHttpConfig({ slowRequests: true, slowRequestSeconds: 0.05 });
  const slow = m.errorHubRequestStart("GET", "/visitor-logs/stats");
  const quick = m.errorHubRequestStart("GET", "/quick");
  m.errorHubRequestEnd(quick);
  await new Promise((r) => setTimeout(r, 120));
  m.errorHubRequestEnd(slow);
  assert.deepEqual(sent.map((s) => s.message), ["Request still running after 0.05s: GET /api/visitor-logs/stats"]);
});

test("helpers never throw on bad input", () => {
  assert.doesNotThrow(() => { m.errorHubRequestEnd(null); m.errorHubTagError(null, null); m.callOf(5); });
});
