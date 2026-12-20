"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, ConfirmDialog, LoadingBlock, Notice, Select, TextField } from "@/components/admin";
import { isIsoDate, isolate } from "@/lib/admin/format";
import { conflictEntries, notAssignableOf } from "@/lib/admin/subscriptions/actions";
import { changeLiveOutDay, previewLiveOutDay, type LiveOutDayInput } from "@/lib/admin/subscriptions/endpoints";
import { useSubscriptionErrorMessage } from "@/lib/admin/subscriptions/errors";
import { subscriptionKeys } from "@/lib/admin/subscriptions/keys";
import { useSubscriptionText } from "@/lib/admin/subscriptions/text";
import { ChangedNotice, DRY_RUN, ErrorNotice, Ltr, PreviewBox, ShiftNote, TermsRow, hasFieldErrors, removedByPlace, useDialogMutation, useFieldError, type SubscriptionDialogProps } from "./kit";
import { RefusedWorkers, UnfitList } from "./SubscriptionBits";
import { WorkerPicker } from "./WorkerPicker";

type Change = LiveOutDayInput["change"];

/** The changes a day of this type can take: a service day becomes an absence or a public holiday; anything else goes back to service. */
export function changesFor(type: string): Change[] {
  return type === "service" ? ["absence", "public_holiday"] : ["service"];
}

/**
 * "Edit this day only" / "Edit following days" of a Live-out contract: mark a day an absence (with a substitute, or
 * credited), a public holiday, or back to service. The preview lists each day before and after, the substitute, the
 * credited days and the days the substitute could not cover (they are credited as without one); following days run
 * to the end of the period or to the date given. The primary worker is booked for the whole day, so nothing else is
 * checked on the client. The new end of the term is the API's. Nothing is sent before the preview of the current
 * choice is on screen. Each day's substitute comes named (`{id, name}`, P4-241); a substitute the API refuses (422
 * WORKER_NOT_ASSIGNABLE) is named with her role and why.
 */
