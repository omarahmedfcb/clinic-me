// The preview serves a frozen copy of the bundle it built, and is "ready" only when the served bundle carries the commit it was started from.
// Ruled 2026-11-20, after an e2e build rewrote apps/web/dist under a running preview and the founder reviewed another branch's screens.
import { cpSync, existsSync, rmSync } from "node:fs";

/** Replaces `frozenDir` with a copy of `distDir`, so a later build in the checkout cannot change what is served. */
export function freezeBundle(distDir, frozenDir) {
  if (existsSync(frozenDir)) rmSync(frozenDir, { recursive: true, force: true });
  cpSync(distDir, frozenDir, { recursive: true });
}

/** null when the page at `baseUrl` loads a script carrying `commit`; otherwise the reason it does not. */
export async function servedBundleProblem(baseUrl, commit, fetchImpl = fetch) {
  const page = await fetchImpl(baseUrl).then((r) => (r.ok ? r.text() : null), () => null);
  if (page === null) return `${baseUrl} did not answer`;
  const scripts = [...page.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((match) => match[1]);
  if (scripts.length === 0) return `${baseUrl} loads no script`;
  for (const src of scripts) {
    const body = await fetchImpl(new URL(src, baseUrl).toString()).then((r) => (r.ok ? r.text() : ""), () => "");
    if (body.includes(commit)) return null;
  }
  return `the served bundle (${scripts.join(", ")}) does not carry commit ${commit}: it is not the build this preview made`;
}

// `node scripts/preview-bundle.mjs <commit> [url]`: re-checks a running preview at any time; exits 1 on a mismatch.
if (process.argv[1]?.endsWith("preview-bundle.mjs")) {
  const [commit, url = "http://localhost:4173/"] = process.argv.slice(2);
  if (commit === undefined) { console.error("usage: node scripts/preview-bundle.mjs <commit> [url]"); process.exit(2); }
  void servedBundleProblem(url, commit).then((problem) => {
    console.log(problem === null ? `served bundle carries ${commit}` : `STALE PREVIEW: ${problem}`);
    process.exit(problem === null ? 0 : 1);
  });
}
