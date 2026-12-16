import { forwardBrowserReport } from "@/lib/server/sentryTunnel";

// Same-origin Sentry tunnel (`tunnel` in src/instrumentation-client.ts). See src/lib/server/sentryTunnel.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return forwardBrowserReport(request);
}
