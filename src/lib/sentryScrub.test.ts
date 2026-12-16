// @vitest-environment node
import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubBreadcrumb, scrubEvent, scrubText, scrubValue, SENTRY_PRIVACY } from "./sentryScrub";

// The same cases as the API's scrubber (TarteebaBackendApp tests/Feature/Logging/PiiScrubbingTest.php): one rule set.
const PRESIGNED =
  "https://tarteeba-exports.s3.me-central-1.example.test/exports/r.csv?X-Amz-Credential=AKIAEXAMPLE%2F20261203&X-Amz-Date=20261203T060000Z&X-Amz-Security-Token=FwoGZXIvYXdzEJr%2F&X-Amz-Signature=0f1e2d3c4b5a69788796";

const TEXTS: [name: string, text: string, expected: string][] = [
  [
    "a pre-signed export link",
    PRESIGNED,
    "https://tarteeba-exports.s3.me-central-1.example.test/exports/r.csv?X-Amz-Credential=[scrubbed]&X-Amz-Date=20261203T060000Z&X-Amz-Security-Token=[scrubbed]&X-Amz-Signature=[scrubbed]",
  ],
  ["a Laravel signed URL", "to https://api.test/storage/1.png?expires=1767225600&signature=5d41402abc4b2a76", "to https://api.test/storage/1.png?expires=1767225600&signature=[scrubbed]"],
  ["an E.164 number", "Duplicate entry '+971501234567' for key", "Duplicate entry '+…4567' for key"],
  ["an encoded E.164 number", "GET /send?to=%2B971559871234&page=2", "GET /send?to=%2B…1234&page=2"],
  ["an e-mail address", "Mail to laila.hassan@example.com failed", "Mail to l…@example.com failed"],
  ["an encoded e-mail address", "s=laila.hassan%40example.com", "s=l…%40example.com"],
  ["a quoted e-mail address in a query", "s=%22laila.hassan%40example.com%22", "s=%22l…%40example.com%22"],
  [
    "an e-mail address in quotes, a path and a mailto link",
    "entry 'laila@example.com' for /customers/maria@tarteeba.test, mailto:o'brien@example.com",
    "entry 'l…@example.com' for /customers/m…@tarteeba.test, mailto:o'b…@example.com",
  ],
  [
    "query parameters",
    "GET /admin/reset-password?token=abc123&email=maria%40tarteeba.test&phone=0501234567&code=123456&password=p4ss&lang=en",
    "GET /admin/reset-password?token=[filtered]&email=[filtered]&phone=[filtered]&code=[filtered]&password=[filtered]&lang=en",
  ],
  ["an admin search for a local number", "/backend/api/v1/admin/customers?q=0559871234&page=2", "/backend/api/v1/admin/customers?q=[filtered]&page=2"],
  ["an admin search for a name", "/api/v1/admin/audit-logs?from=2026-12-01&search=Laila+Hassan", "/api/v1/admin/audit-logs?from=2026-12-01&search=[filtered]"],
  ["a bare query string", "token=abc123&lang=en", "token=[filtered]&lang=en"],
  ["a bearer token", "Authorization: Bearer 12|AbCdEf123456", "Authorization: Bearer [filtered]"],
  ["a card number", "Card 4111 1111 1111 1111 declined", "Card [REDACTED] declined"],
  ["a long number that is no card", "Order 1234567812345678 placed", "Order 1234567812345678 placed"],
  ["a request id with a card-like run", "request 41690710-8f4d-4cfa-bfe9-422145135429 failed", "request 41690710-8f4d-4cfa-bfe9-422145135429 failed"],
  ["a hexadecimal token around a card-like run", "trace 0af4111111111111111b7c", "trace 0af4111111111111111b7c"],
  ["nothing personal", "Visit 42 started at 09:00", "Visit 42 started at 09:00"],
];

