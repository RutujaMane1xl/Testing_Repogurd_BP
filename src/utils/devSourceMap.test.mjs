// error-hub-integration@1.2.0 (source maps, phase 1) — dev stack mapping.
//   node --test src/utils/devSourceMap.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMappings, inlineMapOf, originalPosition, mapStack } from "./devSourceMap.js";

// A tiny map: generated line 3 col 0 → source line 1 col 4; generated line 3 col 10 → source line 2 col 0 (name "boom").
// Segments are VLQ deltas: "AAAI" = [0,0,0,+4]; "UACJA" = [+10,0,+1,-4,0].
const MAP = { version: 3, sources: ["Page.jsx"], names: ["boom"], mappings: ";;AAAI,UACJA" };
const module = (map) => `code();\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}`;

test("decodeMappings: VLQ segments with running deltas", () => {
  const d = decodeMappings(MAP.mappings);
  assert.deepEqual(d[0], []);
  assert.deepEqual(d[2], [[0, 0, 0, 4], [10, 0, 1, 0, 0]]);
});

test("decodeMappings: garbage never throws", () => {
  assert.doesNotThrow(() => decodeMappings("!!!;@@"));
  assert.deepEqual(decodeMappings(""), [[]]);
});

test("inlineMapOf: reads Vite's inline map; anything else → null", () => {
  assert.equal(inlineMapOf(module(MAP)).sources[0], "Page.jsx");
  assert.equal(inlineMapOf("code(); // no map"), null);
  assert.equal(inlineMapOf("//# sourceMappingURL=data:application/json;base64,bm90IGpzb24="), null); // "not json"
  assert.equal(inlineMapOf(module({ version: 2, mappings: "" })), null);
});

test("originalPosition: picks the segment at or before the column (stack columns are 1-based)", () => {
  const d = decodeMappings(MAP.mappings);
  assert.deepEqual(originalPosition(MAP, d, 3, 1), { source: "Page.jsx", line: 1, column: 5, name: undefined });
  assert.deepEqual(originalPosition(MAP, d, 3, 15), { source: "Page.jsx", line: 2, column: 1, name: "boom" });
  assert.equal(originalPosition(MAP, d, 99, 1), null);
});

test("mapStack: app frames rewritten to the real file, library frames untouched", async () => {
  const fetched = [];
  const fetchText = async (url) => { fetched.push(url); return module(MAP); };
  const stack = [
    "TypeError: x",
    "    at Page (http://localhost:5180/src/pages/Page.jsx?t=17:3:15)",
    "    at renderWithHooks (http://localhost:5180/node_modules/.vite/deps/chunk-AB.js?v=1:11:2)",
  ].join("\n");
  const r = await mapStack(stack, fetchText);
  assert.equal(r.mapped, 1);
  assert.match(r.stack, /at Page \(http:\/\/localhost:5180\/src\/pages\/Page\.jsx:2:1\)/);
  assert.match(r.stack, /chunk-AB\.js\?v=1:11:2/);
  assert.deepEqual(fetched, ["http://localhost:5180/src/pages/Page.jsx?t=17"], "only the app module is fetched");
});

test("mapStack: a module fetched once per stack (cache), and failures keep the frame", async () => {
  let calls = 0;
  const cache = new Map();
  const ok = async () => { calls += 1; return module(MAP); };
  const s = "E\n    at a (http://h/src/a.jsx:3:1)\n    at b (http://h/src/a.jsx:3:12)";
  await mapStack(s, ok, cache);
  await mapStack(s, ok, cache);
  assert.equal(calls, 1);
  const r = await mapStack("E\n    at a (http://h/src/b.jsx:3:1)", async () => { throw new Error("offline"); });
  assert.equal(r.mapped, 0);
  assert.match(r.stack, /src\/b\.jsx:3:1/);
});

test("mapStack: no stack or no app frames → unchanged, nothing fetched", async () => {
  const never = async () => { throw new Error("should not fetch"); };
  assert.deepEqual(await mapStack(undefined, never), { stack: "", mapped: 0 });
  assert.equal((await mapStack("E\n    at x (https://cdn.example.com/lib.js:1:1)", never)).mapped, 0);
});
