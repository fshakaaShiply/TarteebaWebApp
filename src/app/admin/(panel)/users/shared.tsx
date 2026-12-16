"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { StatusBadge } from "@/components/admin";
import { fetchRoles } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { StaffUser } from "@/lib/admin/types";
import { useRoleLabel } from "../../_components/roleLabel";

export function useRoles() {
  return useQuery({ queryKey: adminKeys.roles(), queryFn: fetchRoles, staleTime: 5 * 60_000 });
}

/** Role name → label: the API's label in the current language, the only source; the name itself while the roles load. */
export function useRoleName() {
  const roles = useRoles();
  const roleLabel = useRoleLabel();
  return useCallback((name: string) => roles.data?.find((r) => r.name === name)?.label ?? roleLabel(name), [roleLabel, roles.data]);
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

/** After a save: the fresh person goes into the cache, the list and the roles' counts are read again, and so is `me` when it was oneself. */
export function useApplyUser() {
  const queryClient = useQueryClient();
  return useCallback(
    (updated: StaffUser) => {
      queryClient.setQueryData(adminKeys.staffUser(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: [...adminKeys.staffUsers(), "list"] });
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
      // The person's own rights may just have changed: the session's `me` follows what the API answers now.
      if (updated.is_self) void queryClient.invalidateQueries({ queryKey: adminKeys.me() });
    },
    [queryClient],
  );
}
