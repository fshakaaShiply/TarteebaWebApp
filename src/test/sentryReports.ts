import { runInNewContext } from "node:vm";
import type { BrowserOptions, Event } from "@sentry/nextjs";
import { describe, expect, it, type Mock } from "vitest";
import { AdminApiError } from "@/lib/admin/client";

// The real SDK with a stand-in for its transport, and the tests that the browser's set-up and the server's share
// (src/lib/sentryScrub.browser.test.ts, src/lib/sentryScrub.test.ts). They read what would be sent.

export type Sdk = typeof import("@sentry/nextjs");

const envelopes: string[] = [];

/** For vi.mock("@sentry/nextjs"): what the SDK would send stays on this machine. */
export function withoutNetwork(sdk: Sdk): Sdk {
  const transport: NonNullable<BrowserOptions["transport"]> = (options) =>
    sdk.createTransport(options, async ({ body }) => {
      envelopes.push(typeof body === "string" ? body : new TextDecoder().decode(body));
      return { statusCode: 200 };
    });
  return { ...sdk, init: (options) => sdk.init({ ...options, transport }) };
}

/** The server SDK quotes the code around each frame; here that is the test, whose text holds the values it looks for. */
const SOURCE_LINES = ["context_line", "pre_context", "post_context"];

/** The one report `run` leads to. A crash of the scrubber would send a count of lost reports ("client_report") instead. */
export async function reportOf(sdk: Sdk, run: () => unknown): Promise<{ event: Event; text: string }> {
  sdk.getIsolationScope().clearBreadcrumbs();
  envelopes.length = 0;
  await run();
  await sdk.flush(2000);
  const [, header = "{}", payload = "{}"] = (envelopes[0] ?? "").split("\n");
  expect([envelopes.length, JSON.parse(header)]).toEqual([1, expect.objectContaining({ type: "event" })]);
  const event = JSON.parse(payload, (key, value: unknown) => (SOURCE_LINES.includes(key) ? undefined : value)) as Event;
  return { event, text: JSON.stringify(event) };
}

export const ANSWER = { name: "Layla Hassan", message: "Layla Hassan already has a visit", address: { building: "Villa 12" } };

export function expectNothingPersonal(text: string) {
  for (const secret of ["Layla", "Villa"]) expect(text).not.toContain(secret);
}

/** An Error a library made from an answer. */
const errorWith = (fields: Record<string, unknown>) => Object.assign(new Error("x"), fields);

/** Functions: the SDK reports the same object only once. */
const THROWN: [name: string, thrown: () => unknown, text: string][] = [
  ["an API answer", () => ({ data: ANSWER }), "Object captured as exception with keys: data"],
  ["a record with a name and a message", () => ({ ...ANSWER }), "Object captured as exception with keys: address, message, name"],
  ["a record with a name", () => ({ name: "Layla Hassan" }), "Object captured as exception with keys: name"],
  ["an answer with a message", () => ({ message: "Layla Hassan already has a visit" }), "Object captured as exception with keys: message"],
  ["a list", () => ["Layla Hassan", "Villa 12"], "[object]"],
  ["a function", () => () => "Layla Hassan", "[object]"],
  ["an answer as a text", () => JSON.stringify([ANSWER]), "[object]"],
  ["an object that has a text", () => new URLSearchParams({ customer: "Layla Hassan" }), "[object]"],
  ["an Error with an object for its message", () => errorWith({ message: { en: "Layla Hassan not found" } }), "[object]"],
  ["an Error with a list for its message", () => errorWith({ message: ["Layla Hassan"] }), "[object]"],
  ["an Error with an answer of our API for its message", () => errorWith({ message: { error: { code: "CONFLICT", message: ANSWER.message } } }), "[object]"],
  ["an Error with an answer written out as its message", () => new Error(JSON.stringify({ data: ANSWER }, null, 2)), "[object]"],
];

const NO_TEXT: [value: unknown, text: string][] = [
  [null, "null"],
  [42, "42"],
  [["Layla Hassan"], "[object]"],
  [{ en: "Layla Hassan" }, "[object]"],
  [() => "Layla Hassan", "[object]"],
  [JSON.stringify({ name: "Layla Hassan" }), "[object]"],
];

let count = 0;
/** The SDK drops a report with the same text as the one before. */
const unique = () => `report ${++count}`;

/** A report in which something else (a library, a later SDK) has put `fields`. */
function captureWith(sdk: Sdk, fields: Partial<Event>) {
  sdk.withScope((scope) => {
    scope.addEventProcessor((event) => Object.assign(event, fields));
    sdk.captureEvent({ message: unique() });
  });
}