describe("scrubText", () => {
  it.each(TEXTS)("%s", (_name, text, expected) => {
    expect(scrubText(text)).toBe(expected);
    expect(scrubText(scrubText(text))).toBe(expected);
  });

  it("never sends a text too long to read", () => {
    expect(scrubText(`laila@example.com ${"x".repeat(100_000)}`)).toBe("[unscrubbable 100018 characters]");
  });

  it("reads the longest text quickly, whatever it holds", () => {
    const started = performance.now();
    for (const piece of ["a", "ab.", "%40a", "1 ", "a@a.", "+9", "%2B"]) scrubText(`x@${piece.repeat(Math.floor(90_000 / piece.length))}`);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("scrubValue", () => {
  it("keeps payment references and ids, filters secret keys and walks lists and objects", () => {
    const id = "41690710-8f4d-4cfa-bfe9-422145135429";
    expect(
      scrubValue({
        gateway_ref: "4111111111111111",
        requestId: id,
        note: "card 4111111111111111 for +971501234567",
        password: "hunter2",
        two_factor_code: 123456,
        headers: { Authorization: "Bearer abc", Accept: "application/json" },
        list: ["laila@example.com", 3, null],
        ok: true,
      }),
    ).toEqual({
      gateway_ref: "4111111111111111",
      requestId: id,
      note: "card [REDACTED] for +…4567",
      password: "[filtered]",
      two_factor_code: "[filtered]",
      headers: { Authorization: "[filtered]", Accept: "application/json" },
      list: ["l…@example.com", 3, null],
      ok: true,
    });
  });

  it("stops at ten levels, so an object that holds itself cannot hang the page", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(JSON.stringify(scrubValue(loop))).toContain("[filtered]");
  });
});

describe("breadcrumbs", () => {
  it("drops the words of a clicked element, which name the customer of the row", () => {
    const clean = scrubBreadcrumb({
      category: "ui.click",
      message: 'table > tr#row-7 > button.icon[aria-label="Open [VIP] "Layla" Hassan"][type="button"][title="Layla"]',
    });
    expect(clean.message).toBe('table > tr#row-7 > button.icon[type="button"]');
  });

  it("drops them too when the SDK cut the text in the middle", () => {
    expect(scrubBreadcrumb({ category: "ui.click", message: 'a[aria-label="Layla Has...' }).message).toBe("a");
  });

  it("scrubs the addresses of navigation and requests and the text of console lines", () => {
    expect(scrubBreadcrumb({ category: "navigation", data: { from: "/admin/customers?q=Layla", to: "/admin/customers?q=0559871234&page=2" } }).data).toEqual({
      from: "/admin/customers?q=[filtered]",
      to: "/admin/customers?q=[filtered]&page=2",
    });
    expect(scrubBreadcrumb({ category: "fetch", data: { url: `${PRESIGNED}`, method: "GET", status_code: 200 } }).data).toMatchObject({
      url: expect.stringContaining("X-Amz-Signature=[scrubbed]"),
      method: "GET",
      status_code: 200,
    });
    expect(scrubBreadcrumb({ category: "console", message: "call +971501234567" }).message).toBe("call +…4567");
  });
});

describe("events", () => {
  function event(): ErrorEvent {
    return {
      type: undefined,
      message: "Refund failed for +971501234567",
      logentry: { message: "Refund for %s", params: ["laila.hassan@example.com"] },
      transaction: "/admin/customers?q=Laila",
      user: { ip_address: "198.51.100.23", email: "laila.hassan@example.com" },
      exception: {
        values: [
          {
            type: "Error",
            value: "Duplicate entry +971559876543",
            stacktrace: {
              frames: [
                { filename: "https://web.test/privacy-export?signature=abc123", function: "load", vars: { name: "Laila Hassan" } },
                { filename: "app:///_next/static/chunks/a.js", lineno: 3 },
              ],
            },
          },
        ],
      },
      extra: { export: PRESIGNED, token: "abc", gateway_ref: "4111111111111111" },
      tags: { customer_email: "laila.hassan@example.com" },
      contexts: { job: { payload: "resend to +971501234567" }, trace: { trace_id: "0af4111111111111111b7c41111111aa", span_id: "4111111111111111" } },
      breadcrumbs: [{ category: "console", message: "for laila.hassan@example.com", data: { arguments: [{ phone: "+971501234567" }], logger: "console" } }],
      request: {
        url: "https://web.test/admin/reset-password?token=abc123",
        method: "POST",
        query_string: "token=abc123&lang=en",
        data: { phone: "+971501234567", name: "Laila Hassan" },
        cookies: { tarteeba_session: "sessioncookie123" },
        env: { REMOTE_ADDR: "198.51.100.23" },
        headers: {
          Authorization: "Bearer 12|AbCdEf123456",
          cookie: "tarteeba_session=sessioncookie123",
          "CF-Connecting-IP": "198.51.100.23",
          "x-forwarded-for": "198.51.100.23",
          "x-xsrf-token": "xsrfcookie456",
          referer: "https://web.test/admin/customers?q=Laila",
          Accept: "text/html",
          "User-Agent": "Mozilla/5.0",
          "X-Request-Id": "41690710-8f4d-4cfa-bfe9-422145135429",
        },
      },
    };
  }

  it("carries nothing personal in any of its parts", () => {
    const text = JSON.stringify(scrubEvent(event()));
    for (const secret of ["971501234567", "971559876543", "laila", "198.51.100.23", "sessioncookie123", "xsrfcookie456", "abc123", "AbCdEf", "0f1e2d3c", "AKIA"]) {
      expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });

  it("keeps what a developer needs", () => {
    const clean = scrubEvent(event());
    expect(clean.message).toBe("Refund failed for +…4567");
    expect(clean.exception?.values?.[0]?.value).toBe("Duplicate entry +…6543");
    expect(clean.exception?.values?.[0]?.stacktrace?.frames?.[1]).toEqual({ filename: "app:///_next/static/chunks/a.js", lineno: 3 });
    expect(clean.extra?.gateway_ref).toBe("4111111111111111");
    expect(clean.contexts?.trace).toEqual({ trace_id: "0af4111111111111111b7c41111111aa", span_id: "4111111111111111" });
    expect(clean.request).toEqual({
      url: "https://web.test/admin/reset-password?token=[filtered]",
      method: "POST",
      query_string: "token=[filtered]&lang=en",
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0", "X-Request-Id": "41690710-8f4d-4cfa-bfe9-422145135429" },
    });
    expect(clean.user).toBeUndefined();
  });
});

describe("what the SDK may collect at all", () => {
  it("is nothing about the visitor", () => {
    expect(SENTRY_PRIVACY.dataCollection).toMatchObject({ userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false });
    expect(SENTRY_PRIVACY.dataCollection.httpHeaders.response).toBe(false);
    expect(SENTRY_PRIVACY.dataCollection.httpHeaders.request.allow).not.toEqual(expect.arrayContaining(["cookie"]));
    expect(SENTRY_PRIVACY.beforeSend).toBe(scrubEvent);
    expect(SENTRY_PRIVACY.beforeBreadcrumb).toBe(scrubBreadcrumb);
    expect(SENTRY_PRIVACY).not.toHaveProperty("tracesSampleRate");
  });
});
