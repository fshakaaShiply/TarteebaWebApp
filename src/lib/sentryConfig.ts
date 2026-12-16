/*
 * Where this app's error reports go (Phase 6, security §3.9). `SENTRY_DSN` is the server's key, read at run time;
 * `NEXT_PUBLIC_SENTRY_DSN` is the browser's, put into the bundle by the build. An empty one switches its side off.
 * `NEXT_PUBLIC_APP_ENV` ("staging", "production") comes from scripts/deploy-web.sh: NODE_ENV is "production" on both.
 */

/** The browser sends its reports to our own origin (the policy allows no other), which passes them on. */
export const SENTRY_TUNNEL_PATH = "/monitoring";

function trimmed(value: string | undefined): string | null {
  return value?.trim() || null;
}

export function browserSentryDsn(): string | null {
  return trimmed(process.env.NEXT_PUBLIC_SENTRY_DSN);
}

/** The server's own DSN first (the browser's when only that one is set), then any other the tunnel lets through. */
export function serverSentryDsns(): string[] {
  const dsns = [trimmed(process.env.SENTRY_DSN), browserSentryDsn()].filter((dsn): dsn is string => dsn !== null);
  return [...new Set(dsns)];
}

export function sentryEnvironment(): string {
  return trimmed(process.env.NEXT_PUBLIC_APP_ENV) ?? process.env.NODE_ENV;
}
