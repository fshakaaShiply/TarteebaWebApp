"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Checkbox, CheckboxGroup, Dialog, LoadingBlock, Notice, Select, TextField, useToast } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { inviteStaffUser } from "@/lib/admin/endpoints";
import { applyFieldErrors, useServerFieldMessage } from "@/lib/admin/errors";
import { adminKeys } from "@/lib/admin/keys";
import { useUsersError } from "@/lib/admin/users/errors";
import { useRoles } from "./shared";
import { useSecuredSave } from "./useSecuredSave";

const schema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(255),
  phone: z.string().trim().max(32),
  locale: z.enum(["ar", "en"]),
  roles: z.array(z.string()).min(1),
});
type Values = z.infer<typeof schema>;

/** The one role the web knows by name: it is the role the API's re-entry rule names first (P6-X35). Everything else is `requires_two_factor`. */
const SYSTEM_ADMIN = "system_admin";

/**
 * A13 invite: the new user gets an email link to choose their own password (P1-12); admins never set passwords.
 * A person with an admin role or a role that makes two-factor required needs the re-entry of the person inviting (P6-X35):
 * the dialog opens first when the chosen roles say so (the API's `requires_two_factor`), and also when the API answers
 * INVALID_PASSWORD or TWO_FACTOR_REQUIRED, with the form kept as typed.
 */
export function InviteUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: (twoFactorNowRequired: boolean) => void }) {
  const t = useTranslations("admin.users");
  const describe = useUsersError();
  const serverMessage = useServerFieldMessage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const roles = useRoles();
  const formId = useId();
  const secured = useSecuredSave();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", email: "", phone: "", locale: "ar", roles: [] },
  });

  const submit = (values: Values) => {
    setServerError(null);
    const needsFirst = values.roles.some((name) => name === SYSTEM_ADMIN || roles.data?.find((r) => r.name === name)?.requires_two_factor === true);
    return secured.start({
      askFirst: needsFirst,
      title: t("reentry.inviteTitle"),
      description: t("reentry.inviteBody"),
      confirmLabel: t("inviteSubmit"),
      run: async (reentry) => {
        const saved = await inviteStaffUser({ ...values, phone: values.phone || null }, reentry);
        void queryClient.invalidateQueries({ queryKey: adminKeys.staffUsers() });
        void queryClient.invalidateQueries({ queryKey: adminKeys.roles() });
        toast.success(t("invited", { email: saved.user.email }));
        onCreated?.(saved.twoFactorNowRequired);
        onClose();
      },
      onError: (error) => {
        if (applyFieldErrors(error, setError, ["name", "email", "phone", "locale", "roles"])) return true;
        if (!(error instanceof AdminApiError && error.code === "VALIDATION_FAILED")) setServerError(describe(error));
        return true;
      },
    });
  };

  const fieldError = (field: keyof Values, fallback: string) => {
    const e = errors[field];
    return e ? (e.type === "server" ? serverMessage(e.message, fallback) : fallback) : undefined;
  };

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={t("inviteTitle")}
        description={t("inviteBody")}
        dismissible={!secured.pending}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={onClose} disabled={secured.pending}>
              {t("cancel")}
            </Button>
            <Button type="submit" form={formId} loading={secured.pending}>
              {t("inviteSubmit")}
            </Button>
          </>
        }
      >
        <form id={formId} noValidate onSubmit={handleSubmit(submit)} className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("form.name")} required autoComplete="off" error={fieldError("name", t("form.nameInvalid"))} {...register("name")} />
          <TextField
            label={t("form.email")}
            required
            type="email"
            dir="ltr"
            autoComplete="off"
            className="text-start font-latin"
            error={fieldError("email", t("form.emailInvalid"))}
            {...register("email")}
          />
          <TextField
            label={t("form.phone")}
            type="tel"
            dir="ltr"
            autoComplete="off"
            placeholder="+9715XXXXXXXX"
            className="text-start font-latin"
            hint={t("form.phoneHint")}
            error={fieldError("phone", t("form.phoneInvalid"))}
            {...register("phone")}
          />
          <Select
            label={t("form.locale")}
            options={[
              { value: "ar", label: t("locales.ar") },
              { value: "en", label: t("locales.en") },
            ]}
            error={fieldError("locale", t("form.localeInvalid"))}
            {...register("locale")}
          />
          <div className="sm:col-span-2">
            {roles.isPending ? (
              <LoadingBlock lines={3} />
            ) : roles.isError ? (
              <Notice tone="danger">{describe(roles.error)}</Notice>
            ) : (
              <CheckboxGroup legend={t("form.roles")} hint={t("form.rolesHint")} error={fieldError("roles", t("form.rolesRequired"))}>
                <div className="grid gap-2 sm:grid-cols-2">
                  {roles.data.map((role) => (
                    <Checkbox key={role.name} label={role.label} value={role.name} {...register("roles")} />
                  ))}
                </div>
              </CheckboxGroup>
            )}
          </div>
          {serverError && (
            <Notice tone="danger" className="sm:col-span-2">
              {serverError}
            </Notice>
          )}
        </form>
      </Dialog>
      {secured.dialog}
    </>
  );
}
