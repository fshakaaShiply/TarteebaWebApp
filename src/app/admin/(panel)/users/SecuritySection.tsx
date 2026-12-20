"use client";

import { useMutation } from "@tanstack/react-query";
import { KeyRound, LogOut, MailPlus, ShieldX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button, ConfirmDialog, Notice, TextArea, showFieldError, useToast, type FocusTarget } from "@/components/admin";
import { forceStaffPasswordReset, resendStaffInvitation, resetStaffTwoFactor, signOutStaffUser } from "@/lib/admin/endpoints";
import type { StaffUser } from "@/lib/admin/types";
import { useUsersError } from "@/lib/admin/users/errors";
import { ReentryDialog } from "./ReentryDialog";
import { TwoFactorBadge, useApplyUser, useSectionFocus } from "./shared";

const REASON_MAX = 500;

type Action = "reset_two_factor" | "reset_password" | "sign_out";

/**
 * The security of one person (design §6.1): two-factor state and the four actions of API slice A2. Each button shows
 * only when the API's own `can` flag for it is true; the API refuses the rest (P6-A50). The two that take an account over
 * (two-factor reset, forced password reset) need a reason and THE re-entry dialog; signing out everywhere asks for an
 * optional reason; the invitation is sent again with one click.
 */
export function SecuritySection({ user }: { user: StaffUser }) {
  const t = useTranslations("admin.users.security");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  // A done action takes its own button away (the flag of `can` turns false): focus then goes to the heading.
  const { headingRef, returnFocusTo } = useSectionFocus();
  const [action, setAction] = useState<Action | null>(null);

  const invitation = useMutation({
    mutationFn: () => resendStaffInvitation(user.id),
    onSuccess: (updated) => {
      applyUser(updated);
      toast.success(t("invitationSent", { email: updated.email }));
    },
  });

  const { can } = user;
  const anyAction = can.reset_two_factor || can.reset_password || can.resend_invitation || can.sign_out;

  return (
    <section aria-labelledby={`security-${user.id}`} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 ref={headingRef} tabIndex={-1} id={`security-${user.id}`} className="text-base font-bold text-ink-900">
        {t("title")}
      </h3>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-ink-600">{t("twoFactor")}</span>
        <TwoFactorBadge user={user} />
      </div>
      {user.two_factor_required && !user.two_factor_enabled && <p className="text-sm/6 text-ink-600">{t("twoFactorRequiredBody")}</p>}
      {user.password_reset_pending && <p className="text-sm/6 text-ink-600">{t("passwordResetPending")}</p>}
      {anyAction && (
        <div className="flex flex-wrap gap-2">
          {can.resend_invitation && (
            <Button variant="secondary" size="sm" loading={invitation.isPending} onClick={() => invitation.mutate()} icon={<MailPlus aria-hidden className="size-4" />}>
              {t("resendInvitation")}
            </Button>
          )}
          {can.reset_two_factor && (
            <Button variant="secondary" size="sm" onClick={() => setAction("reset_two_factor")} icon={<ShieldX aria-hidden className="size-4" />}>
              {t("resetTwoFactor")}
            </Button>
          )}
          {can.reset_password && (
            <Button variant="secondary" size="sm" onClick={() => setAction("reset_password")} icon={<KeyRound aria-hidden className="size-4" />}>
              {t("forcePasswordReset")}
            </Button>
          )}
          {can.sign_out && (
            <Button variant="secondary" size="sm" onClick={() => setAction("sign_out")} icon={<LogOut aria-hidden className="size-4 rtl:-scale-x-100" />}>
              {t("signOut")}
            </Button>
          )}
        </div>
      )}
      {invitation.error && <Notice tone="danger">{describe(invitation.error)}</Notice>}
      {(action === "reset_two_factor" || action === "reset_password") && (
        <TakeoverActionDialog key={action} user={user} action={action} onClose={() => setAction(null)} returnFocusTo={returnFocusTo} />
      )}
      {action === "sign_out" && <SignOutDialog user={user} onClose={() => setAction(null)} returnFocusTo={returnFocusTo} />}
    </section>
  );
}

/** Two-factor reset and forced password reset: a reason, THE re-entry, then the request. */
function TakeoverActionDialog({
  user,
  action,
  onClose,
  returnFocusTo,
}: {
  user: StaffUser;
  action: "reset_two_factor" | "reset_password";
  onClose: () => void;
  returnFocusTo: FocusTarget;
}) {
  const t = useTranslations("admin.users.security");
  const toast = useToast();
  const applyUser = useApplyUser();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const resetTwoFactor = action === "reset_two_factor";

  const validate = () => {
    const trimmed = reason.trim();
    if (trimmed === "") {
      showFieldError(() => setReasonError(t("reasonRequired")), reasonRef.current);
      return false;
    }
    if (trimmed.length > REASON_MAX) {
      showFieldError(() => setReasonError(t("reasonLength")), reasonRef.current);
      return false;
    }
    return true;
  };

  return (
    <ReentryDialog
      title={t(resetTwoFactor ? "resetTwoFactorTitle" : "forcePasswordResetTitle", { name: user.name })}
      description={t(resetTwoFactor ? "resetTwoFactorBody" : "forcePasswordResetBody")}
      confirmLabel={t(resetTwoFactor ? "resetTwoFactor" : "forcePasswordReset")}
      tone="danger"
      validate={validate}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      onSubmit={async (reentry) => {
        const updated = resetTwoFactor
          ? await resetStaffTwoFactor(user.id, reason.trim(), reentry)
          : await forceStaffPasswordReset(user.id, reason.trim(), reentry);
        applyUser(updated);
        toast.success(t(resetTwoFactor ? "twoFactorWasReset" : "passwordWasReset", { name: user.name }));
        onClose();
      }}
    >
      <TextArea
        ref={reasonRef}
        label={t("reason")}
        required
        rows={3}
        maxLength={REASON_MAX}
        hint={t("reasonHint")}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setReasonError(null);
        }}
        error={reasonError}
      />
    </ReentryDialog>
  );
}

function SignOutDialog({ user, onClose, returnFocusTo }: { user: StaffUser; onClose: () => void; returnFocusTo: FocusTarget }) {
  const t = useTranslations("admin.users.security");
  const describe = useUsersError();
  const toast = useToast();
  const applyUser = useApplyUser();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const signOut = useMutation({
    mutationFn: () => signOutStaffUser(user.id, reason.trim()),
    onSuccess: (result) => {
      // Nothing about the person changed (the counter is on the server): the list and the drawer are read again.
      applyUser(user);
      toast.success(t("signedOut", { name: user.name, sessions: result.sessions_revoked, tokens: result.tokens_revoked }));
      onClose();
    },
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("signOutTitle", { name: user.name })}
      description={t("signOutBody")}
      confirmLabel={t("signOut")}
      tone="danger"
      pending={signOut.isPending}
      returnFocusTo={returnFocusTo}
      onConfirm={() => {
        if (reason.trim().length > REASON_MAX) {
          showFieldError(() => setReasonError(t("reasonLength")), reasonRef.current);
          return;
        }
        signOut.mutate();
      }}
    >
      <TextArea
        ref={reasonRef}
        label={t("reasonOptional")}
        rows={3}
        maxLength={REASON_MAX}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setReasonError(null);
        }}
        error={reasonError}
      />
      {signOut.error && <Notice tone="danger">{describe(signOut.error)}</Notice>}
    </ConfirmDialog>
  );
}
