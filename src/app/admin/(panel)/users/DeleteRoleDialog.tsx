"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ConfirmDialog, Notice, useToast } from "@/components/admin";
import { deleteRole } from "@/lib/admin/endpoints";
import type { Role } from "@/lib/admin/types";
import { isStale, useUsersError } from "@/lib/admin/users/errors";
import { StaleNotice } from "./StaleNotice";
import { useApplyRole } from "./shared";

/**
 * Deleting a custom role. A role somebody holds, or one a setting names, is refused by the API (409 ROLE_IN_USE) and the
 * answer's numbers are put into a sentence. A stale version (409) offers a reload of the roles, after which the dialog says
 * that the role as it is now can be deleted.
 */
export function DeleteRoleDialog({ role, onClose, onDeleted, onReload }: { role: Role; onClose: () => void; onDeleted: () => void; onReload: () => Promise<void> }) {
  const t = useTranslations("admin.users.deleteRole");
  const tStale = useTranslations("admin.users.stale");
  const describe = useUsersError();
  const toast = useToast();
  const applyRole = useApplyRole();
  const [reloaded, setReloaded] = useState(false);

  const remove = useMutation({
    mutationFn: () => deleteRole(role.name, role.version),
    onSuccess: () => {
      applyRole({ deleted: role.name });
      toast.success(t("deleted", { name: role.label }));
      onDeleted();
    },
  });

  const reload = async () => {
    await onReload();
    remove.reset();
    setReloaded(true);
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title", { name: role.label })}
      description={t("body")}
      confirmLabel={t("confirm")}
      tone="danger"
      pending={remove.isPending}
      onConfirm={() => {
        setReloaded(false);
        remove.mutate();
      }}
    >
      {role.users_count > 0 && <Notice tone="warning">{t("inUse", { count: role.users_count })}</Notice>}
      {isStale(remove.error) ? (
        <StaleNotice subject="role" keepsInput onReload={reload} />
      ) : remove.error ? (
        <Notice tone="danger">{describe(remove.error)}</Notice>
      ) : null}
      {reloaded && <Notice tone="info">{tStale("latest")}</Notice>}
    </ConfirmDialog>
  );
}
