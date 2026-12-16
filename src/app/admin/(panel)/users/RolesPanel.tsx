"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useMemo, useState } from "react";
import { Button, Card, ErrorState, LoadingBlock, Notice, StatusBadge } from "@/components/admin";
import { fetchPermissions } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { Permission } from "@/lib/admin/types";
import { useUsersError } from "@/lib/admin/users/errors";
import { DeleteRoleDialog } from "./DeleteRoleDialog";
import { NewRoleDialog } from "./NewRoleDialog";
import { RoleEditorDrawer } from "./RoleEditorDrawer";
import { TwoFactorNowRequiredNotice } from "./TwoFactorNowRequiredNotice";
import { groupPermissions } from "./permissionGroups";
import { loadFailed, useRoles } from "./shared";

/**
 * A13 roles and their permissions (spec §5.1): the matrix of every role against every permission, with the editor of
 * a role one click away (names, permissions, delete) and a new custom role. Labels of roles and permissions come from
 * the API in the current language.
 */
export function RolesPanel() {
  const t = useTranslations("admin.users");
  const describe = useUsersError();
  const roles = useRoles();
  const permissions = useQuery({ queryKey: adminKeys.permissions(), queryFn: fetchPermissions, staleTime: 5 * 60_000 });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // The role whose people now have to turn two-factor on (P6-X34), until it is dismissed. Kept here, above the editor: the
  // notice is in the open editor, and on the tab once that is closed.
  const [twoFactorNow, setTwoFactorNow] = useState<string | null>(null);

  const groups = useMemo(() => groupPermissions(permissions.data ?? []), [permissions.data]);

  // After a stale 409: throws when the roles could not be read, so that nobody is told the latest version is loaded.
  const reload = async () => {
    await roles.refetch({ throwOnError: true });
  };

  if (loadFailed(roles) || loadFailed(permissions)) {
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

  if (!roles.data || !permissions.data) return <LoadingBlock lines={8} className="rounded-lg bg-surface p-5 shadow-card" />;

  const editingRole = roles.data.find((r) => r.name === editing) ?? null;
  const deletingRole = roles.data.find((r) => r.name === deleting) ?? null;
  // Gone again when a later change means that the role no longer needs it.
  const twoFactorRole = roles.data.find((r) => r.name === twoFactorNow && r.requires_two_factor) ?? null;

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
      {roles.isError && (
        <Notice
          tone="danger"
          title={t("rolesRefreshFailed")}
          action={
            <Button variant="secondary" size="sm" className="self-start" onClick={() => void roles.refetch()} loading={roles.isFetching}>
              {t("refreshRetry")}
            </Button>
          }
        >
          {describe(roles.error)}
        </Notice>
      )}
      {twoFactorRole && twoFactorRole !== editingRole && <TwoFactorNowRequiredNotice role={twoFactorRole.label} onDismiss={() => setTwoFactorNow(null)} />}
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
          permissions={permissions.data}
          onClose={() => setCreating(false)}
          onCreated={(role, twoFactorNowRequired) => {
            setCreating(false);
            setEditing(role.name);
            if (twoFactorNowRequired) setTwoFactorNow(role.name);
          }}
        />
      )}
      {editingRole && (
        <RoleEditorDrawer
          key={editingRole.name}
          role={editingRole}
          roles={roles.data}
          permissions={permissions.data}
          onClose={() => setEditing(null)}
          onReload={reload}
          onDelete={() => setDeleting(editingRole.name)}
          twoFactorNow={twoFactorRole === editingRole}
          onTwoFactorNowRequired={() => setTwoFactorNow(editingRole.name)}
          onTwoFactorNowDismiss={() => setTwoFactorNow(null)}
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
          onReload={reload}
        />
      )}
    </Card>
  );
}
