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
const API_PROXY = {
  "/api": {
    target: "http://localhost:3000",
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
