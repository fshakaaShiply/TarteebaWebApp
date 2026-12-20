import { scrubText } from "@/lib/sentryScrub";

/*
 * Browsers' reports of the Content Security Policy (src/app/csp-report/route.ts): one JSON line per violation on stdout
 * (PM2 → /var/log/tarteeba/web.out.log), with nothing a page's address can carry beyond its path. Anyone can post here,
 * so every field is cut down to what it may hold before it is logged.
 *
 *   {"csp":"script-src-elem","blocked":"https://example.com","page":"/admin/login"}
 */

/** A report holds a few short fields; the policy itself is the longest. */
export const MAX_REPORT_BYTES = 8 * 1024;
/** The Reporting API sends several at once; the rest of a longer batch repeats the first. */
const MAX_REPORTS_PER_REQUEST = 10;
const MAX_PATH_LENGTH = 200;

export type CspViolation = { csp: string; blocked: string; page: string };

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** "script-src-elem" from the effective directive, or the first word of the violated one. */
function directive(value: string): string {
  return /^[a-z][a-z-]{0,39}/.exec(value.trim().toLowerCase())?.[0] ?? "unknown";
}

/** The origin of a blocked address, the scheme alone of one without a host (data, blob), or the browser's keyword. */
function blocked(value: string): string {
  const raw = value.trim();
  try {
    const url = new URL(raw);
    return url.host !== "" && url.origin !== "null" ? url.origin.slice(0, MAX_PATH_LENGTH) : url.protocol.replace(/:$/, "").slice(0, 40);
  } catch {
    return /^[a-z][a-z-]{0,39}$/i.test(raw) ? raw.toLowerCase() : "unknown";
  }
}

/** The path of the page, never its query string (signed links, searches) or its host. */
function page(value: string): string {
  try {
    return scrubText(new URL(value).pathname).slice(0, MAX_PATH_LENGTH);
  } catch {
    return "unknown";
  }
}

/** The violations of one request body: `application/csp-report` (one) or `application/reports+json` (a list). */
export function readCspReports(body: unknown): CspViolation[] {
  if (Array.isArray(body)) {
    return body
      .filter((entry): entry is Fields => isFields(entry) && entry.type === "csp-violation" && isFields(entry.body))
      .slice(0, MAX_REPORTS_PER_REQUEST)
      .map((entry) => {
        const report = entry.body as Fields;
        return {
          csp: directive(text(report.effectiveDirective)),
          blocked: blocked(text(report.blockedURL)),
          page: page(text(report.documentURL) || text(entry.url)),
        };
      });
  }
  const report = isFields(body) ? body["csp-report"] : null;
  if (!isFields(report)) return [];
  return [
    {
      csp: directive(text(report["effective-directive"]) || text(report["violated-directive"])),
      blocked: blocked(text(report["blocked-uri"])),
      page: page(text(report["document-uri"])),
    },
  ];
}

/** The body as text, or null when it is longer than `limit` bytes; reading stops there whatever Content-Length says. */
export async function readLimitedText(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
}
