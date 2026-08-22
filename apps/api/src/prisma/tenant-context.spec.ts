import { tenantContext } from "./tenant-context.ts";

describe("tenantContext", () => {
  test("tryGet() returns undefined outside any run() scope", () => {
    expect(tenantContext.tryGet()).toBeUndefined();
  });

  test("getOrThrow() throws outside any run() scope", () => {
    expect(() => tenantContext.getOrThrow()).toThrow("no tenant bound");
  });

  test("run() binds the tenantId for the duration of the callback", () => {
    const result = tenantContext.run("tenant-a", () => {
      expect(tenantContext.tryGet()).toBe("tenant-a");
      expect(tenantContext.getOrThrow()).toBe("tenant-a");
      return "callback-result";
    });
    expect(result).toBe("callback-result");
    expect(tenantContext.tryGet()).toBeUndefined();
  });

  test("nested run() calls restore the outer tenantId after the inner one returns", () => {
    tenantContext.run("outer", () => {
      expect(tenantContext.tryGet()).toBe("outer");
      tenantContext.run("inner", () => {
        expect(tenantContext.tryGet()).toBe("inner");
      });
      expect(tenantContext.tryGet()).toBe("outer");
    });
  });

  test("an async callback sees the bound tenantId across its own await points", async () => {
    await tenantContext.run("tenant-async", async () => {
      expect(tenantContext.tryGet()).toBe("tenant-async");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(tenantContext.tryGet()).toBe("tenant-async");
    });
  });

  // NOTE: an earlier draft of this spec asserted that returning an un-awaited promise from
  // run() loses the bound context for a plain setTimeout-based continuation. That assertion was
  // wrong -- Node's AsyncLocalStorage correctly tracks a timer scheduled synchronously inside
  // run(), awaited or not, and the test failed against the real implementation. The actual bug
  // found while building with-tenant.ts was specific to how Prisma's PrismaPromise dispatches
  // (not reproducible with generic Promises/timers here), and is proven by
  // test/integration/with-tenant.integration.spec.ts, where withTenant() awaits fn() from inside
  // the run() callback for exactly this reason.

  test("concurrent run() calls with different tenantIds do not leak into each other", async () => {
    const observed: Record<string, string | undefined> = {};

    async function work(tenantId: string, delayMs: number): Promise<void> {
      await tenantContext.run(tenantId, async () => {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        observed[tenantId] = tenantContext.tryGet();
      });
    }

    await Promise.all([work("tenant-x", 10), work("tenant-y", 0), work("tenant-z", 5)]);

    expect(observed["tenant-x"]).toBe("tenant-x");
    expect(observed["tenant-y"]).toBe("tenant-y");
    expect(observed["tenant-z"]).toBe("tenant-z");
  });
});
