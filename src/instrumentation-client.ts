import * as Sentry from "@sentry/nextjs";
import { config as configureZod } from "zod/v4/core";
import { browserSentryDsn, SENTRY_TUNNEL_PATH, sentryEnvironment } from "@/lib/sentryConfig";
import { SENTRY_PRIVACY } from "@/lib/sentryScrub";

// Runs in the browser before the app becomes interactive (Next.js "instrumentation-client").

// zod tries `new Function` to compile its parsers. The Content Security Policy refuses that, and the browser would
// report a violation for the attempt although zod catches it and works without.
configureZod({ jitless: true });

// Browser errors go to Sentry through our own origin with personal data removed (security §3.9). Without a DSN nothing
// is set up and nothing is sent.
const dsn = browserSentryDsn();
if (dsn) {
  Sentry.init({
    ...SENTRY_PRIVACY,
    dsn,
    environment: sentryEnvironment(),
    tunnel: SENTRY_TUNNEL_PATH,
    // Errors only: no visit counting ("release health" sends an envelope for every page view).
    integrations: (defaults) => defaults.filter((integration) => integration.name !== "BrowserSession"),
  });
}
