// The preview's readiness check (ruled 2026-11-20): a served bundle that does not carry the commit the preview was started from is refused.
// The 2026-11-19 failure, reproduced: an unstamped e2e bundle served in place of the stamped review build.
type ProblemFn = (baseUrl: string, commit: string, fetchImpl?: (url: string) => Promise<Response>) => Promise<string | null>;

const site = (js: string) => async (url: string): Promise<Response> =>
  url.endsWith("/") ? new Response('<html><script type="module" crossorigin src="/assets/index-AbC123.js"></script></html>') : new Response(js);

describe("the preview's served-bundle check", () => {
  let servedBundleProblem: ProblemFn;

  beforeAll(async () => {
    ({ servedBundleProblem } = await import("../../../../scripts/preview-bundle.mjs"));
  });

  test("a bundle stamped with the preview's commit passes", async () => {
    expect(await servedBundleProblem("http://localhost:4173/", "27c1db0", site('const c="27c1db0";'))).toBeNull();
  });

  test("an unstamped bundle, built by something else into the same dist, is refused by name", async () => {
    const problem = await servedBundleProblem("http://localhost:4173/", "27c1db0", site('const c="";'));
    expect(problem).toContain("does not carry commit 27c1db0");
    expect(problem).toContain("/assets/index-AbC123.js");
  });

  test("a bundle stamped with another commit is refused", async () => {
    expect(await servedBundleProblem("http://localhost:4173/", "27c1db0", site('const c="948c39d";'))).not.toBeNull();
  });

  test("a site that does not answer is refused", async () => {
    expect(await servedBundleProblem("http://localhost:4173/", "27c1db0", async () => { throw new Error("ECONNREFUSED"); })).toContain("did not answer");
  });
});
