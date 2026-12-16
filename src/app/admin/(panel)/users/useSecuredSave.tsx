"use client";

import { useCallback, useState, type ReactNode } from "react";
import type { FocusTarget } from "@/components/admin";
import { asksForReentry, type Reentry } from "@/lib/admin/users/reentry";
import { ReentryDialog } from "./ReentryDialog";

/** One save that may need the re-entry. */
export type SecuredSave = {
  /**
   * True when what is being saved is known to need the re-entry: a changed address, a protected role, a `sensitive` permission.
   * Asking first matters: the API counts a save sent without it as a failed sign-in of the acting person (A2-01).
   * False: send first, ask when the API says so.
   */
  askFirst: boolean;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: ReactNode;
  tone?: "primary" | "danger";
  /** Where focus goes when the dialog closes: the confirm dialog before it is gone, so there is no opener to return to. */
  returnFocusTo?: FocusTarget;
  /** Sends the save (with the re-entry when there is one) and handles its success; throws what the API answered. */
  run: (reentry: Reentry | null) => Promise<void>;
  /** An answer that is not the re-entry's own: the caller shows it where the form is. Returns true when it dealt with it. */
  onError: (error: unknown) => boolean | void;
};

/**
 * The flow around THE re-entry dialog (L-W2-01): `start(save)` either opens the dialog at once (`askFirst`) or sends the
 * save without it and opens the dialog when the API answers INVALID_PASSWORD or TWO_FACTOR_REQUIRED. What the person
 * typed in the form stays where it is: the save closure holds the form's values, the dialog only the re-entry. A save
 * with fields of its own in the dialog (a reason) uses ReentryDialog directly.
 * `dialog` goes into the caller's tree.
 */
export function useSecuredSave() {
  const [save, setSave] = useState<SecuredSave | null>(null);
  const [pending, setPending] = useState(false);

  const start = useCallback(async (next: SecuredSave) => {
    if (next.askFirst) {
      setSave(next);
      return;
    }
    setPending(true);
    try {
      await next.run(null);
    } catch (error) {
      if (asksForReentry(error)) setSave(next);
      else next.onError(error);
    } finally {
      setPending(false);
    }
  }, []);

  const dialog = save ? (
    <ReentryDialog
      title={save.title}
      description={save.description}
      confirmLabel={save.confirmLabel}
      tone={save.tone}
      returnFocusTo={save.returnFocusTo}
      onClose={() => setSave(null)}
      onSubmit={async (reentry) => {
        await save.run(reentry);
        setSave(null);
      }}
      onOtherError={(error) => {
        const handled = save.onError(error);
        if (handled === false) return false;
        setSave(null);
        return true;
      }}
    />
  ) : null;

  return { start, pending, dialog };
}
