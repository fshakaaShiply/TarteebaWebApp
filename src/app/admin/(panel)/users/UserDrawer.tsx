"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MailPlus, ShieldOff, UserCheck } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  ConfirmDialog,
  Drawer,
  ErrorState,
  LoadingBlock,
  Notice,
  Select,
  TextArea,
  TextField,
  showFieldError,
  useToast,
} from "@/components/admin";
import { AuditTrailLink } from "@/components/admin/AuditTrailLink";
import { activateStaffUser, fetchStaffUser, resendStaffInvitation, setStaffUserRoles, suspendStaffUser, updateStaffUser } from "@/lib/admin/endpoints";
import { applyFieldErrors, useServerFieldMessage } from "@/lib/admin/errors";
import { auditActorHref } from "@/lib/admin/audit/query";
import { formatDateTime } from "@/lib/admin/format";
import { adminKeys } from "@/lib/admin/keys";
import { useAdminSession } from "@/lib/admin/session";
import type { StaffUser } from "@/lib/admin/types";
import { isStale, useUsersError } from "@/lib/admin/users/errors";
import { PermissionsSection } from "./PermissionsSection";
import { SecuritySection } from "./SecuritySection";
import { StaleNotice } from "./StaleNotice";
import { TwoFactorNowRequiredNotice } from "./TwoFactorNowRequiredNotice";
import { TwoFactorBadge, UserStatusBadge, isLocked, loadFailed, useApplyUser, useRoles, useSectionFocus } from "./shared";
import { useListDraft } from "./useListDraft";
import { useSecuredSave } from "./useSecuredSave";

/*
 * A13 user detail: edit name, e-mail, phone and language, change roles, the security actions, extra permissions,
 * suspend (reason required) or reactivate, and a way to the person's trail in the audit log. Every button follows the
 * `can` flags of the API (P6-A50). Edits send the loaded version (If-Match); STALE_VERSION offers a reload.
 *
 * Details, roles and extra permissions are three forms over one record and one version. A save of one keeps what is typed
 * or ticked in the others (see useListDraft for the rules).
 */
export function UserDrawer({ userId, initial, onClose }: { userId: number; initial?: StaffUser; onClose: () => void }) {
  const t = useTranslations("admin.users");
  const locale = useLocale();
  const query = useQuery({
    queryKey: adminKeys.staffUser(userId),
    queryFn: () => fetchStaffUser(userId),
    placeholderData: initial,
  });
  const user = query.data;
  // An invited person whose address was changed: the old link is dead, so the drawer offers a new one.
  const [offerInvitation, setOfferInvitation] = useState(false);
  const [twoFactorNow, setTwoFactorNow] = useState(false);

  // Throws when it fails, so that a stale notice never says "loaded" about a person who was not read.
  const reload = async () => {
    await query.refetch({ throwOnError: true });
  };
  const requireTwoFactor = () => setTwoFactorNow(true);

  return (
    <Drawer
      open
      onOpenChange={(open) => !open && onClose()}
      title={user?.name ?? t("drawerLoading")}
      description={
        user && (
          <span dir="ltr" className="font-latin">
            {user.email}
          </span>
        )
      }
    >
      {!user ? (
        query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingBlock lines={8} />
        )
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-md bg-ivory-50 p-4 text-sm">
            <div className="flex flex-col gap-1">
              <dt className="text-ink-600">{t("columns.status")}</dt>
              <dd>
                <UserStatusBadge user={user} />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-ink-600">{t("columns.twoFactor")}</dt>
              <dd>
                <TwoFactorBadge user={user} />
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-ink-600">{t("columns.lastLogin")}</dt>
              <dd className="font-medium">
                {user.last_login_at ? formatDateTime(user.last_login_at, locale) : user.invitation_pending ? t("invitationPending") : t("never")}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-ink-600">{t("createdAt")}</dt>
              <dd className="font-medium">{user.created_at ? formatDateTime(user.created_at, locale) : "—"}</dd>
            </div>
            {user.invitation_pending && user.invited_at && (
              <div className="col-span-2 flex flex-col gap-1">
                <dt className="text-ink-600">{t("invitedAt")}</dt>
                <dd className="font-medium">{formatDateTime(user.invited_at, locale)}</dd>
              </div>
            )}
            {isLocked(user) && (
              <div className="col-span-2 flex flex-col gap-1">
                <dt className="text-ink-600">{t("lockedUntil")}</dt>
                <dd className="font-medium">{formatDateTime(user.locked_until, locale)}</dd>
              </div>
            )}
          </dl>

          {offerInvitation && <InvitationOffer user={user} onDone={() => setOfferInvitation(false)} />}
          {/* Someone who has two-factor on already is asked for nothing: "now required" alone does not say that they still have to turn it on. */}
          {twoFactorNow && user.two_factor_required && !user.two_factor_enabled && <TwoFactorNowRequiredNotice onDismiss={() => setTwoFactorNow(false)} />}

          <DetailsForm user={user} onReload={reload} onInvitationInvalidated={() => setOfferInvitation(true)} />
          <RolesForm user={user} onReload={reload} onTwoFactorNowRequired={requireTwoFactor} />
          <PermissionsSection user={user} onReload={reload} onTwoFactorNowRequired={requireTwoFactor} />
          <SecuritySection user={user} />
          <StatusSection user={user} onReload={reload} />
          <ActivitySection user={user} />
        </>
      )}
    </Drawer>
  );
}

