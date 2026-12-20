import { MAX_REPORT_BYTES, readCspReports, readLimitedText } from "@/lib/server/cspReport";

// Where browsers report violations of the Content Security Policy (src/lib/server/csp.ts). POST only; nginx limits it
// per client (zone tarteeba_csp). See src/lib/server/cspReport.ts for what is logged.
export const dynamic = "force-dynamic";

const REPORT_TYPES = ["application/csp-report", "application/reports+json"];

export async function POST(request: Request): Promise<Response> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!REPORT_TYPES.includes(type)) return new Response(null, { status: 415 });

  const body = await readLimitedText(request, MAX_REPORT_BYTES);
  if (body === null) return new Response(null, { status: 413 });

  let report: unknown;
  try {
    report = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  for (const violation of readCspReports(report)) console.log(JSON.stringify(violation));
  return new Response(null, { status: 204 });
}
