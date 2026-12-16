import { DEV_API_ORIGIN } from "./apiProxy";

/*
 * The Content Security Policy of every page (Phase 6, security P6-S07), built per request in src/proxy.ts. Next.js
 * injects inline bootstrap scripts, so the policy carries a fresh nonce: Next reads it from the request header and
 * stamps its own script tags with it; a script tag without the nonce of its own response does not run.
 *
 *   CSP_MODE          "report-only" = violations are only reported to /csp-report (the first week on staging);
 *                     anything else, or nothing = the policy is enforced
 *   CSP_IMG_ORIGINS   comma list of the other origins our pages show pictures from (signed photo URLs): the API origin,
 *                     in production the private bucket's origin
 *
 * Both are read at request time, so changing them needs a restart, not a build.
 */

type Env = Record<string, string | undefined>;

export type CspMode = "enforce" | "report-only";

/** Where browsers send violations (src/app/csp-report/route.ts), and its name in the Reporting-Endpoints header. */
export const CSP_REPORT_PATH = "/csp-report";
export const CSP_REPORT_GROUP = "csp";

export function cspMode(env: Env = process.env): CspMode {
  return env.CSP_MODE?.trim().toLowerCase() === "report-only" ? "report-only" : "enforce";
}

export function cspHeaderName(mode: CspMode): "Content-Security-Policy" | "Content-Security-Policy-Report-Only" {
  return mode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}

/** 128 random bits in base64, the form Next.js accepts (get-script-nonce-from-header.js). */
export function createNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
}

/**
 * The origins of CSP_IMG_ORIGINS and the entries that are none. Only `scheme://host[:port]` of an http(s) URL gets into
 * the policy, so a mistyped value can neither end the directive early nor add another one.
 */
export function readImgOrigins(env: Env = process.env): { origins: string[]; ignored: string[] } {
  const entries = (env.CSP_IMG_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  const origins = new Set<string>();
  const ignored: string[] = [];
  for (const entry of entries) {
    const origin = httpOrigin(entry);
    if (origin) origins.add(origin);
    else ignored.push(entry);
  }
  // Local development: the API serves the photos itself, so a checkout without the key still shows them.
  if (entries.length === 0 && env.NODE_ENV !== "production") origins.add(httpOrigin(env.API_INTERNAL_URL) ?? DEV_API_ORIGIN);
  return { origins: [...origins], ignored };
}

function httpOrigin(value: string | undefined): string | null {
  try {
    const url = new URL(value ?? "");
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return /^https?:\/\/[A-Za-z0-9.*\-[\]:]+$/.test(url.origin) ? url.origin : null;
  } catch {
    return null;
  }
}

export type CspOptions = {
  nonce: string;
  mode: CspMode;
  imgOrigins: readonly string[];
  /** Not a production build: React's refresh needs eval and a WebSocket. */
  dev: boolean;
};

export function buildCsp({ nonce, mode, imgOrigins, dev }: CspOptions): string {
  const directives: string[][] = [
    ["default-src", "'self'"],
    // 'strict-dynamic': the chunks our own scripts load run too; browsers that know it ignore 'self' here.
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // React style attributes and Radix's positioning and scroll lock need it; a style cannot run code.
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:", ...imgOrigins],
    ["font-src", "'self'"],
    // The browser calls only this origin: /backend, /monitoring (Sentry) and the pages themselves.
    ["connect-src", "'self'", ...(dev ? ["ws:"] : [])],
    ["media-src", "'self'"],
    ["worker-src", "'self'", "blob:"],
    ["manifest-src", "'self'"],
    ["object-src", "'none'"],
    ["frame-src", "'none'"],
    ["frame-ancestors", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
  ];
  // Browsers ignore it in a report-only policy (with a console warning), and in development it would turn the http
  // and ws addresses of `pnpm dev` (a phone on the local network) into https.
  if (mode === "enforce" && !dev) directives.push(["upgrade-insecure-requests"]);
  // report-to names the endpoint of the Reporting-Endpoints header; report-uri serves the browsers without it.
  directives.push(["report-uri", CSP_REPORT_PATH], ["report-to", CSP_REPORT_GROUP]);
  return directives.map((directive) => directive.join(" ")).join("; ");
}

/** Server start (src/instrumentation.ts): says which entries of CSP_IMG_ORIGINS the policy leaves out. */
export function warnAboutCspConfig(env: Env = process.env): void {
  const { ignored } = readImgOrigins(env);
  if (ignored.length > 0) {
    console.warn(`[startup] CSP_IMG_ORIGINS: ${ignored.length} entr${ignored.length === 1 ? "y is" : "ies are"} not an http(s) origin and left out of the policy: ${ignored.join(", ")}`);
  }
}
