"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog, Notice, TextField, type FocusTarget } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { cleanCode, reentryFieldCode, type Reentry } from "@/lib/admin/users/reentry";
import { useAdminSession } from "@/lib/admin/session";
import { lockoutMinutes } from "@/lib/admin/login-machine";
import { useUsersError } from "@/lib/admin/users/errors";

/**
 * THE re-entry dialog of A13 (P6-X06, P6-X35, L-W2-01). Every save that needs it asks here, for the person's current
 * password and, when /admin/me says they have two-factor on, for the six-digit code: the security actions, a changed
 * e-mail address, a new person with an admin or two-factor role, and the three PUTs that give rights.
 *
 * The password and the code live in this component's state and nowhere else: not in the caller's mutation variables
 * (React Query keeps those in its cache), not in a URL, storage, log or error report. They are cleared after every
 * answer, success or not, and the component is mounted only while it is open, so closing drops them too.
 *
 * `onSubmit` sends the save with the re-entry and throws what the API answered. The four answers of the re-entry
 * (INVALID_PASSWORD, TWO_FACTOR_REQUIRED, TWO_FACTOR_INVALID, ACCOUNT_LOCKED) stay here, each with its own sentence at its
 * own field; anything else goes to `onOtherError`, which returns true when it dealt with it (closed the dialog and said
 * so), else the sentence shows in the dialog. Each refusal is a live region of its own: when it was sent with Enter,
 * focus is in the field already and nothing else would say why the field was emptied.
 */
export function ReentryDialog({
  title,
  description,
  confirmLabel,
  tone,
  children,
  validate,
  onSubmit,
  onClose,
  onOtherError,
  returnFocusTo,
}: {
  title: ReactNode;
  description: ReactNode;
  confirmLabel: ReactNode;
  tone?: "primary" | "danger";
  /** Fields of the save itself above the re-entry (a reason). */
  children?: ReactNode;
  /** Checks those fields; false stops the submit (the caller shows what is wrong). */
  validate?: () => boolean;
  onSubmit: (reentry: Reentry) => Promise<void>;
  onClose: () => void;
  onOtherError?: (error: unknown) => boolean;
  /** Where focus goes on close when what had it at opening is gone (see useReturnFocus). */
  returnFocusTo?: FocusTarget;
}) {
  const t = useTranslations("admin.users.reentry");
  const errors = useTranslations("admin.errors");
  const describeUsers = useUsersError();
  const { me } = useAdminSession();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  // The API can ask for a code the page did not expect (the person turned two-factor on in another tab).
  const [codeAsked, setCodeAsked] = useState(false);
  const [pending, setPending] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [otherError, setOtherError] = useState<string | null>(null);
  // Counts the submits: the same sentence twice in a row is a new live region, so it is said again.
  const [attempt, setAttempt] = useState(0);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const showCode = me.two_factor_enabled || codeAsked;

  // The code field may only just have mounted (the API asked for a code the page did not expect): focus it once its sentence shows.
  useEffect(() => {
    if (codeError) codeRef.current?.focus();
  }, [codeError]);

  const submit = async () => {
    if (validate && !validate()) return;
    setAttempt((n) => n + 1);
    setPasswordError(null);
    setCodeError(null);
    setOtherError(null);
    if (password === "") {
      setPasswordError(t("passwordRequired"));
      passwordRef.current?.focus();
      return;
    }
    if (showCode && code.length !== 6) {
      setCodeError(t("codeRequired"));
      codeRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      await onSubmit({ current_password: password, ...(showCode ? { two_factor_code: code } : {}) });
    } catch (error) {
      const field = reentryFieldCode(error);
      if (field === "INVALID_PASSWORD") {
        setPasswordError(errors("invalidPassword"));
        passwordRef.current?.focus();
      } else if (field === "ACCOUNT_LOCKED") {
        const seconds = error instanceof AdminApiError ? error.retryAfterSeconds : null;
        setPasswordError(errors("accountLocked", { minutes: lockoutMinutes(seconds) }));
        passwordRef.current?.focus();
      } else if (field === "TWO_FACTOR_REQUIRED" || field === "TWO_FACTOR_INVALID") {
        setCodeAsked(true);
        setCodeError(errors(field === "TWO_FACTOR_REQUIRED" ? "twoFactorRequired" : "twoFactorInvalid"));
      } else if (!onOtherError?.(error)) {
        setOtherError(describeUsers(error));
      }
    } finally {
      // Whatever the answer: nothing typed stays behind.
      setPassword("");
      setCode("");
      setPending(false);
    }
  };

  const spoken = (sentence: string | null) =>
    sentence && (
      <span key={attempt} role="alert">
        {sentence}
      </span>
    );

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          setPassword("");
          setCode("");
          onClose();
        }
      }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      tone={tone}
      pending={pending}
      onConfirm={() => void submit()}
      returnFocusTo={returnFocusTo}
    >
      {children}
      <fieldset className="flex flex-col gap-3 rounded-md border border-line p-3">
        <legend className="px-1 text-sm font-bold text-ink-900">{t("legend")}</legend>
        <p className="text-xs/5 text-ink-600">{t("why")}</p>
        <TextField
          ref={passwordRef}
          label={t("password")}
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setPasswordError(null);
          }}
          error={spoken(passwordError)}
        />
        {showCode && (
          <TextField
            ref={codeRef}
            label={t("code")}
            hint={t("codeHint")}
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            maxLength={12}
            className="text-start font-latin tracking-widest"
            value={code}
            onChange={(e) => {
              setCode(cleanCode(e.target.value));
              setCodeError(null);
            }}
            error={spoken(codeError)}
          />
        )}
      </fieldset>
      {otherError && <Notice tone="danger">{otherError}</Notice>}
    </ConfirmDialog>
  );
}