export function LiveOutDayDialog({
  subscription,
  date,
  type,
  scope: initialScope,
  onClose,
  onStale,
  changed,
  returnFocusTo,
}: SubscriptionDialogProps & { date: string; type: string; scope: "this" | "following" }) {
  const t = useTranslations("admin.subscriptions.day");
  const text = useSubscriptionText();
  const describe = useSubscriptionErrorMessage();
  const fieldError = useFieldError();
  const changes = changesFor(type);
  const [change, setChange] = useState<Change>(changes[0]);
  const [scope, setScope] = useState<"this" | "following">(initialScope);
  const [until, setUntil] = useState("");
  const [substitute, setSubstitute] = useState("");
  const [problem, setProblem] = useState(false);
  const primaryId = subscription.workers.primary?.id ?? null;

  const input: LiveOutDayInput = {
    change,
    scope,
    ...(scope === "following" && isIsoDate(until) ? { until } : {}),
    ...(change === "absence" && substitute ? { substitute_worker_id: Number(substitute) } : {}),
  };
  const untilInvalid = scope === "following" && until !== "" && (!isIsoDate(until) || until < date);
  const body = JSON.stringify(input);
  const preview = useQuery({
    queryKey: subscriptionKeys.preview("day", subscription.id, subscription.version, date, body),
    queryFn: () => previewLiveOutDay(subscription.id, date, input),
    enabled: !untilInvalid,
    ...DRY_RUN,
  });

  const mutation = useDialogMutation({
    subscription,
    onClose,
    onStale,
    op: "live-out-day",
    send: (body: LiveOutDayInput, key) => changeLiveOutDay(subscription.id, date, body, subscription.version, key),
    done: (result) => ({
      detail: result.data,
      message: result.unfit.length > 0 ? t("doneUnfit", { count: result.unfit.length }) : t("done"),
      tone: result.unfit.length > 0 ? "info" : "success",
    }),
  });

  const terms = untilInvalid ? undefined : preview.data;
  const movesEnd = !!terms?.term_end_date && terms.term_end_date !== subscription.term_end_date;
  const removed = removedByPlace(terms?.removed_dates, subscription.term_end_date);
  // The write's refusal, else the preview's (it checks the same substitute).
  const refused = mutation.error ? notAssignableOf(mutation.error) : notAssignableOf(preview.error);
  const submit = () => {
    // The preview first (§9.1): absences and credits over a range are applied only once its days are on screen.
    if (!terms) {
      setProblem(true);
      return;
    }
    setProblem(false);
    mutation.mutate(input);
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={scope === "this" ? t("titleThis", { date: text.dateShort(date) }) : t("titleFollowing", { date: text.dateShort(date) })}
      description={t("body")}
      confirmLabel={t("submit")}
      size="lg"
      pending={mutation.isPending}
      onConfirm={submit}
      returnFocusTo={returnFocusTo}
    >
      <ChangedNotice changed={changed} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("change")}
          required
          value={change}
          onChange={(e) => {
            setChange(e.target.value as Change);
            mutation.reset();
          }}
          options={changes.map((c) => ({ value: c, label: t(`changes.${c}`) }))}
        />
        <Select
          label={t("scope")}
          required
          value={scope}
          onChange={(e) => setScope(e.target.value as "this" | "following")}
          options={[
            { value: "this", label: t("scopeThis") },
            { value: "following", label: t("scopeFollowing") },
          ]}
        />
      </div>
      {scope === "following" && (
        <TextField
          type="date"
          label={t("until")}
          hint={t("untilHint")}
          value={until}
          min={date}
          dir="ltr"
          className="font-latin text-start"
          onChange={(e) => setUntil(e.target.value)}
          error={untilInvalid ? t("untilInvalid") : fieldError(mutation.error, "until", t("untilInvalid"))}
        />
      )}
      {change === "absence" && (
        <WorkerPicker
          subscriptionId={subscription.id}
          staffRole="backup"
          from={date}
          label={t("substitute")}
          value={substitute}
          onChange={setSubstitute}
          excludeId={primaryId}
          placeholder={t("noSubstitute")}
          hint={t("substituteHint")}
        />
      )}

      {untilInvalid ? null : preview.isPending ? (
        <LoadingBlock lines={3} />
      ) : !terms ? (
        <Notice
          tone="danger"
          action={
            <Button variant="secondary" size="sm" className="self-start" onClick={() => void preview.refetch()}>
              {t("retryPreview")}
            </Button>
          }
        >
          {describe(preview.error)}
        </Notice>
      ) : (
        <PreviewBox title={t("previewTitle")}>
          <ul className="flex flex-col gap-1">
            {terms.days.map((d) => (
              <li key={d.date} className="flex flex-wrap items-baseline gap-x-2">
                <Ltr>{text.dateShort(d.date)}</Ltr>
                <span className="text-ink-600">
                  {/* The arrow follows the reading direction ("خدمة ← غياب" in Arabic), as the history's change does. */}
                  {t.rich("beforeAfter", {
                    from: text.day(d.before),
                    to: text.day(d.after),
                    b: (chunks) => <span className="font-medium text-ink-900">{chunks}</span>,
                  })}
                </span>
                {d.substitute !== null && <span>{t("substituteIs", { name: isolate(d.substitute.name) })}</span>}
                {d.credited && <span className="text-success-700">{t("credited")}</span>}
                {d.appended_date && <span className="text-ink-600">{t("appended", { date: text.dateShort(d.appended_date) })}</span>}
              </li>
            ))}
          </ul>
          {/* The API's term_end_date is the subscription's term end (the paid periods'); a change inside a later,
              unpaid period moves that period's end (each day's "added on" says where), never this one. Shown only
              when it moves. A credited day or a holiday served again takes a day off the end of the chain (named:
              removed_dates, P4-267): the day appended for it when no next period is open (the term's own last day,
              "Removed from the end"); with the next period open, that period's last day ("Removed from the next
              period's end"), the term's last day staying to open that period (P4-218). */}
          {(movesEnd || removed.term.length > 0 || removed.next.length > 0) && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              {movesEnd && <TermsRow label={t("newEnd")} value={text.dateShort(terms.term_end_date)} />}
              {removed.term.length > 0 && <TermsRow label={t("removed")} value={text.list(removed.term.map((d) => text.dateShort(d)))} />}
              {removed.next.length > 0 && <TermsRow label={t("removedNext")} value={text.list(removed.next.map((d) => text.dateShort(d)))} />}
            </dl>
          )}
          {/* With the next period open, both moves are said (P4-218): a credit in the paid term (the term takes the next
              period's first day, the day is added at its end), or a credited day served again (the term gives its last
              day back to the next period, which loses its last day). */}
          <ShiftNote
            before={subscription.term_end_date}
            end={terms.term_end_date}
            added={terms.days.map((d) => d.appended_date)}
            removed={terms.removed_dates ?? []}
          />
          {terms.unfit.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="font-medium text-warning-700">{t("unfitTitle")}</p>
              <UnfitList days={terms.unfit.map((u) => ({ date: u.date, reasons: u.reasons }))} />
            </div>
          )}
          {conflictEntries(terms.conflicts).length > 0 && (
            <ul className="text-sm text-warning-700">
              {conflictEntries(terms.conflicts).map((c) => (
                <li key={c.date}>
                  <Ltr>{text.dateShort(c.date)}</Ltr> · {text.dateReason(c.reason)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-600">{t("noMoney")}</p>
        </PreviewBox>
      )}
      {problem && !terms && (
        <Notice tone="warning" role="alert">
          {t("termsMissing")}
        </Notice>
      )}
      <ErrorNotice error={mutation.error} hideCodes={hasFieldErrors(mutation.error, ["until"]) ? ["VALIDATION_FAILED"] : []} />
      <RefusedWorkers workers={refused} />
    </ConfirmDialog>
  );
}