/** After the address of a person who has not chosen a password was changed: say the old link is dead and offer the new one. */
function InvitationOffer({ user, onDone }: { user: StaffUser; onDone: () => void }) {
  const t = useTranslations("admin.users.invitationOffer");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  const send = useMutation({
    mutationFn: () => resendStaffInvitation(user.id),
    onSuccess: (updated) => {
      applyUser(updated);
      toast.success(t("sent", { email: updated.email }));
      onDone();
    },
  });
  return (
    <Notice
      tone="warning"
      title={t("title")}
      action={
        <div className="flex flex-wrap gap-2">
          {user.can.resend_invitation && (
            <Button size="sm" loading={send.isPending} onClick={() => send.mutate()} icon={<MailPlus aria-hidden className="size-4" />}>
              {t("send")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onDone} disabled={send.isPending}>
            {t("later")}
          </Button>
        </div>
      }
    >
      {t("body", { email: user.email })}
      {send.error && <span className="font-bold">{describe(send.error)}</span>}
    </Notice>
  );
}

const detailsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(255),
  phone: z.string().trim().max(32),
  locale: z.enum(["ar", "en"]),
});
type DetailsValues = z.infer<typeof detailsSchema>;

const detailsOf = (user: StaffUser): DetailsValues => ({
  name: user.name,
  email: user.email,
  phone: user.phone ?? "",
  locale: user.locale === "en" ? "en" : "ar",
});
const sameDetails = (a: StaffUser, b: StaffUser) => a.name === b.name && a.email === b.email && a.phone === b.phone && a.locale === b.locale;

