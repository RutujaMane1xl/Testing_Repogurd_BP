import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Load .env / .env.<mode> files (empty prefix = include non-VITE_ vars too).
  const env = loadEnv(mode, process.cwd(), "");

  // Dev server only — where it forwards "/api" and which port it runs on.
  // Configured in .env so you never edit this file to change the backend host.
  const proxyTarget = env.VITE_DEV_PROXY_TARGET || "http://localhost:4000";
  const port = Number(env.VITE_DEV_PORT) || 5173;

  return {
    plugins: [react()],
    server: {
      port,
      proxy: {
        // Proxy API calls to the Express backend during development.
        "/api": proxyTarget,
      },
    },
  };
});
