import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, createNonce, cspHeaderName, cspMode, CSP_REPORT_GROUP, CSP_REPORT_PATH, readImgOrigins } from "@/lib/server/csp";

/*
 * Runs before every page (Next.js 16 "proxy"; Phase 6, security §3.2): a fresh Content Security Policy per request, and
 * X-Robots-Tag on the staff and driver areas. It decides nothing about access: the API is the gate. The transport and
 * browser-policy headers (HSTS, nosniff, X-Frame-Options, Referrer-Policy …) are nginx's, so no header has two owners.
 */

const CSP_HEADERS = ["content-security-policy", "content-security-policy-report-only"] as const;

/** /admin, /driver and everything under them; not a customer page whose name only starts the same. */
const NOT_INDEXED = /^\/(?:admin|driver)(?:\/|$)/;

export function proxy(request: NextRequest): NextResponse {
  const mode = cspMode();
  const header = cspHeaderName(mode);
  const policy = buildCsp({
    nonce: createNonce(),
    mode,
    imgOrigins: readImgOrigins().origins,
    dev: process.env.NODE_ENV !== "production",
  });

  // Next.js takes the nonce for its script tags from this request header, so a value the client sent must not stay.
  const requestHeaders = new Headers(request.headers);
  for (const name of CSP_HEADERS) requestHeaders.delete(name);
  requestHeaders.set(header, policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(header, policy);
  response.headers.set("Reporting-Endpoints", `${CSP_REPORT_GROUP}="${CSP_REPORT_PATH}"`);
  if (NOT_INDEXED.test(request.nextUrl.pathname)) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

// Every path except Next's static files and image optimizer, the favicon, the API proxy (apiProxy.ts sets its own
// headers), the Sentry tunnel and the report sink. Each name ends at its own boundary, so /monitoring-tips would be a
// page like any other. Next.js reads this at build time: it must stay a literal.
export const config = {
  matcher: ["/((?!_next/static/|_next/image(?:/|$)|favicon\\.ico$|backend/|monitoring$|csp-report$).*)"],
};
