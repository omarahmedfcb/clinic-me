import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * HTTPS for the dev server, when — and only when — a local certificate has been generated.
 *
 * **This exists to make the app testable on a real iPhone, and the reason is a cookie rather than
 * anything about Safari.** `auth.controller.ts` sets the refresh cookie `httpOnly; Secure;
 * SameSite=Strict`, with `secure: true` hardcoded. Safari will not store a `Secure` cookie
 * delivered over plain `http://192.168.x.x`, so over the LAN a login *appears* to succeed, the app
 * runs for the fifteen minutes of the access token's life, and the first page reload logs the
 * reviewer out — which presents as "Safari doesn't keep me logged in" rather than as a cookie flag.
 * Serving dev over HTTPS makes the origin secure and the cookie is stored normally.
 *
 * **Vite has no `--https` flag.** It was removed in Vite 5; there is no `--experimental-https`
 * either, and `vite --help` on 8.2.2 lists only `--host`. HTTPS is configured here or not at all.
 *
 * No new dependency: the certificate is generated with the OpenSSL that ships with Git for Windows.
 * `@vitejs/plugin-basic-ssl` would do the same job and adds a package for it.
 *
 * Absent certificates this is a no-op and `npm run dev` is unchanged, so nobody who does not want
 * HTTPS has to opt out of it.
 */
const CERT_DIR = fileURLToPath(new URL("./.certs/", import.meta.url));
const KEY_PATH = `${CERT_DIR}dev-key.pem`;
const CERT_PATH = `${CERT_DIR}dev-cert.pem`;

const httpsOptions =
  existsSync(KEY_PATH) && existsSync(CERT_PATH)
    ? { key: readFileSync(KEY_PATH, "utf8"), cert: readFileSync(CERT_PATH, "utf8") }
    : undefined;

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
  server: {
    port: 5173,
    // Not opened automatically when serving over HTTPS: the browser lands on a certificate warning
    // rather than the app, which reads as a broken dev server.
    open: httpsOptions === undefined,
    proxy: API_PROXY,
    ...(httpsOptions === undefined ? {} : { https: httpsOptions }),
  },

  /**
   * `npm run preview` serves the production build with no HMR. It needs the same proxy, or a
   * reviewer looking at the built app gets a working page whose login button 404s -- which looks
   * like a broken screen rather than a missing proxy.
   */
  preview: {
    port: 4173,
    proxy: API_PROXY,
    ...(httpsOptions === undefined ? {} : { https: httpsOptions }),
  },
});
