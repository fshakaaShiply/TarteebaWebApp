import type { Breadcrumb, BrowserOptions, ErrorEvent } from "@sentry/nextjs";

/*
 * What error reports may carry (Phase 6, security P6-S19, §3.9): the same rule set as the API's log and Sentry scrubber
 * (TarteebaBackendApp app/Support/Logging/PersonalData.php and SentryScrubber.php), used by the server SDK
 * (src/instrumentation.ts) and the browser SDK (src/instrumentation-client.ts). Change both repos together.
 *
 * Two layers: `SENTRY_PRIVACY.dataCollection` keeps the SDK from collecting cookies, headers, bodies, query strings,
 * the visitor's address and variable values at all; the callbacks scrub the texts that remain (messages, addresses,
 * breadcrumbs). Rules for a text, in order:
 *   1. signed-URL parameters X-Amz-Signature, X-Amz-Credential, X-Amz-Security-Token and signature → "[scrubbed]";
 *   2. E.164 numbers +\d{8,15}, also percent-encoded (%2B…) → the prefix as written, "…" and the last four digits;
 *   3. e-mail addresses (the "@" also as %40) → the first character, "…", the "@", the domain;
 *   4. query parameters token, code, email, phone, password and the search terms q, search → "[filtered]";
 *   5. "Bearer <token>" → "Bearer [filtered]";
 *   6. 13–19-digit runs passing the Luhn check → "[REDACTED]", never inside a UUID or a hexadecimal token.
 * Two more that only a browser needs, so the API does not have them:
 *   - the parameter next of the sign-in and two-factor pages → "[filtered]": it holds the address the visitor came from,
 *     percent-encoded with its own search ("%3Fsearch%3DLayla%2BHassan"), which rules 2 to 4 cannot read;
 *   - the SDK's description of a page element, "[HTMLElement: button[aria-label="Open Layla Hassan"]]" → without the
 *     element's words (withoutElementWords below).
 * Applying them twice gives the same text.
 */

export const SCRUBBED = "[scrubbed]";
export const FILTERED = "[filtered]";
export const REDACTED = "[REDACTED]";

/** Longer than any message or address we report; a text past it is replaced, never sent unread. */
const MAX_TEXT_LENGTH = 100_000;
const MAX_DEPTH = 10;

/** RFC 5322 atext and the dot, less the characters that end a value in a URL or a quoted string (& ' / = ?). */
const LOCAL_PART = "A-Za-z0-9._%+\\-!#$*^`{|}~";
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9\\-]*[A-Za-z0-9])?";

