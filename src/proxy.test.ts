// @vitest-environment node
import { getScriptNonceFromHeader } from "next/dist/server/app-render/get-script-nonce-from-header";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CSP_MODE", "");
  vi.stubEnv("CSP_IMG_ORIGINS", "https://api.example.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function run(path: string, headers: Record<string, string> = {}) {
  const response = proxy(new NextRequest(`https://web.example.test${path}`, { headers }));
  // NextResponse.next({ request }) hands the request headers to the page in x-middleware-request-*.
  const forPage = (name: string) => response.headers.get(`x-middleware-request-${name}`);
  return { response, forPage };
}

describe("the proxy before every page", () => {
  it("gives the page and the browser the same policy, with a nonce Next.js can read", () => {
    const { response, forPage } = run("/policies/terms");
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("img-src 'self' data: blob: https://api.example.test;");
    expect(policy).not.toContain("unsafe-eval");
    expect(forPage("content-security-policy")).toBe(policy);
    expect(policy).toContain(`'nonce-${getScriptNonceFromHeader(policy)}'`);
    expect(response.headers.get("content-security-policy-report-only")).toBeNull();
    expect(response.headers.get("reporting-endpoints")).toBe('csp="/csp-report"');
  });

  it("makes a new nonce for every request", () => {
    const nonce = () => getScriptNonceFromHeader(run("/").response.headers.get("content-security-policy") ?? "");
    expect(nonce()).toBeTruthy();
    expect(nonce()).not.toBe(nonce());
  });

  it("only reports with CSP_MODE=report-only, and Next.js still gets the nonce", () => {
    vi.stubEnv("CSP_MODE", "report-only");
    const { response, forPage } = run("/admin/login");
    expect(response.headers.get("content-security-policy")).toBeNull();
    const policy = response.headers.get("content-security-policy-report-only");
    expect(policy).toContain("'strict-dynamic'");
    expect(forPage("content-security-policy-report-only")).toBe(policy);
  });

  it.each(["", "report-only"])("never lets the client choose the nonce of the page (CSP_MODE '%s')", (mode) => {
    vi.stubEnv("CSP_MODE", mode);
    const { forPage } = run("/", {
      "content-security-policy": "script-src 'nonce-attacker'",
      "content-security-policy-report-only": "script-src 'nonce-attacker'",
    });
    expect(`${forPage("content-security-policy")} ${forPage("content-security-policy-report-only")}`).not.toContain("attacker");
  });

  it("passes the page its other request headers (cookies, language)", () => {
    const { forPage } = run("/help", { cookie: "NEXT_LOCALE=ar", "accept-language": "ar" });
    expect(forPage("cookie")).toBe("NEXT_LOCALE=ar");
    expect(forPage("accept-language")).toBe("ar");
  });

  it.each(["/admin", "/admin/login", "/admin/customers?q=x", "/driver", "/driver/trips/1"])("keeps %s out of search engines", (path) => {
    expect(run(path).response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it.each(["/", "/policies/privacy", "/payment/result?payment=1", "/administration", "/drivers-wanted", "/help/admin"])("says nothing about indexing on %s", (path) => {
    expect(run(path).response.headers.get("x-robots-tag")).toBeNull();
  });
});

describe("the paths the proxy runs for", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it.each([
    "/", "/admin", "/admin/login", "/driver/trips", "/policies/terms?lang=ar", "/payment/result?payment=1", "/help", "/robots.txt",
    // Not the excluded paths, only names that begin with them.
    "/backend-guide", "/monitoring-tips", "/csp-report-help", "/favicon.icon",
  ])("%s gets the policy", (url) => {
    expect(matches(url)).toBe(true);
  });

  it.each(["/_next/static/chunks/a.js", "/_next/image?url=x", "/favicon.ico", "/backend/api/v1/admin/me", "/backend/sanctum/csrf-cookie", "/monitoring", "/csp-report"])("%s does not", (url) => {
    expect(matches(url)).toBe(false);
  });
});
