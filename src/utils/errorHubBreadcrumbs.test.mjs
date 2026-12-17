// error-hub-integration@1.2.0 — browser breadcrumbs (§7.8, 20 Nov)
// Run: node --test src/utils/errorHubBreadcrumbs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCrumb, crumbs, crumbPath } from "./errorHubBreadcrumbs.js";

test("keeps the last 50 steps, oldest first, with cut fields", () => {
  for (let i = 0; i < 60; i++) addCrumb("ui.click", `Button ${i}`);
  const list = crumbs();
  assert.equal(list.length, 50);
  assert.equal(list[0].message, "Button 10");
  assert.equal(list[49].message, "Button 59");
  addCrumb("x".repeat(80), "y".repeat(400), "error", { status: 500 });
  const last = crumbs().at(-1);
  assert.equal(last.category.length, 40);
  assert.equal(last.message.length, 300);
  assert.equal(last.level, "error");
  assert.deepEqual(last.data, { status: 500 });
});

test("info is the default level and is left out; oversized data is dropped", () => {
  addCrumb("navigation", "/roles", "info", { big: "z".repeat(3000) });
  const last = crumbs().at(-1);
  assert.equal(last.level, undefined);
  assert.equal(last.data, undefined);
});

test("paths: no query string, ids as :id", () => {
  assert.equal(crumbPath("/projects/6650aa11bb22cc33dd44ee55?tab=logs"), "/projects/:id");
  assert.equal(crumbPath("/scans/42/findings#top"), "/scans/:id/findings");
});

test("crumbs() returns a copy", () => {
  const a = crumbs();
  a[0].message = "changed";
  assert.notEqual(crumbs()[0].message, "changed");
});