const SIGNED_URL_PARAMETERS = /(?<![A-Za-z0-9_-])(X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|signature)=[^&\s"'<>#]*/gi;
const PHONE = /(\+|%2B)(\d{8,15})(?!\d)/gi;
const EMAIL = new RegExp(`(?<![${LOCAL_PART}])([${LOCAL_PART}]+)(@|%40)(${LABEL}(?:\\.${LABEL})*\\.[A-Za-z]{2,})`, "g");
const FILTERED_PARAMETERS = /((?:^|[?&])(?:token|code|email|phone|password|q|search|next)=)(?!\[scrubbed\]|\[filtered\])[^&\s"'<>#]*/gi;
const BEARER = /\b(Bearer)\s+(?!\[filtered\])[A-Za-z0-9\-._~+/|=]+/gi;
const UUID_OR_CARD =
  /([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})|(?<![0-9A-Fa-f])(?:\d[ -]?){12,18}\d(?![0-9A-Fa-f])/g;

/** Keys (lower case, separators removed) whose values are secrets wherever they appear. */
const SECRET_KEYS = new Set([
  "password", "passwordconfirmation", "currentpassword", "newpassword", "token", "accesstoken", "refreshtoken",
  "secret", "authorization", "cookie", "twofactorcode", "twofactorsecret", "otp", "signature",
]);

/** Keys whose values are identifiers, kept verbatim: one that looks like a card number is still an identifier. */
const ID_KEYS = new Set([
  "requestid", "jobid", "uuid", "traceid", "spanid",
  "providereventid", "gatewayref", "gatewaypaymentref", "gatewaysessionref", "paymentref", "sessionref", "merchantref",
  "refundref", "gatewayrefundref", "attemptref",
]);

/** The request headers an event keeps: nothing that names the visitor or carries a credential. */
export const KEPT_HEADERS = [
  "accept", "accept-language", "content-length", "content-type", "host", "idempotency-key", "if-match", "user-agent",
  "x-background-poll", "x-request-id",
];

function normalizedKey(key: string): string {
  return key.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

export function isSecretKey(key: string): boolean {
  return SECRET_KEYS.has(normalizedKey(key));
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * The SDK describes a page element by its path, tag, id, classes and these attributes. aria-label, title and alt name
 * the customer or the worker of a row ("Open Layla Hassan"), and no rule knows a name, so they go; the rest stays. After
 * a value comes another attribute, the next element, the end of the "[HTMLElement: …]" or the end of the text; a `"]`
 * before anything else belongs to the words.
 */
function withoutElementWords(description: string): string {
  return description.replace(/\[(?:aria-label|title|alt)="[^]*?(?:"\](?=\[(?:type|name|title|alt)="| > |\]|$)|$)/g, "");
}

export function scrubText(text: string): string {
  if (text === "") return text;
  if (text.length > MAX_TEXT_LENGTH) return `[unscrubbable ${text.length} characters]`;
  // The arguments of a failed event listener, a promise rejected with an event, console lines.
  const readable = text.includes("[HTMLElement: ") ? withoutElementWords(text) : text;
  return readable
    .replace(SIGNED_URL_PARAMETERS, `$1=${SCRUBBED}`)
    .replace(PHONE, (_match, prefix: string, digits: string) => `${prefix}…${digits.slice(-4)}`)
    .replace(EMAIL, (match, local: string, at: string, domain: string) => {
      const [, escapes = "", first = ""] = /^((?:%[0-9A-Fa-f]{2})*)([^]?)/.exec(local) ?? [];
      // Nothing but escapes ("%22%40example.com") is no address.
      return first === "" ? match : `${escapes}${first}…${at}${domain}`;
    })
    .replace(FILTERED_PARAMETERS, `$1${FILTERED}`)
    .replace(BEARER, `$1 ${FILTERED}`)
    .replace(UUID_OR_CARD, (match, uuid: string | undefined) => (uuid === undefined && passesLuhn(match.replace(/\D/g, "")) ? REDACTED : match));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A value of an event: texts scrubbed, lists and objects walked, values under secret keys filtered, ids kept. */
export function scrubValue(value: unknown, key?: string, depth = 0): unknown {
  if (key !== undefined && value !== null && value !== undefined && isSecretKey(key)) return FILTERED;
  if (key !== undefined && ID_KEYS.has(normalizedKey(key)) && (typeof value === "string" || typeof value === "number")) return value;
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value) || isPlainObject(value)) {
    if (depth >= MAX_DEPTH) return FILTERED;
    if (Array.isArray(value)) return value.map((item) => scrubValue(item, undefined, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, scrubValue(item, name, depth + 1)]));
  }
  return value;
}

/** When a breadcrumb is recorded: its own texts. Deeper values follow in scrubEvent(), once the SDK has flattened them. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const clean: Breadcrumb = { ...breadcrumb };
  if (typeof clean.message === "string") {
    // Clicks and keys: the whole message is the element's description.
    clean.message = scrubText(clean.category?.startsWith("ui.") ? withoutElementWords(clean.message) : clean.message);
  }
  if (clean.data) {
    clean.data = Object.fromEntries(
      Object.entries(clean.data).map(([name, value]) => [name, typeof value === "string" || isSecretKey(name) ? scrubValue(value, name) : value]),
    );
  }
  return clean;
}

type Frame = { filename?: string; abs_path?: string; vars?: unknown };

/**
 * The file of a frame can be the page's own address (an inline script, an error without a stack). What follows "?" or
 * "#" never helps to find the code, and there it is what the visitor searched for.
 */
function scrubFile(address: string): string {
  return scrubText(address.replace(/[?#][^]*$/, ""));
}

/** The argument values of a frame go, and its file keeps only its path. */
function scrubFrames(frames: Frame[] | undefined): void {
  for (const frame of frames ?? []) {
    delete frame.vars;
    if (frame.filename !== undefined) frame.filename = scrubFile(frame.filename);
    if (frame.abs_path !== undefined) frame.abs_path = scrubFile(frame.abs_path);
  }
}

/** Everything an error event carries as text, before it leaves the browser or the server. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.message !== undefined) event.message = scrubText(event.message);
  if (event.logentry) event.logentry = scrubValue(event.logentry) as ErrorEvent["logentry"];
  if (event.transaction !== undefined) event.transaction = scrubText(event.transaction);

  for (const exception of event.exception?.values ?? []) {
    if (exception.value !== undefined) exception.value = scrubText(exception.value);
    if (exception.mechanism?.data) exception.mechanism.data = scrubValue(exception.mechanism.data) as typeof exception.mechanism.data;
    scrubFrames(exception.stacktrace?.frames);
  }
  for (const thread of event.threads?.values ?? []) scrubFrames(thread.stacktrace?.frames);

  if (event.extra) event.extra = scrubValue(event.extra) as ErrorEvent["extra"];
  if (event.tags) event.tags = scrubValue(event.tags) as ErrorEvent["tags"];
  if (event.contexts) event.contexts = scrubValue(event.contexts) as ErrorEvent["contexts"];
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((breadcrumb) => {
      const clean = scrubBreadcrumb(breadcrumb);
      return clean.data ? { ...clean, data: scrubValue(clean.data) as Breadcrumb["data"] } : clean;
    });
  }

  if (event.request) {
    const { url, method, query_string: query, headers } = event.request;
    event.request = {
      ...(url !== undefined ? { url: scrubText(url) } : {}),
      ...(method !== undefined ? { method } : {}),
      ...(query !== undefined ? { query_string: scrubValue(query) as typeof query } : {}),
      ...(headers
        ? {
            headers: Object.fromEntries(
              Object.entries(headers)
                .filter(([name]) => KEPT_HEADERS.includes(name.toLowerCase()))
                .map(([name, value]) => [name, scrubValue(value, name) as string]),
            ),
          }
        : {}),
    };
  }
  // We never name the visitor; whatever an integration put here (an address, an id) goes.
  delete event.user;
  return event;
}

type DataCollection = NonNullable<BrowserOptions["dataCollection"]>;

/**
 * The privacy half of both `Sentry.init` calls. SDK 11 collects everything unless told otherwise (its older
 * `sendDefaultPii: false` no longer exists), so every category is listed: `Required` makes the type check fail when an
 * update adds one. Performance tracing is off on purpose: spans do not pass `beforeSend`, so switching it on needs a
 * `beforeSendSpan` with these rules first.
 */
export const SENTRY_PRIVACY = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { allow: KEPT_HEADERS }, response: false },
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 5,
  } satisfies Required<DataCollection>,
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
  /** No trace headers on our own requests: the API has its own project and its own request ids. */
  tracePropagationTargets: [] as string[],
};