const PLACES: [place: string, capture: (sdk: Sdk, value: never) => void, read: (event: Event) => unknown][] = [
  ["the message", (sdk, message) => sdk.captureEvent({ message }), (event) => event.message],
  ["the text of an exception", (sdk, value) => captureWith(sdk, { exception: { values: [{ type: "Error", value }] } }), (event) => event.exception?.values?.[0]?.value],
  ["the route", (sdk, transaction) => captureWith(sdk, { transaction }), (event) => event.transaction],
  ["the address of a request", (sdk, url) => captureWith(sdk, { request: { url } }), (event) => event.request?.url],
];

/** `log`: console.error, already silent when the SDK wrapped it. */
export function describeReports(sdk: () => Sdk, log: () => Mock) {
  describe("a report about something that is no Error, or an Error without a text", () => {
    it.each(THROWN)("holds nothing of %s", async (_name, thrown, expected) => {
      const { event, text } = await reportOf(sdk(), () => sdk().captureException(thrown()));
      expect(event.exception?.values).toEqual([expect.objectContaining({ type: "Error", value: expected })]);
      expectNothingPersonal(text);
    });

    it("keeps the request id and the payment reference that support works with", async () => {
      const ids = { request_id: "41690710-8f4d-4cfa-bfe9-422145135429", gateway_ref: "4111111111111111" };
      const { event } = await reportOf(sdk(), () => sdk().captureException({ ...ANSWER }, { extra: ids }));
      expect(event.extra).toEqual(ids);
    });

    it("says only which error an object carries along", async () => {
      const { event, text } = await reportOf(sdk(), () => sdk().captureException({ ...ANSWER, error: new TypeError("bad date") }));
      expect(event.exception?.values).toEqual([expect.objectContaining({ type: "TypeError", value: "bad date" })]);
      expectNothingPersonal(text);
    });
  });

  describe("a value that is no text where one belongs", () => {
    const cases = PLACES.flatMap(([place, capture, read]) => NO_TEXT.map(([value, expected]) => [place, value, expected, capture, read] as const));
    it.each(cases)("does not lose the report: %s is %j", async (_place, value, expected, capture, read) => {
      const { event, text } = await reportOf(sdk(), () => capture(sdk(), value as never));
      expect(read(event)).toBe(expected);
      expectNothingPersonal(text);
    });

    it("does not lose it for a stack frame without a file name", async () => {
      const names = [null, 42, ["Layla Hassan"]] as unknown as string[];
      const frames = names.map((filename) => ({ filename, abs_path: filename, function: "load" }));
      const { event } = await reportOf(sdk(), () => sdk().captureEvent({ exception: { values: [{ type: "Error", value: unique(), stacktrace: { frames } }] } }));
      const files = event.exception?.values?.[0]?.stacktrace?.frames?.map(({ filename, abs_path }) => [filename, abs_path]);
      expect(files).toEqual([[null, null], ["42", "42"], ["[object]", "[object]"]]);
    });

    it("leaves no list or object in a breadcrumb's message", async () => {
      const { event } = await reportOf(sdk(), () => {
        for (const [value] of NO_TEXT) sdk().addBreadcrumb({ category: "app", message: value as never });
        sdk().captureEvent({ message: unique() });
      });
      expect(event.breadcrumbs?.map(({ message }) => message)).toEqual([null, "42", "[object]", "[object]", "[object]", "[object]"]);
    });
  });

  describe("the type of an exception", () => {
    it.each([["Layla Hassan"], ["ليلى"], ["TRB-7K3M9Q"], ["laila@example.com"], ["+971501234567"], [{ en: "Layla Hassan" }], [42]])(
      "is Error when the name is no class name: %j",
      async (name) => {
        const { event } = await reportOf(sdk(), () => sdk().captureException(errorWith({ name, message: unique() })));
        expect(event.exception?.values?.[0]?.type).toBe("Error");
      },
    );

    it("is cleaned for an error of another window too, which keeps its text", async () => {
      const foreign = Object.assign(runInNewContext('new Error("bad date")') as Error, { name: "Layla Hassan" });
      const { event } = await reportOf(sdk(), () => sdk().captureException(foreign));
      expect(event.exception?.values).toEqual([expect.objectContaining({ type: "Error", value: "bad date" })]);
    });

    it("follows the same rules as the text for every error of a chain, and a real class stays", async () => {
      const inner = errorWith({ name: "Layla Hassan", message: { en: "Layla Hassan not found" }, cause: ANSWER });
      const chain = new TypeError("could not read", { cause: new RangeError("bad answer for +971501234567", { cause: inner }) });
      const { event, text } = await reportOf(sdk(), () => sdk().captureException(chain));
      // The SDK puts the causes first. It leaves out one that is no Error.
      expect(event.exception?.values?.map(({ type, value }) => [type, value])).toEqual([
        ["Error", "[object]"],
        ["RangeError", "bad answer for +…4567"],
        ["TypeError", "could not read"],
      ]);
      expectNothingPersonal(text);
    });

    it("does so for the errors of an AggregateError", async () => {
      const errors = [errorWith({ name: "Layla Hassan" }), errorWith({ name: "AbortError", message: ["Villa 12"] })];
      const { event } = await reportOf(sdk(), () => sdk().captureException(new AggregateError(errors, "all failed")));
      expect(event.exception?.values?.map(({ type, value }) => [type, value])).toEqual([["AbortError", "[object]"], ["Error", "x"], ["AggregateError", "all failed"]]);
    });

    it("does so for a chain that leads back to its start, whose report is not lost", async () => {
      const outer = new TypeError("could not read");
      outer.cause = errorWith({ name: "Layla Hassan", message: ["Villa 12"], cause: outer });
      const { event, text } = await reportOf(sdk(), () => sdk().captureException(outer));
      // The SDK goes round until its limit.
      const values = event.exception?.values?.map(({ type, value }) => `${type}: ${value}`);
      expect(new Set(values)).toEqual(new Set(["Error: [object]", "TypeError: could not read"]));
      expectNothingPersonal(text);
    });
  });

  describe("an error of our API client", () => {
    const refusal = () => new AdminApiError(422, { code: "VALIDATION_FAILED", message: "Layla Hassan already has a visit", details: { fields: { phone: ["Villa 12"] } } });

    it("is named by its code, not by the API's sentence", async () => {
      const { event, text } = await reportOf(sdk(), () => sdk().captureException(refusal()));
      expect(event.exception?.values).toEqual([expect.objectContaining({ type: "AdminApiError", value: "VALIDATION_FAILED" })]);
      expectNothingPersonal(text);
    });

    it("also as the cause of another error and in a console line", async () => {
      const { event, text } = await reportOf(sdk(), () => {
        console.error("could not save:", refusal(), new Error(refusal().message, { cause: refusal() }));
        sdk().captureException(new Error("could not save", { cause: refusal() }));
      });
      expect(event.exception?.values?.map(({ value }) => value)).toEqual(["VALIDATION_FAILED", "could not save"]);
      expect(event.breadcrumbs?.map(({ message }) => message)).toEqual(["could not save: AdminApiError: VALIDATION_FAILED Error: VALIDATION_FAILED"]);
      expectNothingPersonal(text);
    });

    it("also when another error repeats its sentence, each by its own code", async () => {
      const conflict = new AdminApiError(409, { code: "SLOT_FULL", message: "Villa 12 has no free slot", details: {} }, { cause: refusal() });
      const { event } = await reportOf(sdk(), () => sdk().captureException(new Error(conflict.message, { cause: conflict })));
      expect(event.exception?.values?.map(({ type, value }) => [type, value])).toEqual([["AdminApiError", "VALIDATION_FAILED"], ["AdminApiError", "SLOT_FULL"], ["Error", "SLOT_FULL"]]);
    });

    it("also among the errors of an AggregateError and in an object", async () => {
      const aggregate = await reportOf(sdk(), () => sdk().captureException(new AggregateError([new Error("one"), refusal()], "all failed")));
      expect(aggregate.event.exception?.values?.map(({ value }) => value)).toEqual(["VALIDATION_FAILED", "one", "all failed"]);
      const object = await reportOf(sdk(), () => sdk().captureException({ error: refusal(), customer: "Layla Hassan" }));
      expect(object.event.exception?.values?.map(({ value }) => value)).toEqual(["VALIDATION_FAILED"]);
      expectNothingPersonal(object.text);
    });
  });

  it("holds the text of a console line, not the values it was given", async () => {
    const named = errorWith({ name: "Layla Hassan", message: ["Villa 12"] });
    const { event, text } = await reportOf(sdk(), () => {
      console.error("could not read +971501234567", ANSWER, ["Layla Hassan"], named, errorWith({ name: "Layla Hassan", message: "" }));
      sdk().captureException(new Error(unique()));
    });
    expect(event.breadcrumbs).toEqual([
      expect.objectContaining({ category: "console", message: "could not read +…4567 [object Object] [object Array] Error: [object] Error", data: { logger: "console" } }),
    ]);
    expectNothingPersonal(text);
    // The console itself still shows everything.
    expect(log()).toHaveBeenLastCalledWith("could not read +971501234567", ANSWER, ["Layla Hassan"], named, expect.any(Error));
  });
}
