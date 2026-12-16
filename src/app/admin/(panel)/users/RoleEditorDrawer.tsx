"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Checkbox, ConfirmDialog, Drawer, LtrText, Notice, StatusBadge, TextArea, TextField, useToast } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { setRolePermissions, updateRole } from "@/lib/admin/endpoints";
import { applyFieldErrors, useServerFieldMessage } from "@/lib/admin/errors";
import { adminKeys } from "@/lib/admin/keys";
import type { Permission, Role } from "@/lib/admin/types";
import { isStale, useUsersError } from "@/lib/admin/users/errors";
import { StaleNotice } from "./StaleNotice";
import { TwoFactorNowRequiredNotice } from "./TwoFactorNowRequiredNotice";
import { diffNames, groupPermissions } from "./permissionGroups";
import { useSecuredSave } from "./useSecuredSave";

/**
 * One role's editor (design §6.1): its names (custom roles only), the permissions it holds and, for a custom role,
 * deleting it. Reserved permissions show locked with the reason; the two immutable roles are read-only. A save lists what is
 * added and removed and how many people it touches before it is sent; it asks for THE re-entry when the API says so.
 * The drawer is keyed by the role's version: a reload after a stale 409 shows the current role and says that the unsaved
 * change was dropped.
 */
export function RoleEditorDrawer({
  role,
  roles,
  permissions,
  onClose,
  onReload,
  onDelete,
}: {
  role: Role;
  roles: readonly Role[];
  permissions: readonly Permission[];
  onClose: () => void;
  onReload: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("admin.users.roleEditor");
  return (
    <Drawer
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={role.label}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <span>{t("people", { count: role.users_count, active: role.active_users_count })}</span>
          {role.is_immutable && <StatusBadge tone="confirmed">{t("immutableBadge")}</StatusBadge>}
          {role.is_seeded && !role.is_immutable && <StatusBadge tone="neutral">{t("seededBadge")}</StatusBadge>}
          {role.requires_two_factor && <StatusBadge tone="pending">{t("twoFactorBadge")}</StatusBadge>}
        </span>
      }
    >
      {!role.is_seeded && <NamesForm key={`n${role.version}`} role={role} onReload={onReload} />}
      <PermissionsForm key={`p${role.version}`} role={role} roles={roles} permissions={permissions} onReload={onReload} />
      {!role.is_seeded && (
        <section className="flex flex-col gap-3 border-t border-line pt-5">
          <Button variant="danger" className="self-start" onClick={onDelete} icon={<Trash2 aria-hidden className="size-4" />}>
            {t("delete")}
          </Button>
        </section>
      )}
    </Drawer>
  );
}

const namesSchema = z.object({
  labelAr: z.string().trim().min(2).max(60),
  labelEn: z.string().trim().min(2).max(60),
  descriptionAr: z.string().trim().max(300),
  descriptionEn: z.string().trim().max(300),
});
type NamesValues = z.infer<typeof namesSchema>;

function NamesForm({ role, onReload }: { role: Role; onReload: () => void }) {
  const t = useTranslations("admin.users.roleEditor");
  const tNew = useTranslations("admin.users.newRole");
  const describe = useUsersError();
  const serverMessage = useServerFieldMessage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<NamesValues>({
    resolver: zodResolver(namesSchema),
    defaultValues: {
      labelAr: role.labels.ar,
      labelEn: role.labels.en,
      descriptionAr: role.description?.ar ?? "",
      descriptionEn: role.description?.en ?? "",
    },
  });

  const save = useMutation({
    mutationFn: (v: NamesValues) =>
      updateRole(
        role.name,
        { labels: { ar: v.labelAr, en: v.labelEn }, description: { ar: v.descriptionAr || null, en: v.descriptionEn || null } },
        role.version,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
      toast.success(t("namesSaved"));
    },
    onError: (error) =>
      applyFieldErrors(error, setError, ["labelAr", "labelEn", "descriptionAr", "descriptionEn"], {
        "labels.ar": "labelAr",
        "labels.en": "labelEn",
        "description.ar": "descriptionAr",
        "description.en": "descriptionEn",
      }),
  });

  const fieldError = (field: keyof NamesValues, fallback: string) => {
    const e = errors[field];
    return e ? (e.type === "server" ? serverMessage(e.message, fallback) : fallback) : undefined;
  };
  const general = save.error && !(save.error instanceof AdminApiError && save.error.code === "VALIDATION_FAILED") ? save.error : null;

  return (
    <section aria-labelledby={`role-names-${role.name}`} className="flex flex-col gap-3">
      <h3 id={`role-names-${role.name}`} className="text-base font-bold text-ink-900">
        {t("namesTitle")}
      </h3>
      <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))} className="flex flex-col gap-3">
        <TextField label={tNew("labelAr")} required lang="ar" dir="rtl" error={fieldError("labelAr", tNew("labelInvalid"))} {...register("labelAr")} />
        <TextField label={tNew("labelEn")} required lang="en" dir="ltr" className="text-start font-latin" error={fieldError("labelEn", tNew("labelInvalid"))} {...register("labelEn")} />
        <TextArea label={tNew("descriptionAr")} lang="ar" dir="rtl" rows={2} maxLength={300} error={fieldError("descriptionAr", tNew("descriptionInvalid"))} {...register("descriptionAr")} />
        <TextArea label={tNew("descriptionEn")} lang="en" dir="ltr" rows={2} maxLength={300} error={fieldError("descriptionEn", tNew("descriptionInvalid"))} {...register("descriptionEn")} />
        {isStale(save.error) ? <StaleNotice subject="role" onReload={onReload} /> : general ? <Notice tone="danger">{describe(general)}</Notice> : null}
        <Button type="submit" variant="secondary" loading={save.isPending} disabled={!isDirty} className="self-start">
          {t("saveNames")}
        </Button>
      </form>
    </section>
  );
}

