// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCsp, createNonce, cspHeaderName, cspMode, readImgOrigins, warnAboutCspConfig } from "./csp";

afterEach(() => {
  vi.restoreAllMocks();
});

const production = { nonce: "bm9uY2U=", mode: "enforce" as const, imgOrigins: ["https://api.example.test"], dev: false };

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...values] = directive.split(" ");
      return [name, values.join(" ")];
    }),
  );
}

describe("the Content Security Policy", () => {
  it("is the policy of the security design in production", () => {
    expect(buildCsp(production)).toBe(
      "default-src 'self'; script-src 'self' 'nonce-bm9uY2U=' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https://api.example.test; font-src 'self'; connect-src 'self'; media-src 'self'; " +
        "worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; " +
        "base-uri 'self'; form-action 'self'; upgrade-insecure-requests; report-uri /csp-report; report-to csp",
    );
  });

  it("allows eval and the refresh socket only in development", () => {
    const dev = directives(buildCsp({ ...production, dev: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
    expect(dev.get("connect-src")).toBe("'self' ws:");
    expect(dev.has("upgrade-insecure-requests")).toBe(false);
    expect(buildCsp(production)).not.toContain("unsafe-eval");
  });

  it("switches the header name with CSP_MODE and enforces unless it says report-only", () => {
    expect(cspHeaderName(cspMode({ CSP_MODE: "report-only" }))).toBe("Content-Security-Policy-Report-Only");
    expect(cspHeaderName(cspMode({ CSP_MODE: " Report-Only " }))).toBe("Content-Security-Policy-Report-Only");
    for (const value of [undefined, "", "enforce", "off", "reportonly"]) {
      expect(cspHeaderName(cspMode({ CSP_MODE: value }))).toBe("Content-Security-Policy");
    }
  });

  it("leaves upgrade-insecure-requests out of a report-only policy, which browsers ignore there", () => {
    expect(buildCsp({ ...production, mode: "report-only" })).not.toContain("upgrade-insecure-requests");
  });

  it("makes a new nonce every time, in the form Next.js reads back", () => {
    const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});

describe("CSP_IMG_ORIGINS", () => {
  it("adds each origin once, without its path", () => {
    expect(readImgOrigins({ NODE_ENV: "production", CSP_IMG_ORIGINS: "https://api.example.test/, https://photos.s3.me-central-1.amazonaws.com/a/b , https://api.example.test" })).toEqual({
      origins: ["https://api.example.test", "https://photos.s3.me-central-1.amazonaws.com"],
      ignored: [],
    });
  });

  it("leaves out what is not an http(s) origin, so a value cannot add a directive, and says so at start", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const env = { NODE_ENV: "production", CSP_IMG_ORIGINS: "https://ok.example.test,*,data:,api.example.test,https://x.test; script-src *" };
    const { origins, ignored } = readImgOrigins(env);
    expect(origins).toEqual(["https://ok.example.test"]);
    expect(ignored).toEqual(["*", "data:", "api.example.test", "https://x.test; script-src *"]);
    warnAboutCspConfig(env);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("CSP_IMG_ORIGINS: 4 entries are not an http(s) origin");
  });

  it("says nothing when every entry is an origin", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    warnAboutCspConfig({ NODE_ENV: "production", CSP_IMG_ORIGINS: "https://api.example.test" });
    expect(warn).not.toHaveBeenCalled();
  });

  it("allows the local API's photos in development only", () => {
    expect(readImgOrigins({ NODE_ENV: "development" }).origins).toEqual(["http://localhost:8000"]);
    expect(readImgOrigins({ NODE_ENV: "development", API_INTERNAL_URL: "http://127.0.0.1:9000" }).origins).toEqual(["http://127.0.0.1:9000"]);
    expect(readImgOrigins({ NODE_ENV: "production", API_INTERNAL_URL: "http://127.0.0.1:8081" }).origins).toEqual([]);
  });
});
