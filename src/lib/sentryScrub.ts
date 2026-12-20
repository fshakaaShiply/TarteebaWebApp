import type { Breadcrumb, BrowserOptions, ErrorEvent } from "@sentry/nextjs";

type EventHint = Parameters<NonNullable<BrowserOptions["beforeSend"]>>[1];

/*
 * What error reports may carry (Phase 6, security P6-S19, §3.9): the same rule set as the API's log and Sentry scrubber
 * (TarteebaBackendApp app/Support/Logging/PersonalData.php and SentryScrubber.php) and the app's (TarteebaMobileApp
 * src/lib/sentryScrub.ts), used by the server SDK (src/instrumentation.ts) and the browser SDK
 * (src/instrumentation-client.ts). Change the three repos together.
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
 *
 * No rule knows a name or an address, so what can be an API answer is left out (ruling L-FE-05, as in the app):
 *   - something thrown that is no Error: an object keeps the names of its fields, a list or anything else is "[object]";
 *   - the values handed to console.*; the line keeps the text the SDK made of them ("could not read [object Object]");
 *   - an object or a list in the place of a text → "[object]". null, a number and a boolean stay, as text;
 *   - the type of an exception that does not read like a class name → "Error".
 * These rules hold for every exception of a report, causes included.
 *
 * Where the app does it differently:
 *   - it replaces every id; here request ids, payment references and the host of an address stay (L-FE-03): support works
 *     with them, and only the store forms of the app promise "not linked to the user";
 *   - this SDK (and Next.js, for an object thrown on the server) writes an object in the place of a text as JSON, so a
 *     text that is a JSON object or list counts as one;
 *   - the server SDK makes the text of a thrown object from its `name` and `message` (thrownText below);
 *   - a DOM event keeps its type and its elements, which say what failed to load or was clicked; its `detail` goes;
 *   - an AdminApiError is reported by its code. The app's ApiError has the code as its message already; here the message
 *     is the API's sentence, because screens show it;
 *   - an object in `cause` that is no Error needs no rule: this SDK leaves it out by itself.
 * A name in a text that somebody wrote (new Error(`No visit for ${name}`)) still passes: see CLAUDE.md, "Error reports".
 */

