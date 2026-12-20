import type { Instrumentation } from "next";
import { SENTRY_PRIVACY } from "@/lib/sentryScrub";
import { SENTRY_TUNNEL_PATH, sentryEnvironment, serverSentryDsns } from "@/lib/sentryConfig";

// Runs once when a Next.js server starts (not during `next build`).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ assertApiOriginAtStartup }, { warnAboutCspConfig }] = await Promise.all([import("@/lib/server/apiProxy"), import("@/lib/server/csp")]);
  assertApiOriginAtStartup();
  warnAboutCspConfig();

  // Server errors go to Sentry with personal data removed (security §3.9). Without a DSN the SDK is not even loaded.
  const [dsn, ...browserDsns] = serverSentryDsns();
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    ...SENTRY_PRIVACY,
    dsn,
    environment: sentryEnvironment(),
    integrations: (defaults) => [
      // Errors only, as in the browser: no "release health". Every deploy names a release, and with one the SDK would
      // send a session for the server process and, every minute, a count of the requests it served.
      ...defaults.filter((integration) => integration.name !== "ProcessSession" && integration.name !== "Http"),
      // The SDK for Next.js swaps in the same integration without incoming request spans; this one also counts nothing.
      Sentry.httpIntegration({ disableIncomingRequestSpans: true, sessions: false }),
      // src/app/monitoring/route.ts answers the browser's envelopes, so the SDK must not take them first: it would pass
      // the visitor's address and the full address of the page on to Sentry.
      Sentry.serveTunnelIntegration({ path: SENTRY_TUNNEL_PATH, allowedDsns: browserDsns, intercept: false }),
    ],
  });
}

/** Errors of pages, Server Functions, Route Handlers and the proxy; Next.js calls it for each. */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || serverSentryDsns().length === 0) return;
  const { captureRequestError } = await import("@sentry/nextjs");
  captureRequestError(...args);
};
