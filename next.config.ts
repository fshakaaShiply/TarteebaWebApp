import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// The admin /backend API proxy is a Route Handler (src/app/backend/[...path]/route.ts), not a rewrite: it reads
// API_INTERNAL_URL at request time and passes the admin's address, cookies and headers to the API.
// Response headers are not set here either: the policy and X-Robots-Tag come from src/proxy.ts, the rest from nginx.

const nextConfig: NextConfig = {
  // Self-contained server bundle for PM2 on the staging server (spec §23.4).
  output: "standalone",
  poweredByHeader: false,
  // Cache Components stays off: most screens are per-user and per-locale (cookie), so the
  // previous caching model keeps request-time rendering simple. Revisit for public pages.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Error reports (Phase 6, security §3.9). The build uploads source maps and names the release in Sentry only when
// SENTRY_AUTH_TOKEN is in its environment (with SENTRY_ORG and SENTRY_PROJECT); without it nothing here needs the
// network. `tunnelRoute` is left out on purpose: that tunnel would pass the visitor's address and the page's full
// address on to Sentry, so src/app/monitoring/route.ts is ours.
const uploadToSentry = Boolean(process.env.SENTRY_AUTH_TOKEN);

export default withSentryConfig(withNextIntl(nextConfig), {
  silent: !uploadToSentry,
  telemetry: false,
  sourcemaps: { upload: uploadToSentry, injectDebugIds: uploadToSentry },
  // scripts/deploy-web.sh passes the tag (or the commit) as SENTRY_RELEASE; the build runs outside the git checkout.
  release: { name: process.env.SENTRY_RELEASE || undefined, create: uploadToSentry, finalize: uploadToSentry, setCommits: false, deploy: false },
  // Sentry being unreachable must not stop a deploy.
  errorHandler: (error) => console.warn(`[sentry] ${error.message}`),
  // Errors only: no tracing code in the browser, no list of the admin's routes in the bundle, no patched packages.
  bundleSizeOptimizations: { excludeTracing: true, excludeDebugStatements: true },
  routeManifestInjection: false,
  buildTimeInstrumentation: false,
  suppressOnRouterTransitionStartWarning: true,
});
