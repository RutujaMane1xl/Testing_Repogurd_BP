#!/usr/bin/env node
// error-hub-integration@1.2.0 (source maps, phase 2)
//
// Run right after `vite build` (CI / Dockerfile):
//   ERROR_HUB_API_KEY=… node scripts/upload-sourcemaps.mjs
//
// 1. Uploads every dist/**/*.js.map to Error Hub under the release this build
//    reports (dist/.errorhub-release, written by vite.config.js), so Error Hub
//    can turn production stack lines (assets/index-<hash>.js:1:48213) into the
//    real file and line.
// 2. ALWAYS deletes the .map files and the release marker from dist/ afterwards
//    — uploaded or not — so the source maps are never served to browsers.
//
// Settings (environment):
//   ERROR_HUB_API_KEY         the project's API key (a CI secret). Missing → nothing is
//                             uploaded (a warning), the build still succeeds.
//   ERROR_HUB_SOURCEMAP_URL   default: ERROR_HUB_ENDPOINT with /logs → /sourcemaps,
//                             else http://localhost:4000/api/ingest/sourcemaps
//   DIST_DIR                  default: dist
// Exit code 0 unless ERROR_HUB_SOURCEMAPS_STRICT=1 and an upload failed.
import fs from "node:fs";
import path from "node:path";

const DIST = path.resolve(process.env.DIST_DIR || "dist");
const KEY = (process.env.ERROR_HUB_API_KEY || "").trim();
const URL_ = process.env.ERROR_HUB_SOURCEMAP_URL
  || (process.env.ERROR_HUB_ENDPOINT ? process.env.ERROR_HUB_ENDPOINT.replace(/\/logs\/?$/, "/sourcemaps") : "http://localhost:4000/api/ingest/sourcemaps");
const STRICT = process.env.ERROR_HUB_SOURCEMAPS_STRICT === "1";
const MARKER = path.join(DIST, ".errorhub-release");

function mapsIn(dir) {
  const out = [];
  for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...mapsIn(p));
    else if (/\.m?js\.map$/.test(e.name)) out.push(p);
  }
  return out;
}

const maps = mapsIn(DIST);
const release = fs.existsSync(MARKER) ? fs.readFileSync(MARKER, "utf8").trim() : "";
let failed = 0, sent = 0;

if (!maps.length) {
  console.log("[sourcemaps] no .map files in dist/ — build with sourcemap: \"hidden\".");
} else if (!KEY) {
  console.warn("[sourcemaps] ERROR_HUB_API_KEY is not set — maps NOT uploaded (production browser errors will show bundle lines).");
} else if (!release) {
  console.warn("[sourcemaps] this build has no release (set VITE_RELEASE or build from a git checkout) — maps NOT uploaded.");
} else {
  for (const file of maps) {
    const js = path.relative(DIST, file).replace(/\\/g, "/").replace(/\.map$/, ""); // "assets/index-CNRLpsA8.js"
    try {
      const r = await fetch(URL_, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
        body: JSON.stringify({ release, file: js, map: JSON.parse(fs.readFileSync(file, "utf8")) }),
      });
      if (!r.ok) { failed += 1; console.warn(`[sourcemaps] ${js}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`); }
      else sent += 1;
    } catch (e) {
      failed += 1;
      console.warn(`[sourcemaps] ${js}: ${e.message}`);
    }
  }
  console.log(`[sourcemaps] release ${release}: ${sent} uploaded, ${failed} failed → ${URL_}`);
}

// Never serve them.
for (const f of maps) fs.rmSync(f, { force: true });
fs.rmSync(MARKER, { force: true });
if (maps.length) console.log(`[sourcemaps] removed ${maps.length} .map file(s) from ${path.relative(process.cwd(), DIST) || "dist"}.`);
process.exit(STRICT && failed ? 1 : 0);
