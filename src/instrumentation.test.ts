// @vitest-environment node
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import * as Sentry from "@sentry/nextjs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/monitoring/route";
import { onRequestError, register } from "./instrumentation";

// Sentry's side, on this machine: what arrives here is what would leave the server.
type Received = { url: string; headers: IncomingHttpHeaders; body: string };
let received: Received[] = [];
let sentry: Server;
let dsn: string;

beforeAll(async () => {
  sentry = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      received.push({ url: request.url ?? "", headers: request.headers, body: (request.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString() });
      response.writeHead(200, { "content-type": "application/json", "retry-after": "7", "set-cookie": "tracker=1" }).end("{}");
    });
  });
  await new Promise<void>((resolve) => sentry.listen(0, "127.0.0.1", resolve));
  dsn = `http://publickey@127.0.0.1:${(sentry.address() as AddressInfo).port}/42`;
});
afterAll(async () => {
  await Sentry.close(2000);
  await new Promise((resolve) => sentry.close(resolve));
});

beforeEach(() => {
  received = [];
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("API_INTERNAL_URL", "http://127.0.0.1:8081");
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "staging");
  vi.stubEnv("SENTRY_DSN", "");
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const envelope = (to: string) => `${JSON.stringify({ event_id: "a".repeat(32), dsn: to })}\n${JSON.stringify({ type: "event" })}\n{"message":"from the browser"}\n`;

function fromBrowser(body: string, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("https://web.example.test/monitoring", {
      method: "POST",
      body,
      headers: {
        "content-length": String(Buffer.byteLength(body)),
        "user-agent": "Mozilla/5.0 Test",
        origin: "https://web.example.test",
        referer: "https://web.example.test/privacy-export?signature=abc123",
        cookie: "tarteeba_session=sessioncookie123",
        "cf-connecting-ip": "198.51.100.23",
        "x-forwarded-for": "198.51.100.23, 172.70.1.2",
        ...headers,
      },
    }),
  );
}

const request = {
  path: "/admin/customers?q=0559871234",
  method: "GET",
  headers: { cookie: "tarteeba_session=sessioncookie123", "cf-connecting-ip": "198.51.100.23", "user-agent": "Mozilla/5.0 Test", referer: "https://web.example.test/?q=Layla" },
};
const context = { routerKind: "App Router", routePath: "/admin/customers", routeType: "render", renderSource: "server-rendering", revalidateReason: undefined } as const;

/** The SDK quotes the code around each frame; here that is this test, whose text holds the values it looks for. */
function withoutSourceLines(body: string): string {
  return body
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.stringify(JSON.parse(line), (key, value: unknown) => (["context_line", "pre_context", "post_context"].includes(key) ? undefined : value)))
    .join("\n");
}

describe("without a DSN", () => {
  it("sets up nothing, sends nothing and has no tunnel", async () => {
    await register();
    expect(Sentry.getClient()).toBeUndefined();
    await onRequestError(new Error("boom"), request, context);
    expect((await fromBrowser(envelope(dsn))).status).toBe(404);
    expect(received).toEqual([]);
  });

  it("still stops a production server without its API origin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_INTERNAL_URL", "");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls[0]?.[0]).toMatch(/API_INTERNAL_URL is not set/);
  });

  it("does nothing outside the Node.js runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("SENTRY_DSN", dsn);
    await register();
    expect(Sentry.getClient()).toBeUndefined();
  });
});

describe("with a DSN", () => {
  beforeEach(async () => {
    vi.stubEnv("SENTRY_DSN", dsn);
    if (!Sentry.getClient()) await register();
  });

  it("reports an error of a page with its personal data removed", async () => {
    await onRequestError(Object.assign(new Error("No answer for +971501234567 (laila.hassan@example.com)"), { digest: "123" }), request, context);
    await Sentry.flush(5000);

    const report = received.find(({ body }) => body.includes("No answer for"));
    expect(report?.url).toContain("/api/42/envelope/");
    const body = withoutSourceLines(report?.body ?? "");
    expect(body).toContain("No answer for +…4567 (l…@example.com)");
    expect(body).toContain('"environment":"staging"');
    expect(body).toContain("/admin/customers");
    for (const secret of ["971501234567", "0559871234", "laila", "Layla", "sessioncookie123", "198.51.100.23"]) expect(body).not.toContain(secret);
  });

  it("passes a browser report on without the visitor's address, the page's address or cookies", async () => {
    const response = await fromBrowser(envelope(dsn));
    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(response.headers.has("set-cookie")).toBe(false);

    expect(received).toHaveLength(1);
    expect(received[0]?.body).toContain("from the browser");
    expect(received[0]?.headers).toMatchObject({ "user-agent": "Mozilla/5.0 Test", origin: "https://web.example.test" });
    expect(JSON.stringify(received[0]?.headers)).not.toMatch(/198\.51\.100\.23|172\.70|signature|sessioncookie/);
  });

  it("is no open relay: only envelopes for our own DSN, of a sensible size", async () => {
    expect((await fromBrowser(envelope("http://other@127.0.0.1:1/7"))).status).toBe(403);
    expect((await fromBrowser("not an envelope")).status).toBe(400);
    expect((await fromBrowser(envelope(dsn), { "content-length": String(2 * 1024 * 1024) })).status).toBe(413);
    expect(received).toEqual([]);
  });
});
