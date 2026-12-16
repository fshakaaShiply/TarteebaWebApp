"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Dialog, Notice, Select, TextArea, TextField, useToast } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { createRole } from "@/lib/admin/endpoints";
import { applyFieldErrors, useServerFieldMessage } from "@/lib/admin/errors";
import type { Permission, Role } from "@/lib/admin/types";
import { useUsersError } from "@/lib/admin/users/errors";
import { useApplyRole } from "./shared";

const schema = z.object({
  labelAr: z.string().trim().min(2).max(60),
  labelEn: z.string().trim().min(2).max(60),
  descriptionAr: z.string().trim().max(300),
  descriptionEn: z.string().trim().max(300),
  copyFrom: z.string(),
});
type Values = z.infer<typeof schema>;

const FIELDS = ["labelAr", "labelEn", "descriptionAr", "descriptionEn", "copyFrom"] as const;

/**
 * A new custom role (P6-A20): its name in both languages, an optional description and, optionally, a role to start from.
 * Without one it starts with no permissions, which the person chooses next in the editor. The API makes the key. A role that
 * holds a permission reserved for it (the administrator's, the driver's) is not offered: the API refuses to copy one.
 */
export function NewRoleDialog({
  roles,
  permissions,
  onClose,
  onCreated,
}: {
  roles: readonly Role[];
  permissions: readonly Permission[];
  onClose: () => void;
  onCreated: (role: Role, twoFactorNowRequired: boolean) => void;
}) {
  const t = useTranslations("admin.users.newRole");
  const describe = useUsersError();
  const serverMessage = useServerFieldMessage();
  const toast = useToast();
  const applyRole = useApplyRole();
  const formId = useId();
  const reserved = new Set(permissions.filter((p) => p.reserved_for.length > 0).map((p) => p.name));
  const copyable = roles.filter((r) => !r.permissions.some((name) => reserved.has(name)));
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { labelAr: "", labelEn: "", descriptionAr: "", descriptionEn: "", copyFrom: "" },
  });

  const create = useMutation({
    mutationFn: (v: Values) =>
      createRole({
        labels: { ar: v.labelAr, en: v.labelEn },
        description: { ar: v.descriptionAr || null, en: v.descriptionEn || null },
        ...(v.copyFrom ? { copy_from: v.copyFrom } : { permissions: [] }),
      }),
    onSuccess: (saved) => {
      applyRole({ saved: saved.role });
      toast.success(t("created", { name: saved.role.label }));
      onCreated(saved.role, saved.twoFactorNowRequired);
    },
    onError: (error) =>
      applyFieldErrors(error, setError, [...FIELDS], {
        "labels.ar": "labelAr",
        "labels.en": "labelEn",
        "description.ar": "descriptionAr",
        "description.en": "descriptionEn",
        copy_from: "copyFrom",
      }),
  });

  const fieldError = (field: keyof Values, fallback: string) => {
    const e = errors[field];
    return e ? (e.type === "server" ? serverMessage(e.message, fallback) : fallback) : undefined;
  };
  const generalError = create.error && !(create.error instanceof AdminApiError && create.error.code === "VALIDATION_FAILED") ? create.error : null;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("title")}
      description={t("body")}
      dismissible={!create.isPending}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={create.isPending}>
            {t("cancel")}
          </Button>
          <Button type="submit" form={formId} loading={create.isPending}>
            {t("submit")}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit((v) => create.mutate(v))} className="grid gap-4 sm:grid-cols-2">
        <TextField label={t("labelAr")} required lang="ar" dir="rtl" autoComplete="off" error={fieldError("labelAr", t("labelInvalid"))} {...register("labelAr")} />
        <TextField label={t("labelEn")} required lang="en" dir="ltr" autoComplete="off" className="text-start font-latin" error={fieldError("labelEn", t("labelInvalid"))} {...register("labelEn")} />
        <TextArea label={t("descriptionAr")} lang="ar" dir="rtl" rows={2} maxLength={300} error={fieldError("descriptionAr", t("descriptionInvalid"))} {...register("descriptionAr")} />
        <TextArea label={t("descriptionEn")} lang="en" dir="ltr" rows={2} maxLength={300} error={fieldError("descriptionEn", t("descriptionInvalid"))} {...register("descriptionEn")} />
        <div className="sm:col-span-2">
          <Select
            label={t("copyFrom")}
            hint={t("copyFromHint")}
            placeholder={t("copyFromNone")}
            options={copyable.map((r) => ({ value: r.name, label: r.label }))}
            error={fieldError("copyFrom", t("copyFromInvalid"))}
            {...register("copyFrom")}
          />
        </div>
        {generalError && (
          <Notice tone="danger" className="sm:col-span-2">
            {describe(generalError)}
          </Notice>
        )}
      </form>
    </Dialog>
  );
}
