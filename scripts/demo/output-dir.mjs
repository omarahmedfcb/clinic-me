// Where the demo recordings go: beside the repository by default, and never inside it, so a video can never be committed.
import path from "node:path";

export function outputDir(root, requested, today) {
  const out = path.resolve(requested ?? path.join(root, "..", "demo-videos", today));
  const inside = path.relative(path.resolve(root), out);
  if (inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside))) throw new Error(`refusing to write inside the repository: ${out}`);
  return out;
}
