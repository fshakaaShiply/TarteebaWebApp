import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const init = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ init }));

beforeEach(() => {
  vi.resetModules();
  init.mockClear();
  delete (globalThis as { __zod_globalConfig?: unknown }).__zod_globalConfig;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the browser start", () => {
  it("sets up no error reporting without a DSN", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    await import("./instrumentation-client");
    expect(init).not.toHaveBeenCalled();
  });

  it("reports through our own origin, with the privacy settings and no visit counting", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://publickey@o1.ingest.example.test/42");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "production");
    const { SENTRY_PRIVACY } = await import("@/lib/sentryScrub");
    await import("./instrumentation-client");
    expect(init).toHaveBeenCalledOnce();
    const options = init.mock.calls[0]?.[0];
    expect(options).toMatchObject({ dsn: "https://publickey@o1.ingest.example.test/42", environment: "production", tunnel: "/monitoring" });
    expect(options.dataCollection).toEqual(SENTRY_PRIVACY.dataCollection);
    expect(options.beforeSend).toBe(SENTRY_PRIVACY.beforeSend);
    expect(options.beforeBreadcrumb).toBe(SENTRY_PRIVACY.beforeBreadcrumb);
    expect(options.integrations([{ name: "Breadcrumbs" }, { name: "BrowserSession" }])).toEqual([{ name: "Breadcrumbs" }]);
  });

  it("stops zod from trying eval, which the Content Security Policy refuses and the browser would report", async () => {
    await import("./instrumentation-client");
    const tried = vi.fn();
    vi.stubGlobal("Function", new Proxy(Function, { construct: (target, args) => (tried(), Reflect.construct(target, args)), apply: (target, self, args) => (tried(), Reflect.apply(target, self, args)) }));
    try {
      const { z } = await import("zod");
      expect(z.object({ name: z.string(), age: z.number().optional() }).parse({ name: "x" })).toEqual({ name: "x" });
      expect(tried).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
