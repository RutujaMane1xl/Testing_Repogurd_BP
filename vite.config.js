import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import path from "node:path";

// error-hub-integration@1.2.0 (source maps, phase 0) — this build's release,
// baked into the bundle so every browser report says which build it came from
// (frontend and backend are deployed separately). VITE_RELEASE (CI / the Docker
// build arg) wins; else the commit of this Frontend repository; else "".
function buildRelease(env) {
  const ok = (v) => /^[\w.+-]{1,64}$/.test(String(v || "").trim());
  if (ok(env.VITE_RELEASE)) return env.VITE_RELEASE.trim();
  try {
    const git = (...args) => execFileSync("git", args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).toString().trim();
    // Only a repository that is this project (Frontend, or the folder holding it) — not one that merely encloses it.
    const rel = path.relative(path.dirname(process.cwd()), path.resolve(git("rev-parse", "--show-toplevel")));
    if (rel.startsWith("..") || path.isAbsolute(rel)) return "";
    const sha = git("rev-parse", "--short", "HEAD");
    return ok(sha) ? sha : "";
  } catch {
    return "";
  }
}

// error-hub-integration@1.2.0 (source maps, phase 2) — writes the release baked
// into this build to dist/.errorhub-release, so the upload script sends the maps
// under EXACTLY the release the browser reports. Build only.
function errorHubRelease(release) {
  return {
    name: "error-hub-release",
    apply: "build",
    generateBundle() { this.emitFile({ type: "asset", fileName: ".errorhub-release", source: release }); },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load .env / .env.<mode> files (empty prefix = include non-VITE_ vars too).
  const env = loadEnv(mode, process.cwd(), "");

  // Dev server only — where it forwards "/api" and which port it runs on.
  // Configured in .env so you never edit this file to change the backend host.
  const proxyTarget = env.VITE_DEV_PROXY_TARGET || "http://localhost:4000";
  const port = Number(env.VITE_DEV_PORT) || 5173;

  const release = buildRelease(env);
  return {
    plugins: [react(), errorHubRelease(release)],
    define: { __APP_RELEASE__: JSON.stringify(release) }, // source maps, phase 0
    // error-hub-integration@1.2.0 (source maps, phase 2) — HIDDEN maps: written to
    // dist/ for scripts/upload-sourcemaps.mjs, but with no sourceMappingURL comment,
    // so browsers never ask for them. The upload script deletes them afterwards,
    // so they are never served.
    build: { sourcemap: "hidden" },
    server: {
      port,
      proxy: {
        // Proxy API calls to the Express backend during development.
        "/api": proxyTarget,
      },
      // Dev only: transform the app's entry and the heaviest pages as soon as
      // the server starts, so the first browser load after a (re)start does not
      // wait for hundreds of on-demand module transforms.
      warmup: { clientFiles: ["./src/main.jsx", "./src/App.jsx", "./src/components/Layout.jsx", "./src/pages/Dashboard.jsx", "./src/pages/PagePerformance.jsx", "./src/pages/pagePerformance/*.jsx"] },
    },
  };
});
