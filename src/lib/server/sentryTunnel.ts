import { POST as forwardEnvelope } from "@sentry/nextjs/tunnel";
import { serverSentryDsns } from "@/lib/sentryConfig";

/*
 * Passes the browser's error reports on to Sentry (Phase 6, security §3.9). The policy's connect-src is 'self', so the
 * browser SDK posts its envelopes to /monitoring on this origin. The Sentry SDK does the forwarding and refuses every
 * envelope that is not for one of our own DSNs (src/instrumentation.ts names them); what we add is what it gets to see.
 * It would hand on the visitor's address (CF-Connecting-IP, X-Forwarded-For) and the full address of the page (Referer,
 * with its query string: signed links, searches), so it receives a copy of the request with only the headers below.
 */

/** An error report is a few KB; nginx lets 20 MB through for the admin's uploads. */
export const MAX_ENVELOPE_BYTES = 1024 * 1024;

/** The length (the SDK asks for it), the browser's name for grouping, and the origin for Sentry's allowed domains. */
const FORWARDED_HEADERS = ["content-length", "user-agent", "origin"];
/** What the browser SDK reads of the answer: how long to hold back. */
const ANSWERED_HEADERS = ["content-type", "retry-after", "x-sentry-rate-limits"];

function pick(headers: Headers, names: string[]): Headers {
  const out = new Headers();
  for (const name of names) {
    const value = headers.get(name);
    if (value !== null) out.set(name, value);
  }
  return out;
}

export async function forwardBrowserReport(request: Request): Promise<Response> {
  if (serverSentryDsns().length === 0) return new Response(null, { status: 404 });
  if (Number(request.headers.get("content-length")) > MAX_ENVELOPE_BYTES) return new Response(null, { status: 413 });

  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: pick(request.headers, FORWARDED_HEADERS),
    body: request.body,
    duplex: "half",
  };
  const answer = await forwardEnvelope(new Request(request.url, init));
  return new Response(answer.body, { status: answer.status, headers: pick(answer.headers, ANSWERED_HEADERS) });
}
