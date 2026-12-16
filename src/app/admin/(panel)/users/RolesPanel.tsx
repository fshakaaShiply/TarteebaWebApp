"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useMemo, useState } from "react";
import { Button, Card, ErrorState, LoadingBlock, Notice, StatusBadge, useToast } from "@/components/admin";
import { fetchPermissions } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { Permission } from "@/lib/admin/types";
import { DeleteRoleDialog } from "./DeleteRoleDialog";
import { NewRoleDialog } from "./NewRoleDialog";
import { RoleEditorDrawer } from "./RoleEditorDrawer";
import { TwoFactorNowRequiredNotice } from "./TwoFactorNowRequiredNotice";
import { groupPermissions } from "./permissionGroups";
import { useRoles } from "./shared";

/**
 * A13 roles and their permissions (spec §5.1): the matrix of every role against every permission, with the editor of
 * a role one click away (names, permissions, delete) and a new custom role. Labels of roles and permissions come from
 * the API in the current language.
 */
export function RolesPanel() {
  const t = useTranslations("admin.users");
  const toast = useToast();
  const roles = useRoles();
  const permissions = useQuery({ queryKey: adminKeys.permissions(), queryFn: fetchPermissions, staleTime: 5 * 60_000 });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [twoFactorNow, setTwoFactorNow] = useState(false);

  const groups = useMemo(() => groupPermissions(permissions.data ?? []), [permissions.data]);

  // After a stale 409: read the roles again; the editor remounts with the current role, so the unsaved change is gone, and we say so.
  const reload = async () => {
    await roles.refetch();
    toast.info(t("stale.reloaded"));
  };

  if (roles.isPending || permissions.isPending) return <LoadingBlock lines={8} className="rounded-lg bg-surface p-5 shadow-card" />;
  if (roles.isError || permissions.isError) {
    return (
      <Card>
        <ErrorState
          error={roles.error ?? permissions.error}
          onRetry={() => {
            void roles.refetch();
            void permissions.refetch();
          }}
        />
      </Card>
    );
  }

  const editingRole = roles.data.find((r) => r.name === editing) ?? null;
  const deletingRole = roles.data.find((r) => r.name === deleting) ?? null;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Notice tone="neutral" role="none" className="flex-1">
          {t("rolesIntro")}
        </Notice>
        <Button onClick={() => setCreating(true)} icon={<Plus aria-hidden className="size-4" />}>
          {t("newRole.open")}
        </Button>
      </div>
      {twoFactorNow && <TwoFactorNowRequiredNotice scope="role" onDismiss={() => setTwoFactorNow(false)} />}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <caption className="sr-only">{t("rolesCaption")}</caption>
          <thead>
            <tr className="align-bottom text-ink-600">
              <th scope="col" className="px-2 py-2 text-start font-medium">
                {t("permission")}
              </th>
              {roles.data.map((role) => (
                <th key={role.name} scope="col" className="px-2 py-2 text-center font-medium">
                  <div className="flex flex-col items-center gap-1">
                    <span className="font-bold text-ink-900">{role.label}</span>
                    <span className="text-xs">{t("usersCount", { count: role.users_count })}</span>
                    {role.is_system && <StatusBadge tone="confirmed">{t("systemRole")}</StatusBadge>}
                    <Button variant="ghost" size="sm" onClick={() => setEditing(role.name)} aria-label={t(role.is_immutable ? "roleEditor.viewLabel" : "roleEditor.editLabel", { name: role.label })}>
                      {role.is_immutable ? t("roleEditor.view") : t("roleEditor.edit")}
                    </Button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(([group, items]) => (
              <Fragment key={group}>
                <tr className="border-t border-line bg-ivory-50">
                  <th scope="colgroup" colSpan={roles.data.length + 1} className="px-2 py-2 text-start font-bold text-ink-900">
                    {t.has(`permissionGroups.${group}`) ? t(`permissionGroups.${group}`) : group}
                  </th>
                </tr>
                {items.map((p: Permission) => (
                  <tr key={p.name} className="border-t border-line">
                    <th scope="row" className="px-2 py-2 text-start font-normal">
                      <span className="block text-ink-900">{p.label}</span>
                      <code dir="ltr" className="font-latin text-xs text-ink-600">
                        {p.name}
                      </code>
                    </th>
                    {roles.data.map((role) => {
                      const granted = role.permissions.includes(p.name);
                      return (
                        <td key={role.name} className="px-2 py-2 text-center">
                          {granted ? (
                            <Check role="img" aria-label={t("granted")} className="mx-auto block size-4.5 text-success-700" strokeWidth={2} />
                          ) : (
                            <Minus role="img" aria-label={t("notGranted")} className="mx-auto block size-4 text-line-strong" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <NewRoleDialog
          roles={roles.data}
          onClose={() => setCreating(false)}
          onCreated={(role, twoFactorNowRequired) => {
            setCreating(false);
            setEditing(role.name);
            if (twoFactorNowRequired) setTwoFactorNow(true);
          }}
        />
      )}
      {editingRole && (
        <RoleEditorDrawer
          role={editingRole}
          roles={roles.data}
          permissions={permissions.data}
          onClose={() => setEditing(null)}
          onReload={() => void reload()}
          onDelete={() => setDeleting(editingRole.name)}
        />
      )}
      {deletingRole && (
        <DeleteRoleDialog
          role={deletingRole}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setEditing(null);
          }}
          onReload={() => void reload()}
        />
      )}
    </Card>
  );
}