export const SCRUBBED = "[scrubbed]";
export const FILTERED = "[filtered]";
export const REDACTED = "[REDACTED]";
export const OBJECT = "[object]";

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

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The text in a place where the SDK's types promise one. Nothing of an object or a list stays, written out as JSON or not. */
function asText(value: unknown): string {
  if ((typeof value === "object" && value !== null) || typeof value === "function") return OBJECT;
  const text = String(value);
  return /^\s*[[{]/.test(text) && isJson(text) ? OBJECT : text;
}

/** TypeError, AbortError, WebAssembly.Exception. */
const CLASS_NAME = /^[A-Za-z_$][\w$.]*$/;

/** The type of an exception is the `name` of what was thrown, which can be anything when a library copied an answer onto an Error. */
function className(name: unknown): string {
  return typeof name === "string" && CLASS_NAME.test(name) ? name : "Error";
}

/** What the SDK reports as an Error (its is.js): also one from another window, which is no `instanceof`. */
function isError(value: unknown): value is Error {
  return value instanceof Error || /^\[object (?:Error|Exception|DOMException|WebAssembly\.Exception)\]$/.test(Object.prototype.toString.call(value));
}

/** `thrown`, its causes and the errors of an AggregateError. `found` also ends a chain that leads back to its start. */
function errorsOf(thrown: unknown, found = new Set<Error>()): Set<Error> {
  if (!isError(thrown) || found.has(thrown)) return found;
  found.add(thrown);
  errorsOf(thrown.cause, found);
  const { errors } = thrown as { errors?: unknown };
  if (Array.isArray(errors)) for (const error of errors) errorsOf(error, found);
  return found;
}

/** src/lib/admin/client.ts */
const API_ERROR = "AdminApiError";

/** The text of an exception. `text` is what the SDK made of the message of one of these errors. */
function errorText(name: unknown, text: unknown, errors: Iterable<Error>): string {
  for (const error of errors) {
    const { message, code } = error as { message: unknown; code?: unknown };
    // Also where another error repeats its sentence.
    if (error.name === API_ERROR && message === text) return scrubText(asText(code));
    // An answer of our API in the place of the text, { error: { code, message } }: the browser SDK takes the sentence out.
    if (isPlainObject(message) && isPlainObject(message.error) && message.error.message === text) return OBJECT;
  }
  return name === API_ERROR ? FILTERED : scrubText(asText(text));
}

/** The SDK writes an Error handed to console.* into the line as "name: message"; both follow the rules of an exception. */
function scrubConsoleErrors(line: string, values: unknown): string {
  const errors = Array.isArray(values) ? values.filter(isError) : [];
  return errors.reduce((clean, error) => {
    const { name, message } = error;
    if (!message) return clean.replace(`${name}`, () => className(name));
    return clean.replace(`${name}: ${message}`, () => `${className(name)}: ${errorText(name, message, errorsOf(error))}`);
  }, line);
}

/** When a breadcrumb is recorded: its own texts. Deeper values follow in scrubEvent(), once the SDK has flattened them. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const clean: Breadcrumb = { ...breadcrumb };
  const isConsole = clean.category === "console";
  if (clean.message !== undefined && clean.message !== null) {
    const message = asText(clean.message);
    if (isConsole) clean.message = scrubText(scrubConsoleErrors(message, clean.data?.arguments));
    // Clicks and keys: the whole message is the element's description.
    else clean.message = scrubText(clean.category?.startsWith("ui.") ? withoutElementWords(message) : message);
  }
  if (clean.data) {
    clean.data = Object.fromEntries(
      Object.entries(clean.data)
        .filter(([name]) => !(isConsole && name === "arguments"))
        .map(([name, value]) => [name, typeof value === "string" || isSecretKey(name) ? scrubValue(value, name) : value]),
    );
  }
  return clean;
}

type Frame = { filename?: string | null; abs_path?: string | null; vars?: unknown };

/**
 * The file of a frame can be the page's own address (an inline script, an error without a stack). What follows "?" or
 * "#" never helps to find the code, and there it is what the visitor searched for.
 */
function scrubFile(address: unknown): string {
  return scrubText(asText(address).replace(/[?#][^]*$/, ""));
}

/** The argument values of a frame go, and its file keeps only its path. A frame without a file can say so with null. */
function scrubFrames(frames: Frame[] | undefined): void {
  for (const frame of frames ?? []) {
    delete frame.vars;
    if (frame.filename) frame.filename = scrubFile(frame.filename);
    if (frame.abs_path) frame.abs_path = scrubFile(frame.abs_path);
  }
}

/** What the SDK reports of something thrown: the `error` of an ErrorEvent, an Error among the values of an object. */
function reported(thrown: unknown): unknown {
  const tag = Object.prototype.toString.call(thrown);
  if (tag === "[object ErrorEvent]") return (thrown as { error?: unknown }).error || thrown;
  if (tag === "[object Object]") return Object.values(thrown as object).find(isError) ?? thrown;
  return thrown;
}

/**
 * The text for something thrown that is no Error; undefined where the SDK's own text holds nothing of it. The SDK writes
 * a list out ("Layla Hassan,Villa 12"), and on the server an object's `name` and `message`.
 */
function thrownText(thrown: unknown): string | undefined {
  if (typeof thrown === "function") return OBJECT;
  // "Non-Error promise rejection captured with value: {…}"
  if (typeof thrown === "string") return asText(thrown) === OBJECT ? OBJECT : undefined;
  if (typeof thrown !== "object" || thrown === null || isError(thrown)) return undefined;
  // "Event `Event` (type=error) captured as promise rejection"
  if (thrown instanceof Event) return undefined;
  if (Object.prototype.toString.call(thrown) !== "[object Object]") return OBJECT;
  return "name" in thrown || "message" in thrown ? `Object captured as exception with keys: ${Object.keys(thrown).sort().join(", ")}` : undefined;
}

/** What the SDK writes of a DOM event: its type and its elements stay, the `detail` of a CustomEvent can be anything. */
function scrubDomEvent(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value) || typeof value.type !== "string" || typeof value.isTrusted !== "boolean") return undefined;
  const { type, isTrusted, ...rest } = value;
  // "[HTMLElement: body > img]", "[Window]". Any other target is an object.
  const elements = ["target", "currentTarget"].filter((key) => typeof rest[key] === "string");
  return { type: scrubText(type), ...Object.fromEntries(elements.map((key) => [key, scrubText(rest[key] as string)])), isTrusted };
}

/** The SDK copies an object that was thrown to `__serialized__`, and what a failed listener or timer was called with to `arguments`. */
function scrubExtra({ __serialized__: thrown, arguments: values, ...extra }: Record<string, unknown>): Record<string, unknown> {
  const thrownEvent = scrubDomEvent(thrown);
  const events = (Array.isArray(values) ? values : []).map(scrubDomEvent).filter((event) => event !== undefined);
  return {
    ...(scrubValue(extra) as Record<string, unknown>),
    ...(thrownEvent ? { __serialized__: thrownEvent } : {}),
    ...(events.length > 0 ? { arguments: events } : {}),
  };
}

/** Everything an error event carries as text, before it leaves the browser or the server. */
export function scrubEvent(event: ErrorEvent, hint?: EventHint): ErrorEvent {
  const thrown = reported(hint?.originalException);
  const exceptions = event.exception?.values ?? [];
  const text = thrownText(thrown);
  if (text !== undefined) {
    // The browser SDK also puts the text of a list here.
    if (event.message !== undefined) event.message = text;
    // The only one: the SDK looks for further exceptions in an Error alone.
    if (exceptions[0]) exceptions[0].value = text;
  }
  if (event.message !== undefined) event.message = scrubText(asText(event.message));
  if (event.logentry) event.logentry = scrubValue(event.logentry) as ErrorEvent["logentry"];
  if (event.transaction !== undefined) event.transaction = scrubText(asText(event.transaction));

  const errors = errorsOf(thrown);
  for (const exception of exceptions) {
    if (exception.value !== undefined) exception.value = errorText(exception.type, exception.value, errors);
    if (exception.type !== undefined) exception.type = className(exception.type);
    if (exception.mechanism?.data) exception.mechanism.data = scrubValue(exception.mechanism.data) as typeof exception.mechanism.data;
    scrubFrames(exception.stacktrace?.frames);
  }
  for (const thread of event.threads?.values ?? []) scrubFrames(thread.stacktrace?.frames);

  if (event.extra) event.extra = scrubExtra(event.extra);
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
      ...(url !== undefined ? { url: scrubText(asText(url)) } : {}),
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
