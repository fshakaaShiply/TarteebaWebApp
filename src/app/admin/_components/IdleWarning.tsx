"use client";

import * as RadixDialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/admin";
import { useReturnFocus } from "@/components/admin/Dialog";
import { AdminApiError, adminApi, backgroundPoll, lastAdminActivity, onAdminActivity, unwrap } from "@/lib/admin/client";
import { fetchMe } from "@/lib/admin/endpoints";
import { adminKeys } from "@/lib/admin/keys";
import { useAdminSession } from "@/lib/admin/session";

/*
 * The warning before the idle sign-out (ux.md §3.8, WCAG 2.2.1, P6-U17).
 *
 *   - The timeout is the integer `me.session.idle_timeout_minutes` (5–240, the API clamps it): there is no "off".
 *   - What counts as activity is what the API counts: every successful call but a background poll (lib/admin/client.ts
 *     records it, and shares it with the other tabs through localStorage, so a person working in one tab is not warned in
 *     another). A call that failed (the API restarting, 502) proves nothing: "Stay signed in" then keeps the dialog open and
 *     says so.
 *   - A computer clock that is set back keeps the idle time counted so far: the stamps move back with the clock.
 *   - The dialog opens two minutes before the timeout (a 5-minute timeout: at minute 3), keeps the focus on "Stay signed
 *     in" and tells the minutes left in a polite live region that changes every 30 seconds, not every second.
 *   - "Stay signed in" is a plain GET /admin/me: the API counts it, so the timeout starts over. If the session's 12-hour
 *     maximum is over, the API answers 401 and the session's own redirect leads to the sign-in page with its message: the
 *     warning never offers a way to carry on in a session the server has ended.
 *   - At the timeout the dialog asks the API itself with a background poll (it must not keep the session alive): a 401
 *     SESSION_EXPIRED leads to the same redirect and is the last question. An answer that says the session is still alive
 *     (the API saw activity this tab did not) is asked again after 30 seconds instead of in a loop.
 */

export const WARN_BEFORE_MS = 2 * 60_000;
const STEP_MS = 30_000;

export function IdleWarning() {
  const { me, logout } = useAdminSession();
  const t = useTranslations("admin.session.idle");
  const queryClient = useQueryClient();
  const timeoutMs = me.session.idle_timeout_minutes * 60_000;

  const [last, setLast] = useState(() => lastAdminActivity() ?? Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  // The idle time (its `last`) in which "Stay signed in" failed: activity since then makes the error old news.
  const [failedFor, setFailedFor] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  // Which question to the API has been answered: the person's last activity and the round make one episode.
  const [answered, setAnswered] = useState("");
  const stayRef = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus();

  // The clock, and this tab's and the other tabs' activity.
  useEffect(() => {
    let seen = Date.now();
    const tick = () => {
      const at = Date.now();
      // Set back (a wrong clock corrected): what the person was idle so far stays idle.
      const back = seen - at;
      seen = at;
      if (back > 0) setLast((previous) => Math.min(previous - back, at));
      setNow(at);
    };
    const id = setInterval(tick, 1000);
    // A hidden tab's timers run late, so a tab that comes back (or a laptop that wakes) looks again at once.
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    const unsubscribe = onAdminActivity((at) => {
      // The clock first: a stamp made after it was set back must not be moved back with the old one.
      tick();
      setLast((previous) => Math.max(previous, at));
    });
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
      unsubscribe();
    };
  }, []);

  const idle = now - last;
  const open = idle >= timeoutMs - WARN_BEFORE_MS;
  const expired = idle >= timeoutMs;
  const failed = failedFor === last;

  const episode = `${last}:${round}`;
  const checking = expired && answered !== episode;

  // At the timeout: ask the API, as a poll, so the question does not keep the session alive.
  useEffect(() => {
    if (!expired) return;
    let cancelled = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (cancelled) return;
      setAnswered(episode);
      again = setTimeout(() => setRound((r) => r + 1), STEP_MS);
    };
    unwrap(adminApi.GET("/v1/admin/me", { headers: backgroundPoll(true) })).then(done, (error: unknown) => {
      // A 401 is on its way to the sign-in page already (session.tsx): nothing more to ask.
      if (!(error instanceof AdminApiError && error.status === 401)) done();
    });
    return () => {
      cancelled = true;
      clearTimeout(again);
    };
  }, [expired, round, episode]);

  const stay = useCallback(async () => {
    setBusy(true);
    setFailedFor(null);
    try {
      // Not a poll: the API counts it and the client records it (client.ts), which closes the dialog.
      const fresh = await fetchMe();
      queryClient.setQueryData(adminKeys.me(), fresh);
    } catch (error) {
      // A 401 is on its way to the sign-in page already (session.tsx); anything else can be tried again.
      if (!(error instanceof AdminApiError && error.status === 401)) setFailedFor(last);
    } finally {
      setBusy(false);
    }
  }, [queryClient, last]);

  useEffect(() => {
    if (failed) stayRef.current?.focus();
  }, [failed]);

  // The minutes left, as of the last 30-second step since the dialog opened.
  const openedAt = last + timeoutMs - WARN_BEFORE_MS;
  const shownAt = openedAt + Math.max(0, Math.floor((now - openedAt) / STEP_MS)) * STEP_MS;
  const minutes = Math.max(0, Math.ceil((last + timeoutMs - shownAt) / 60_000));

  return (
    <RadixDialog.Root open={open}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[60] bg-ink-900/40" />
        <RadixDialog.Content
          role="alertdialog"
          onOpenAutoFocus={(event) => {
            focus.onOpenAutoFocus();
            event.preventDefault();
            stayRef.current?.focus();
          }}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed inset-0 z-[70] m-auto flex h-fit w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-lg bg-surface p-5 shadow-card"
        >
          <div className="flex flex-col gap-1.5">
            <RadixDialog.Title className="text-lg/7 font-bold text-ink-900">{t("title")}</RadixDialog.Title>
            <RadixDialog.Description className="text-sm/6 text-ink-600">{t("body")}</RadixDialog.Description>
          </div>
          <p role="status" aria-live="polite" className="text-base font-bold text-ink-900">
            {expired && checking ? t("checking") : t("remaining", { minutes })}
          </p>
          {failed && (
            <p role="alert" className="text-sm text-danger-700">
              {t("failed")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => void logout()} disabled={busy}>
              {t("signOut")}
            </Button>
            <Button ref={stayRef} loading={busy} onClick={() => void stay()}>
              {t("stay")}
            </Button>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
