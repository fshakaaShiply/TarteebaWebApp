"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ConfirmDialog, Notice, useToast } from "@/components/admin";
import { deleteRole } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { Role } from "@/lib/admin/types";
import { isStale, useUsersError } from "@/lib/admin/users/errors";
import { StaleNotice } from "./StaleNotice";

/**
 * Deleting a custom role. A role somebody holds, or one a setting names, is refused by the API (409 ROLE_IN_USE) and the
 * answer's numbers are put into a sentence. A stale version (409) offers a reload of the roles.
 */
export function DeleteRoleDialog({ role, onClose, onDeleted, onReload }: { role: Role; onClose: () => void; onDeleted: () => void; onReload: () => void }) {
  const t = useTranslations("admin.users.deleteRole");
  const describe = useUsersError();
  const toast = useToast();
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () => deleteRole(role.name, role.version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
      toast.success(t("deleted", { name: role.label }));
      onDeleted();
    },
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title", { name: role.label })}
      description={t("body")}
      confirmLabel={t("confirm")}
      tone="danger"
      pending={remove.isPending}
      onConfirm={() => remove.mutate()}
    >
      {role.users_count > 0 && <Notice tone="warning">{t("inUse", { count: role.users_count })}</Notice>}
      {isStale(remove.error) ? (
        <StaleNotice subject="role" onReload={onReload} />
      ) : remove.error ? (
        <Notice tone="danger">{describe(remove.error)}</Notice>
      ) : null}
    </ConfirmDialog>
  );
}
