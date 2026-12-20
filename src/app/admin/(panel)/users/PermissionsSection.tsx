"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Checkbox, ConfirmDialog, ErrorState, LoadingBlock, LtrText, Notice, StatusBadge, useToast } from "@/components/admin";
import { fetchPermissions, setStaffUserPermissions } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import type { Permission, StaffUser } from "@/lib/admin/types";
import { isStale, useUsersError } from "@/lib/admin/users/errors";
import { StaleNotice } from "./StaleNotice";
import { groupPermissions } from "./permissionGroups";
import { loadFailed, useApplyUser, useSectionFocus } from "./shared";
import { useListDraft } from "./useListDraft";
import { useSecuredSave } from "./useSecuredSave";

const permissionsOf = (user: StaffUser) => user.direct_permissions;

/**
 * Extra permissions for one person (P6-A24): the ones they hold on top of their roles. Reserved permissions are not
 * offered (the API says which: `reserved_for`), sensitive ones are marked and asked about before saving. Giving a sensitive
 * one always needs the re-entry, so it is asked before the request; the few others that need it are not marked by the
 * API, so there the dialog follows its answer (L-W2-01). The save answers `meta.two_factor_now_required` (P6-X34).
 */
export function PermissionsSection({ user, onReload, onTwoFactorNowRequired }: { user: StaffUser; onReload: () => Promise<void>; onTwoFactorNowRequired: () => void }) {
  const t = useTranslations("admin.users.permissions");
  const tGroups = useTranslations("admin.users");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  const tStale = useTranslations("admin.users.stale");
  const secured = useSecuredSave();
  const { headingRef, buttonRef, returnFocusTo } = useSectionFocus();
  const permissions = useQuery({ queryKey: adminKeys.permissions(), queryFn: fetchPermissions, staleTime: 5 * 60_000 });
  const { selected, added, removed, changed, version, toggle, clear } = useListDraft(user, permissionsOf);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const editable = user.can.change_permissions;
  const byName = new Map((permissions.data ?? []).map((p) => [p.name, p]));
  const label = (name: string) => byName.get(name)?.label ?? name;
  const sensitiveAdded = added.filter((n) => byName.get(n)?.sensitive === true);

  const reload = async () => {
    await onReload();
    headingRef.current?.focus();
    clear();
    setError(null);
    toast.info(tStale("reloaded"));
  };

  const save = () => {
    setError(null);
    setConfirming(false);
    return secured.start({
      askFirst: sensitiveAdded.length > 0,
      title: t("reentryTitle", { name: user.name }),
      description: t("reentryBody"),
      confirmLabel: t("save"),
      returnFocusTo,
      run: async (reentry) => {
        const saved = await setStaffUserPermissions(user.id, [...selected], version, reentry);
        applyUser(saved.user);
        clear();
        if (saved.twoFactorNowRequired) onTwoFactorNowRequired();
        toast.success(t("saved"));
      },
      onError: (e) => {
        setError(e);
      },
    });
  };

  return (
    <section aria-labelledby={`perms-${user.id}`} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 ref={headingRef} tabIndex={-1} id={`perms-${user.id}`} className="text-base font-bold text-ink-900">
        {t("title")}
      </h3>
      <p className="text-sm/6 text-ink-600">{editable ? t("intro") : t("readOnly")}</p>
      {loadFailed(permissions) ? (
        <ErrorState error={permissions.error} onRetry={() => void permissions.refetch()} />
      ) : !permissions.data ? (
        <LoadingBlock lines={4} />
      ) : editable ? (
        <div className="flex flex-col gap-4">
          {groupPermissions(permissions.data.filter((p) => p.reserved_for.length === 0 || user.direct_permissions.includes(p.name))).map(([group, items]) => (
            <fieldset key={group} className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-bold text-ink-900">{tGroups.has(`permissionGroups.${group}`) ? tGroups(`permissionGroups.${group}`) : group}</legend>
              {items.map((p) => (
                <PermissionCheckbox key={p.name} permission={p} checked={selected.includes(p.name)} onChange={(on) => toggle(p.name, on)} />
              ))}
            </fieldset>
          ))}
        </div>
      ) : user.direct_permissions.length === 0 ? (
        <p className="text-sm text-ink-600">{t("none")}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {user.direct_permissions.map((name) => (
            <li key={name}>
              {label(name)} <LtrText className="text-xs text-ink-600">{name}</LtrText>
            </li>
          ))}
        </ul>
      )}
      {isStale(error) ? <StaleNotice onReload={reload} /> : error ? <Notice tone="danger">{describe(error)}</Notice> : null}
      {editable && (
        <Button
          ref={buttonRef}
          variant="secondary"
          className="self-start"
          disabled={!changed}
          loading={secured.pending}
          onClick={() => (sensitiveAdded.length > 0 || removed.length > 0 ? setConfirming(true) : void save())}
        >
          {t("save")}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("confirmTitle", { name: user.name })}
        description={t("confirmBody")}
        confirmLabel={t("save")}
        onConfirm={() => void save()}
      >
        <ul className="flex flex-col gap-1 text-sm">
          {added.map((n) => (
            <li key={`+${n}`} className="text-success-700">
              {t("added", { permission: label(n) })}
              {byName.get(n)?.sensitive ? ` · ${t("sensitive")}` : ""}
            </li>
          ))}
          {removed.map((n) => (
            <li key={`-${n}`} className="text-danger-700">
              {t("removed", { permission: label(n) })}
            </li>
          ))}
        </ul>
        {sensitiveAdded.length > 0 && <Notice tone="warning">{t("sensitiveWarning")}</Notice>}
      </ConfirmDialog>
      {secured.dialog}
    </section>
  );
}

function PermissionCheckbox({ permission, checked, onChange }: { permission: Permission; checked: boolean; onChange: (on: boolean) => void }) {
  const t = useTranslations("admin.users.permissions");
  return (
    <Checkbox
      label={
        <span className="flex flex-wrap items-center gap-2">
          <span>{permission.label}</span>
          {permission.sensitive && <StatusBadge tone="pending">{t("sensitive")}</StatusBadge>}
        </span>
      }
      description={<LtrText className="text-xs">{permission.name}</LtrText>}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
