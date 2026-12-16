// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as route from "./route";

let logged: string[];

beforeEach(() => {
  logged = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void logged.push(line));
});
afterEach(() => {
  vi.restoreAllMocks();
});

function send(body: BodyInit, type: string, headers: Record<string, string> = {}): Promise<Response> {
  return route.POST(new Request("https://web.example.test/csp-report", { method: "POST", body, headers: { "content-type": type, ...headers } }));
}

const PAGE = "https://web.example.test/privacy-export?signature=abc123&email=layla@example.com";

const legacy = {
  "csp-report": {
    "document-uri": PAGE,
    referrer: "https://web.example.test/?q=layla",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'",
    "blocked-uri": "https://cdn.example.net/x.js?token=secret",
  },
};

const modern = [
  {
    type: "csp-violation",
    url: PAGE,
    body: { documentURL: PAGE, effectiveDirective: "img-src", blockedURL: "https://photos.example.net/a.jpg?X-Amz-Signature=s" },
  },
  { type: "deprecation", url: PAGE, body: { message: "layla@example.com" } },
  { type: "csp-violation", url: PAGE, body: { effectiveDirective: "script-src", blockedURL: "eval" } },
];

describe("POST /csp-report", () => {
  it("logs one JSON line for a report-uri report and answers 204", async () => {
    const response = await send(JSON.stringify(legacy), "application/csp-report");
    expect(response.status).toBe(204);
    expect(logged).toEqual(['{"csp":"script-src-elem","blocked":"https://cdn.example.net","page":"/privacy-export"}']);
  });

  it("logs each violation of a Reporting API batch, and nothing else in it", async () => {
    const response = await send(JSON.stringify(modern), "application/reports+json; charset=utf-8");
    expect(response.status).toBe(204);
    expect(logged).toEqual([
      '{"csp":"img-src","blocked":"https://photos.example.net","page":"/privacy-export"}',
      '{"csp":"script-src","blocked":"eval","page":"/privacy-export"}',
    ]);
  });

  it("never logs a query string", async () => {
    await send(JSON.stringify(legacy), "application/csp-report");
    await send(JSON.stringify(modern), "application/reports+json");
    expect(logged).toHaveLength(3);
    expect(logged.join()).not.toMatch(/\?|signature|layla|token|secret/i);
  });

  it("cuts forged fields down to what they may hold, on one line each", async () => {
    const forged = {
      "csp-report": {
        "document-uri": "https://web.example.test/reset/layla@example.com/+966512345678",
        "effective-directive": 'x"}\n{"csp":"fake',
        "blocked-uri": "data:text/html,<script>layla</script>",
      },
    };
    await send(JSON.stringify(forged), "application/csp-report");
    expect(logged).toEqual(['{"csp":"x","blocked":"data","page":"/reset/l…@example.com/+…5678"}']);
    logged = [];
    await send('{"csp-report":{"document-uri":"not a url","blocked-uri":"two words"}}', "application/csp-report");
    expect(logged).toEqual(['{"csp":"unknown","blocked":"unknown","page":"unknown"}']);
  });

  it("logs at most ten violations of one request", async () => {
    const entry = { type: "csp-violation", url: "https://w.test/", body: { effectiveDirective: "img-src", blockedURL: "inline" } };
    expect((await send(JSON.stringify(Array(40).fill(entry)), "application/reports+json")).status).toBe(204);
    expect(logged).toHaveLength(10);
  });

  it("refuses a body over 8 KB, with or without its length in the header", async () => {
    const big = JSON.stringify({ "csp-report": { "original-policy": "x".repeat(8 * 1024) } });
    expect((await send(big, "application/csp-report")).status).toBe(413);
    expect((await send(big, "application/csp-report", { "content-length": String(big.length) })).status).toBe(413);
    const claimed = await send(JSON.stringify(legacy), "application/csp-report", { "content-length": "9000" });
    expect(claimed.status).toBe(413);
    expect(logged).toEqual([]);
  });

  it("refuses other content types and broken JSON without logging", async () => {
    expect((await send(JSON.stringify(legacy), "application/json")).status).toBe(415);
    expect((await send("{", "application/csp-report")).status).toBe(400);
    for (const body of ["null", "[]", "{}", '{"csp-report":1}', "[1,null]"]) {
      expect((await send(body, "application/csp-report")).status).toBe(204);
    }
    expect(logged).toEqual([]);
  });

  it("answers POST only", () => {
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(["POST"]);
  });
});
