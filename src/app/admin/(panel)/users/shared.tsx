"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useRef } from "react";
import { StatusBadge } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { fetchRoles } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { Role, StaffUser } from "@/lib/admin/types";

export function useRoles() {
  return useQuery({ queryKey: adminKeys.roles(), queryFn: fetchRoles, staleTime: 5 * 60_000 });
}

/** A load that leaves nothing to show: no data yet, or the API now refuses it (403). A failed re-read keeps what is on screen. */
export function loadFailed(query: { isError: boolean; data: unknown; error: unknown }): boolean {
  return query.isError && (query.data === undefined || (query.error instanceof AdminApiError && query.error.status === 403));
}

/**
 * Where focus goes when a dialog of a section closes and what opened it is gone (a re-entry dialog that took over from
 * the confirm dialog, a button the save removed): the section's button while it can be used, else its heading.
 */
export function useSectionFocus() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const returnFocusTo = useCallback(() => (buttonRef.current && !buttonRef.current.disabled ? buttonRef.current : headingRef.current), []);
  return { headingRef, buttonRef, returnFocusTo };
}

export function isLocked(user: Pick<StaffUser, "locked_until">, now = Date.now()): boolean {
  return user.locked_until !== null && new Date(user.locked_until).getTime() > now;
}

export function UserStatusBadge({ user }: { user: StaffUser }) {
  const t = useTranslations("admin.users.status");
  if (user.status === "suspended") return <StatusBadge tone="danger">{t("suspended")}</StatusBadge>;
  if (isLocked(user)) return <StatusBadge tone="pending">{t("locked")}</StatusBadge>;
  if (user.status === "active" && user.invitation_pending) return <StatusBadge tone="progress">{t("invited")}</StatusBadge>;
  if (user.status === "active") return <StatusBadge tone="success">{t("active")}</StatusBadge>;
  return <StatusBadge tone="neutral">{user.status}</StatusBadge>;
}

/** The three states of the two-factor column: on, required but not yet turned on, off. */
export function TwoFactorBadge({ user }: { user: Pick<StaffUser, "two_factor_enabled" | "two_factor_required"> }) {
  const t = useTranslations("admin.users");
  if (user.two_factor_enabled) return <StatusBadge tone="success">{t("twoFactorOn")}</StatusBadge>;
  if (user.two_factor_required) return <StatusBadge tone="pending">{t("twoFactorRequired")}</StatusBadge>;
  return <StatusBadge tone="neutral">{t("twoFactorOff")}</StatusBadge>;
}

/** The recent-activity card and the audit page: whatever was just saved is in the log, so its lists are read again. */
const auditLists = () => ({ queryKey: [...adminKeys.audit(), "list"] });

/**
 * After a save: the fresh person goes into the cache, the list, the roles' counts and the recent activity are read again,
 * and so is `me` when it was oneself.
 */
export function useApplyUser() {
  const queryClient = useQueryClient();
  return useCallback(
    (updated: StaffUser) => {
      queryClient.setQueryData(adminKeys.staffUser(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: [...adminKeys.staffUsers(), "list"] });
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
      void queryClient.invalidateQueries(auditLists());
      // The person's own rights may just have changed: the session's `me` follows what the API answers now.
      if (updated.is_self) void queryClient.invalidateQueries({ queryKey: adminKeys.me() });
    },
    [queryClient],
  );
}

/** After an invitation: the new person is in the list, in their roles' counts and in the log. */
export function useApplyInvitation() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: adminKeys.staffUsers() });
    void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
    void queryClient.invalidateQueries(auditLists());
  }, [queryClient]);
}

/**
 * After a save of a role: the answer goes into the cached roles at once (the next save then carries the new version, and
 * the editor does not depend on the next read), and the roles, the people holding it (labels, two-factor flags) and the
 * recent activity are read again.
 */
export function useApplyRole() {
  const queryClient = useQueryClient();
  return useCallback(
    (change: { saved: Role } | { deleted: string }) => {
      queryClient.setQueryData<Role[]>(adminKeys.roles(), (roles) => {
        if (!roles) return roles;
        if ("deleted" in change) return roles.filter((r) => r.name !== change.deleted);
        const { saved } = change;
        return roles.some((r) => r.name === saved.name) ? roles.map((r) => (r.name === saved.name ? saved : r)) : [...roles, saved];
      });
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
      void queryClient.invalidateQueries({ queryKey: adminKeys.staffUsers() });
      void queryClient.invalidateQueries(auditLists());
    },
    [queryClient],
  );
}
