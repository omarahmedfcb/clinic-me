/**
 * The two Node functions `vite.config.ts` needs, declared locally instead of installing
 * `@types/node`.
 *
 * This is the same call that file already documents for `process`: *"Declared locally rather than
 * pulling in @types/node: this file is the only place in apps/web that touches `process`, and it
 * runs in Node by definition. Adding a dependency for one global would be the larger change."* The
 * config now also reads a dev TLS certificate from disk, which needs `fs` and `url`, and the
 * reasoning is unchanged — `apps/web` ships to a browser, and a types-only package added for three
 * functions in one build file is a dependency this tree does not otherwise have.
 *
 * Deliberately minimal. These are not accurate declarations of the Node API and must not grow into
 * one: if a third file in `apps/web` starts needing Node types, that is the moment to install
 * `@types/node` properly rather than to extend this.
 *
 * `readFileSync` is declared only in its text-returning form. PEM is text, Node's `https` accepts a
 * string key and certificate, and typing it that way avoids needing a `Buffer` declaration too.
 */

declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