function DetailsForm({ user, onReload, onInvitationInvalidated }: { user: StaffUser; onReload: () => Promise<void>; onInvitationInvalidated: () => void }) {
  const t = useTranslations("admin.users");
  const describe = useUsersError();
  const serverMessage = useServerFieldMessage();
  const toast = useToast();
  const applyUser = useApplyUser();
  const secured = useSecuredSave();
  const { headingRef, buttonRef, returnFocusTo } = useSectionFocus();
  const [error, setError_] = useState<unknown>(null);
  // The person the form was filled from, followed by the rules of useListDraft.
  const [base, setBase] = useState(user);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<DetailsValues>({ resolver: zodResolver(detailsSchema), values: detailsOf(base) });
  if (base !== user && (!isDirty || sameDetails(base, user))) setBase(user);
  const editable = user.can.edit;

  const reload = async () => {
    await onReload();
    headingRef.current?.focus();
    reset();
    setError_(null);
    toast.info(t("stale.reloaded"));
  };

  const submit = (v: DetailsValues) => {
    setError_(null);
    const emailChanged = v.email.trim().toLowerCase() !== base.email.toLowerCase();
    const wasInvited = user.invitation_pending;
    return secured.start({
      // The address is the one thing here that takes an account over: the re-entry is asked before the request.
      askFirst: emailChanged,
      title: t("reentry.emailTitle", { name: user.name }),
      description: t("reentry.emailBody"),
      confirmLabel: t("saveDetails"),
      returnFocusTo,
      run: async (reentry) => {
        const { email, ...rest } = v;
        const updated = await updateStaffUser(user.id, { ...rest, phone: v.phone || null, ...(emailChanged ? { email: email.trim() } : {}) }, base.version, reentry);
        applyUser(updated);
        reset(detailsOf(updated));
        toast.success(t("detailsSaved"));
        if (emailChanged && wasInvited) onInvitationInvalidated();
      },
      onError: (e) => {
        if (applyFieldErrors(e, setError, ["name", "email", "phone", "locale"])) return true;
        setError_(e);
        return true;
      },
    });
  };

  const fieldError = (field: keyof DetailsValues, fallback: string) => {
    const e = errors[field];
    return e ? (e.type === "server" ? serverMessage(e.message, fallback) : fallback) : undefined;
  };

  return (
    <section aria-labelledby={`details-${user.id}`} className="flex flex-col gap-3">
      <h3 ref={headingRef} tabIndex={-1} id={`details-${user.id}`} className="text-base font-bold text-ink-900">
        {t("detailsTitle")}
      </h3>
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-3">
        <TextField label={t("form.name")} required readOnly={!editable} error={fieldError("name", t("form.nameInvalid"))} {...register("name")} />
        <TextField
          label={t("form.email")}
          required
          type="email"
          dir="ltr"
          autoComplete="off"
          readOnly={!editable}
          className="text-start font-latin"
          hint={editable ? t("form.emailHint") : undefined}
          error={fieldError("email", t("form.emailInvalid"))}
          {...register("email")}
        />
        <TextField
          label={t("form.phone")}
          type="tel"
          dir="ltr"
          // eslint-disable-next-line no-restricted-syntax -- L2: the shape of a phone number (Latin, left to right), not a word to translate
          placeholder="+9715XXXXXXXX"
          readOnly={!editable}
          className="text-start font-latin"
          hint={t("form.phoneHint")}
          error={fieldError("phone", t("form.phoneInvalid"))}
          {...register("phone")}
        />
        <Select
          label={t("form.locale")}
          disabled={!editable}
          options={[
            { value: "ar", label: t("locales.ar") },
            { value: "en", label: t("locales.en") },
          ]}
          {...register("locale")}
        />
        {isStale(error) ? <StaleNotice onReload={reload} /> : error ? <Notice tone="danger">{describe(error)}</Notice> : null}
        {editable && (
          <Button ref={buttonRef} type="submit" variant="secondary" loading={secured.pending} disabled={!isDirty} className="self-start">
            {t("saveDetails")}
          </Button>
        )}
      </form>
      {secured.dialog}
    </section>
  );
}

const rolesOf = (user: StaffUser) => user.roles;

