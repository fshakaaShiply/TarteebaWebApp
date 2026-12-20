import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ANSWER, describeReports, expectNothingPersonal, reportOf, type Sdk } from "@/test/sentryReports";

// What a page sends to Sentry: the SDK's browser half as src/instrumentation-client.ts sets it up. The server's half is in
// sentryScrub.test.ts.

// Node resolves "@sentry/nextjs" to the server's half, so the browser's is loaded by its file.
vi.mock("@sentry/nextjs", async () => {
  const [{ createRequire }, { withoutNetwork }] = await Promise.all([import("node:module"), import("@/test/sentryReports")]);
  const require = createRequire(import.meta.url);
  return withoutNetwork(require(require.resolve("@sentry/nextjs/package.json").replace("package.json", "build/cjs/index.client.js")) as Sdk);
});

const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
// Without a listener of our own, jsdom's window would hand the errors below to the test runner.
const ignore = (event: ErrorEvent) => event.preventDefault();
let sdk: Sdk;

beforeAll(async () => {
  window.addEventListener("error", ignore);
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://publickey@errors.example.test/42");
  await import("../instrumentation-client");
  sdk = await import("@sentry/nextjs");
});
afterAll(async () => {
  window.removeEventListener("error", ignore);
  vi.unstubAllEnvs();
  await sdk.close(2000);
});

describeReports(() => sdk, () => log);

describe("what nothing caught", () => {
  it("is reported without its values when it was thrown", async () => {
    const { event, text } = await reportOf(sdk, () => window.dispatchEvent(new ErrorEvent("error", { error: ["Layla Hassan", "Villa 12"], message: "Uncaught Layla Hassan,Villa 12" })));
    expect(event.message).toBe("[object]");
    expect(event.exception?.values).toEqual([expect.objectContaining({ type: "Error", value: "[object]" })]);
    expectNothingPersonal(text);
  });

  it("is reported without its values when a promise was rejected with it", async () => {
    const { event, text } = await reportOf(sdk, () => window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: { data: ANSWER } })));
    expect(event.exception?.values).toEqual([expect.objectContaining({ type: "UnhandledRejection", value: "Object captured as promise rejection with keys: data" })]);
    expect(event.extra).toEqual({});
    expectNothingPersonal(text);
  });


  it.each([
    ["an answer as a text", () => JSON.stringify(ANSWER), "UnhandledRejection", "[object]"],
    ["an ErrorEvent that carries a record", () => new ErrorEvent("error", { error: ANSWER }), "Error", "Object captured as exception with keys: address, message, name"],
  ])("holds nothing of %s a promise was rejected with", async (_name, reason, type, expected) => {
    const { event, text } = await reportOf(sdk, () => window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: reason() })));
    expect(event.exception?.values).toEqual([expect.objectContaining({ type, value: expected })]);
    expectNothingPersonal(text);
  });
});

describe("a DOM event", () => {
  const image = document.createElement("img");
  image.alt = "Photo of Layla Hassan";
  const onImage = { target: "[HTMLElement: body > img]", currentTarget: "[HTMLElement: body > img]", isTrusted: false };
  beforeAll(() => document.body.append(image));

  it("says what failed to load when a promise was rejected with it, not what it carries", async () => {
    image.addEventListener("error", (reason) => window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason })), { once: true });
    const { event, text } = await reportOf(sdk, () => image.dispatchEvent(new CustomEvent("error", { detail: ANSWER })));
    expect(event.exception?.values?.[0]?.value).toBe("Event `CustomEvent` (type=error) captured as promise rejection");
    expect(event.extra).toEqual({ __serialized__: { type: "error", ...onImage } });
    expectNothingPersonal(text);
  });

  it("says which element's listener failed, not what it was given", async () => {
    const fail = () => {
      throw new Error("no row");
    };
    image.addEventListener("pick", fail, { once: true });
    const { event, text } = await reportOf(sdk, () => image.dispatchEvent(new CustomEvent("pick", { detail: "Layla Hassan" })));
    expect(event.extra).toEqual({ arguments: [{ type: "pick", ...onImage }] });
    expectNothingPersonal(text);
  });
});
