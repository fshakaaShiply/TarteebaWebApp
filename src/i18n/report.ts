import * as Sentry from "@sentry/nextjs";
import type { IntlError } from "next-intl";

/*
 * A message that is missing or cannot be formatted shows its fallback on screen (P6-U06), and tests fail on it; in
 * production it is reported once per problem as a Sentry warning. Nothing but our own texts goes in: the error code
 * and the message of IntlError (the key, or the ICU message with the argument names, never a value).
 */

const reported = new Set<string>();

/** The text of a problem (IntlError.message starts with its code), the same for the report and the test recorder. */
export function describeIntlError(error: IntlError): string {
  return error.message.replace(/\s+/g, " ").slice(0, 300);
}

export function reportIntlError(error: IntlError): void {
  const text = describeIntlError(error);
  if (reported.has(text)) return;
  reported.add(text);
  Sentry.captureMessage(`Message problem ${text}`, "warning");
}

/** For tests: forget what was reported. */
export function resetIntlReports(): void {
  reported.clear();
}