function RolesForm({ user, onReload, onTwoFactorNowRequired }: { user: StaffUser; onReload: () => Promise<void>; onTwoFactorNowRequired: () => void }) {
  const t = useTranslations("admin.users");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  const secured = useSecuredSave();
  const { headingRef, buttonRef, returnFocusTo } = useSectionFocus();
  const roles = useRoles();
  const { selected, added, removed, changed, version, toggle, clear } = useListDraft(user, rolesOf);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const roleLabel = (name: string) => roles.data?.find((r) => r.name === name)?.label ?? name;
  // Known before the request: the system administrator role and a role the API marks as requiring two-factor.
  const addsProtected = added.some((name) => name === "system_admin" || roles.data?.find((r) => r.name === name)?.requires_two_factor === true);

  const reload = async () => {
    await onReload();
    headingRef.current?.focus();
    clear();
    setError(null);
    toast.info(t("stale.reloaded"));
  };

  const save = () => {
    setError(null);
    setConfirming(false);
    return secured.start({
      askFirst: addsProtected,
      title: t("reentry.rolesTitle", { name: user.name }),
      description: t("reentry.rolesBody"),
      confirmLabel: t("saveRoles"),
      returnFocusTo,
      run: async (reentry) => {
        const updated = await setStaffUserRoles(user.id, [...selected], version, reentry);
        applyUser(updated);
        clear();
        toast.success(t("rolesSaved"));
        // The API's own flag: this change made two-factor required for the person (P6-X34).
        if (updated.two_factor_required && !user.two_factor_required) onTwoFactorNowRequired();
      },
      onError: (e) => {
        setError(e);
        return true;
      },
    });
  };

  return (
    <section aria-labelledby={`roles-${user.id}`} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 ref={headingRef} tabIndex={-1} id={`roles-${user.id}`} className="text-base font-bold text-ink-900">
        {t("rolesTitle")}
      </h3>
      {loadFailed(roles) ? (
        <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />
      ) : !roles.data ? (
        <LoadingBlock lines={3} />
      ) : (
        <CheckboxGroup legend={<span className="sr-only">{t("rolesTitle")}</span>} hint={t("rolesHint")}>
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.data.map((role) => (
              <Checkbox
                key={role.name}
                label={role.label}
                disabled={!user.can.change_roles}
                checked={selected.includes(role.name)}
                onChange={(e) => toggle(role.name, e.target.checked)}
              />
            ))}
          </div>
        </CheckboxGroup>
      )}
      {isStale(error) ? <StaleNotice onReload={reload} /> : error ? <Notice tone="danger">{describe(error)}</Notice> : null}
      {user.can.change_roles && (
        <Button ref={buttonRef} variant="secondary" className="self-start" disabled={!changed} loading={secured.pending} onClick={() => setConfirming(true)}>
          {t("saveRoles")}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("rolesConfirmTitle", { name: user.name })}
        description={t("rolesConfirmBody")}
        confirmLabel={t("saveRoles")}
        onConfirm={() => void save()}
      >
        <ul className="flex flex-col gap-1 text-sm">
          {added.map((r) => (
            <li key={`+${r}`} className="text-success-700">
              {t("roleAdded", { role: roleLabel(r) })}
            </li>
          ))}
          {removed.map((r) => (
            <li key={`-${r}`} className="text-danger-700">
              {t("roleRemoved", { role: roleLabel(r) })}
            </li>
          ))}
          {selected.length === 0 && <li className="font-medium text-warning-700">{t("noRolesWarning")}</li>}
        </ul>
      </ConfirmDialog>
      {secured.dialog}
    </section>
  );
}

const REASON_MAX = 500;