function PermissionsForm({ role, roles, permissions, onReload }: { role: Role; roles: readonly Role[]; permissions: readonly Permission[]; onReload: () => void }) {
  const t = useTranslations("admin.users.roleEditor");
  const tUsers = useTranslations("admin.users");
  const describe = useUsersError();
  const toast = useToast();
  const queryClient = useQueryClient();
  const secured = useSecuredSave();
  const [selected, setSelected] = useState<string[]>(role.permissions);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [twoFactorNow, setTwoFactorNow] = useState(false);

  const readOnly = role.is_immutable;
  const byName = new Map(permissions.map((p) => [p.name, p]));
  const label = (name: string) => byName.get(name)?.label ?? name;
  const roleLabel = (name: string) => roles.find((r) => r.name === name)?.label ?? name;
  const { added, removed } = diffNames(role.permissions, selected);
  const changed = added.length > 0 || removed.length > 0;
  // P6-A55: a warning, not a block, when a role other than the administrator's gains a permission that asks for care.
  const sensitiveAdded = role.name === "system_admin" ? [] : added.filter((n) => byName.get(n)?.sensitive === true);

  const save = () => {
    setError(null);
    setConfirming(false);
    return secured.start({
      askFirst: false,
      title: t("reentryTitle", { name: role.label }),
      description: t("reentryBody"),
      confirmLabel: t("savePermissions"),
      run: async (reentry) => {
        const saved = await setRolePermissions(role.name, selected, role.version, reentry);
        void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
        // Everyone holding the role may now need two-factor: their lists read their own flag again.
        void queryClient.invalidateQueries({ queryKey: adminKeys.staffUsers() });
        setTwoFactorNow(saved.twoFactorNowRequired);
        toast.success(t("permissionsSaved"));
      },
      onError: (e) => {
        setError(e);
        return true;
      },
    });
  };

  return (
    <section aria-labelledby={`role-perms-${role.name}`} className={`flex flex-col gap-3 ${role.is_seeded ? "" : "border-t border-line pt-5"}`}>
      <h3 id={`role-perms-${role.name}`} className="text-base font-bold text-ink-900">
        {t("permissionsTitle")}
      </h3>
      {readOnly && <Notice tone="neutral">{t("immutableNote")}</Notice>}
      {role.is_seeded && !readOnly && <Notice tone="neutral">{t("seededNote")}</Notice>}
      {!role.receives_notifications && <Notice tone="neutral">{t("noNotifications")}</Notice>}
      {twoFactorNow && <TwoFactorNowRequiredNotice scope="role" onDismiss={() => setTwoFactorNow(false)} />}
      <div className="flex flex-col gap-4">
        {groupPermissions(permissions).map(([group, items]) => (
          <fieldset key={group} className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink-900">{tUsers.has(`permissionGroups.${group}`) ? tUsers(`permissionGroups.${group}`) : group}</legend>
            {items.map((p) => {
              const reserved = p.reserved_for.length > 0;
              return (
                <Checkbox
                  key={p.name}
                  label={
                    <span className="flex flex-wrap items-center gap-2">
                      <span>{p.label}</span>
                      {p.sensitive && <StatusBadge tone="pending">{t("sensitive")}</StatusBadge>}
                      {reserved && (
                        <span className="inline-flex items-center gap-1 text-xs text-ink-600">
                          <Lock aria-hidden className="size-3.5" />
                          {t("reservedFor", { roles: p.reserved_for.map(roleLabel).join(tUsers("listSeparator")) })}
                        </span>
                      )}
                    </span>
                  }
                  description={<LtrText className="text-xs">{p.name}</LtrText>}
                  checked={selected.includes(p.name)}
                  disabled={readOnly || reserved}
                  onChange={(e) => setSelected((list) => (e.target.checked ? [...list, p.name] : list.filter((n) => n !== p.name)))}
                />
              );
            })}
          </fieldset>
        ))}
      </div>
      {isStale(error) ? <StaleNotice subject="role" onReload={onReload} /> : error ? <Notice tone="danger">{describe(error)}</Notice> : null}
      {!readOnly && (
        <Button variant="secondary" className="self-start" disabled={!changed} loading={secured.pending} onClick={() => setConfirming(true)}>
          {t("savePermissions")}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("confirmTitle", { name: role.label })}
        description={t("confirmBody", { count: role.users_count })}
        confirmLabel={t("savePermissions")}
        onConfirm={() => void save()}
      >
        <ul className="flex flex-col gap-1 text-sm">
          {added.map((n) => (
            <li key={`+${n}`} className="text-success-700">
              {t("added", { permission: label(n) })}
            </li>
          ))}
          {removed.map((n) => (
            <li key={`-${n}`} className="text-danger-700">
              {t("removed", { permission: label(n) })}
            </li>
          ))}
        </ul>
        {sensitiveAdded.length > 0 && (
          <Notice tone="warning" title={t("sensitiveWarningTitle")}>
            {t("sensitiveWarning", { permissions: sensitiveAdded.map(label).join(tUsers("listSeparator")) })}
          </Notice>
        )}
      </ConfirmDialog>
      {secured.dialog}
    </section>
  );
}
