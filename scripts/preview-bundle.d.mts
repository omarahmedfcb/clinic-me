// Types for preview-bundle.mjs, plain JavaScript because the preview runs it with bare node.
export function freezeBundle(distDir: string, frozenDir: string): void;
export function servedBundleProblem(baseUrl: string, commit: string, fetchImpl?: (url: string) => Promise<Response>): Promise<string | null>;