/** Suspend, reactivate or unlock: shown by the API's `can.suspend` and `can.activate`, never by a rule of ours. */
function StatusSection({ user, onReload }: { user: StaffUser; onReload: () => Promise<void> }) {
  const t = useTranslations("admin.users");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  const [dialog, setDialog] = useState<"suspend" | "activate" | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const { headingRef, returnFocusTo } = useSectionFocus();
  // After a stale 409 was reloaded: the dialog says so and keeps the reason.
  const [reloaded, setReloaded] = useState(false);

  const suspended = user.status === "suspended";
  const locked = isLocked(user);

  const change = useMutation({
    mutationFn: (action: "suspend" | "activate") =>
      action === "suspend" ? suspendStaffUser(user.id, reason.trim(), user.version) : activateStaffUser(user.id, reason.trim()),
    onSuccess: (updated, action) => {
      applyUser(updated);
      toast.success(action === "suspend" ? t("suspended") : t("activated"));
      close();
    },
  });

  const open = (action: "suspend" | "activate") => {
    change.reset();
    setReason("");
    setReasonError(null);
    setReloaded(false);
    setDialog(action);
  };
  function close() {
    setDialog(null);
  }

  const reload = async () => {
    await onReload();
    change.reset();
    setReloaded(true);
  };
  // The person as read again may be suspended already (or active again): there is nothing left to confirm then.
  if (dialog !== null && !(dialog === "suspend" ? user.can.suspend : user.can.activate)) setDialog(null);

  const confirm = () => {
    const trimmed = reason.trim();
    if (dialog === "suspend" && trimmed === "") {
      showFieldError(() => setReasonError(t("reasonRequired")), reasonRef.current);
      return;
    }
    if (trimmed.length > REASON_MAX) {
      showFieldError(() => setReasonError(t("reasonLength")), reasonRef.current);
      return;
    }
    setReloaded(false);
    if (dialog) change.mutate(dialog);
  };

  // One's own record: the API never allows suspending it, so the section says why the button is missing.
  const own = user.is_self && !user.can.suspend;
  if (!user.can.suspend && !user.can.activate && !suspended && !locked && !own) return null;

  return (
    <section aria-labelledby={`status-${user.id}`} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 ref={headingRef} tabIndex={-1} id={`status-${user.id}`} className="text-base font-bold text-ink-900">
        {t("statusTitle")}
      </h3>
      {own && <p className="text-sm/6 text-ink-600">{t("cannotSuspendSelf")}</p>}
      {(suspended || locked) && <p className="text-sm/6 text-ink-600">{suspended ? t("suspendedBody") : t("lockedBody")}</p>}
      {user.can.activate && (
        <Button variant="secondary" className="self-start" onClick={() => open("activate")} icon={<UserCheck aria-hidden className="size-4" />}>
          {suspended ? t("activate") : locked ? t("unlock") : t("activate")}
        </Button>
      )}
      {user.can.suspend && (
        <>
          <p className="text-sm/6 text-ink-600">{t("suspendIntro")}</p>
          <Button variant="danger" className="self-start" onClick={() => open("suspend")} icon={<ShieldOff aria-hidden className="size-4" />}>
            {t("suspend")}
          </Button>
        </>
      )}

      <ConfirmDialog
        open={dialog !== null}
        onOpenChange={(o) => !o && close()}
        title={dialog === "suspend" ? t("suspendTitle", { name: user.name }) : t("activateTitle", { name: user.name })}
        description={dialog === "suspend" ? t("suspendBody") : t("activateBody")}
        confirmLabel={dialog === "suspend" ? t("suspend") : suspended ? t("activate") : t("unlock")}
        tone={dialog === "suspend" ? "danger" : "primary"}
        pending={change.isPending}
        onConfirm={confirm}
        returnFocusTo={returnFocusTo}
      >
        <TextArea
          ref={reasonRef}
          label={dialog === "suspend" ? t("reason") : t("reasonOptional")}
          required={dialog === "suspend"}
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(null);
          }}
          error={reasonError}
        />
        {change.error &&
          (isStale(change.error) ? <StaleNotice keepsInput onReload={reload} /> : <Notice tone="danger">{describe(change.error)}</Notice>)}
        {reloaded && <Notice tone="info">{t("stale.latest")}</Notice>}
      </ConfirmDialog>
    </section>
  );
}

/** The person's trail in the audit log (two links, only for someone who may read the log). */
function ActivitySection({ user }: { user: StaffUser }) {
  const t = useTranslations("admin.users.activity");
  const { can } = useAdminSession();
  if (!can("audit.view")) return null;
  return (
    <section aria-labelledby={`activity-${user.id}`} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 id={`activity-${user.id}`} className="text-base font-bold text-ink-900">
        {t("title")}
      </h3>
      <p className="text-sm/6 text-ink-600">{t("intro")}</p>
      <div className="flex flex-col gap-1">
        <AuditTrailLink subjectType="staff_user" subjectId={user.id} name={user.name} />
        <Link href={auditActorHref(user.id)} className="touch-target inline-flex w-fit items-center text-sm font-bold text-petrol-700">
          {t("madeBy")}
        </Link>
      </div>
    </section>
  );
}
