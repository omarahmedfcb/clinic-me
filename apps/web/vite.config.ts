import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * In development the SPA is on its own port and the API on 3000, so a bare fetch("/api/...") would
 * 404 against Vite. This makes the two same-origin, which is also how they are deployed -- Caddy
 * serves the SPA and proxies /api under one hostname (docker/Caddyfile). Without it, development
 * would need CORS and cross-site cookie handling that production does not, and the refresh cookie
 * would behave differently in the two environments.
 */
/**
 * The target is overridable so a *review* stack can run beside a development one. `CLAUDE.md`
 * forbids driving a browser against the founder's dev database, which means the review API needs
 * its own port -- and on 2026-08-31 a hardcoded 3000 silently sent a review session at a
 * long-running dev API instead, because the port answered and the proxy could not be told
 * otherwise. Defaults to 3000, so nothing changes for anyone not setting it.
 */
// Declared locally rather than pulling in @types/node: this file is the only place in apps/web
// that touches `process`, and it runs in Node by definition. Adding a dependency for one global
// would be the larger change.
declare const process: { env: Record<string, string | undefined> };

const API_TARGET = process.env["VITE_API_TARGET"] ?? "http://localhost:3000";

const API_PROXY = {
  "/api": {
    target: API_TARGET,
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, open: true, proxy: API_PROXY },

  /**
   * `npm run preview` serves the production build with no HMR. It needs the same proxy, or a
   * reviewer looking at the built app gets a working page whose login button 404s -- which looks
   * like a broken screen rather than a missing proxy.
   */
  preview: { port: 4173, proxy: API_PROXY },
});
