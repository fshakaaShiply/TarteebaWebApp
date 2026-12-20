import { AdminApiError } from "../client";

/*
 * The re-entry of A13 (P6-X06, P6-X35, L-W2-01): the acting person's current password and, when they have two-factor on,
 * the six-digit code. It travels in the body of the one request that needs it and nowhere else: never in a URL, a query
 * key, a mutation's variables (React Query keeps those in its cache), storage, a log or an error report. The dialog that
 * asks for it keeps both in component state and clears them after every answer.
 */
export type Reentry = { current_password: string; two_factor_code?: string };

/** The body fields of a re-entry (nothing when there is none), as the API names them. */
export function reentryBody(reentry: Reentry | null | undefined): { current_password?: string; two_factor_code?: string } {
  if (!reentry) return {};
  const code = reentry.two_factor_code?.trim();
  return { current_password: reentry.current_password, ...(code ? { two_factor_code: code } : {}) };
}

/** The four answers that belong to the re-entry dialog's own fields. */
export const REENTRY_FIELD_CODES = ["INVALID_PASSWORD", "TWO_FACTOR_REQUIRED", "TWO_FACTOR_INVALID", "ACCOUNT_LOCKED"] as const;
export type ReentryFieldCode = (typeof REENTRY_FIELD_CODES)[number];

export function reentryFieldCode(error: unknown): ReentryFieldCode | null {
  return error instanceof AdminApiError && (REENTRY_FIELD_CODES as readonly string[]).includes(error.code) ? (error.code as ReentryFieldCode) : null;
}

/**
 * An answer that means "ask for the password (and the code), then send the same save again": the API found the re-entry
 * missing (A2-03 answers INVALID_PASSWORD even for one that was never sent).
 */
export function asksForReentry(error: unknown): boolean {
  return error instanceof AdminApiError && (error.code === "INVALID_PASSWORD" || error.code === "TWO_FACTOR_REQUIRED");
}

/** Six digits, Latin or Arabic-Indic, as people type them from an authenticator; the API gets Latin digits. */
export function cleanCode(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "")
    .slice(0, 6);
}
