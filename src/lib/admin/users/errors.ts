"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { AdminApiError } from "../client";
import { describeAdminError } from "../errors";

/*
 * The error codes of the A13 routes of API slice A2 (admin.users.errors.*). The API words each of them in the request
 * language and the web shows that sentence; ours stands in for an answer without one (the error then carries its code
 * as its message). Two are always ours because they name what the answer's details hold: ROLE_IN_USE (how many people
 * and which setting) and ROLES_LIMIT_REACHED (the number). The four of the re-entry have their own sentence at their
 * field (admin.errors.*), see ReentryDialog. A code is never shown raw and never translated by a table of ours.
 */
export const USERS_ERROR_CODES = [
  "CANNOT_TARGET_SELF",
  "PERMISSION_RESERVED",
  "ROLE_NOT_FOUND",
  "ROLES_LIMIT_REACHED",
  "ROLE_SEEDED",
  "ROLE_IN_USE",
  "INVITATION_NOT_PENDING",
  "INVITATION_PENDING",
  "STAFF_USER_SUSPENDED",
] as const;

type Translate = (key: string, values?: Record<string, string | number>) => string;

const SETTING_TWO_FACTOR_ROLES = "auth.two_factor_required_roles";

export function describeUsersError(error: unknown, t: Translate, fallback: (error: unknown) => string): string {
  if (error instanceof AdminApiError) {
    if (error.code === "ROLE_IN_USE") {
      const count = typeof error.details.users_count === "number" ? error.details.users_count : 0;
      const settings = Array.isArray(error.details.settings) ? error.details.settings : [];
      const inSetting = settings.includes(SETTING_TWO_FACTOR_ROLES);
      if (count > 0 && inSetting) return t("ROLE_IN_USE_BOTH", { count });
      if (inSetting) return t("ROLE_IN_USE_SETTING");
      return t("ROLE_IN_USE", { count });
    }
    if (error.code === "ROLES_LIMIT_REACHED") {
      const max = typeof error.details.max === "number" ? error.details.max : 30;
      return t("ROLES_LIMIT_REACHED", { max });
    }
    if ((USERS_ERROR_CODES as readonly string[]).includes(error.code)) {
      return error.message && error.message !== error.code ? error.message : t(error.code);
    }
  }
  return fallback(error);
}

/** `(error) => text` for the A13 screens: the codes above, then every shared admin error. */
export function useUsersError(): (error: unknown) => string {
  const t = useTranslations("admin.users.errors");
  const shared = useTranslations("admin.errors");
  return useCallback(
    (error: unknown) => describeUsersError(error, t as unknown as Translate, (e) => describeAdminError(e, shared as unknown as Translate)),
    [t, shared],
  );
}

export function isStale(error: unknown): boolean {
  return error instanceof AdminApiError && error.code === "STALE_VERSION";
}
