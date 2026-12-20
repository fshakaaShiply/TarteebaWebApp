"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { AdminApiError } from "../client";
import { describeAdminError } from "../errors";

/*
 * The error codes of the audit log routes in our own words (admin.audit.errors.*). AUDIT_PERIOD_TOO_LONG reads as the
 * API's own sentence: it comes in the request language and names the case (a period over 366 days, or a text search
 * over 31), which two fixed sentences of ours could not tell apart. Ours stands in only for an answer without one.
 * Everything else reads as every other admin error (admin.errors.*).
 */
export const AUDIT_ERROR_CODES = ["AUDIT_PERIOD_TOO_LONG"] as const;

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function describeAuditError(error: unknown, t: Translate, fallback: (error: unknown) => string): string {
  if (error instanceof AdminApiError && error.code === "AUDIT_PERIOD_TOO_LONG") {
    if (error.message && error.message !== error.code) return error.message;
    const days = error.details.max_days;
    return typeof days === "number" ? t("AUDIT_PERIOD_TOO_LONG", { days }) : t("AUDIT_PERIOD_TOO_LONG_plain");
  }
  return fallback(error);
}

export function isPeriodTooLong(error: unknown): boolean {
  return error instanceof AdminApiError && error.code === "AUDIT_PERIOD_TOO_LONG";
}

/** `(error) => text` for the audit log's reads and for its export. */
export function useAuditError(): (error: unknown) => string {
  const t = useTranslations("admin.audit.errors");
  const shared = useTranslations("admin.errors");
  return useCallback(
    (error: unknown) => describeAuditError(error, t as unknown as Translate, (e) => describeAdminError(e, shared as unknown as Translate)),
    [t, shared],
  );
}
