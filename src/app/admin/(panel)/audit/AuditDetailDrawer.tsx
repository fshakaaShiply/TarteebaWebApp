"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Drawer, ErrorState, LoadingBlock, LtrText } from "@/components/admin";
import { useAuditEntry } from "@/lib/admin/audit/hooks";
import type { AuditDetail } from "@/lib/admin/audit/types";
import { formatDateTime } from "@/lib/admin/format";
import { MaybeLink } from "./AuditValue";
import { DiffViewer } from "./DiffViewer";
import { TechnicalDetails } from "./TechnicalDetails";

/** The pretty JSON of a stored payload, exactly as the API sent it (masked at every depth by the server). */
function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/**
 * One entry of the log (P6 admin design §6.1): who did what to which record and when, the reason (or that the customer
 * had it removed), the differences field by field, the raw stored JSON on request and the technical details. The text
 * of every label comes from the API.
 */
export function AuditDetailDrawer({
  id,
  fallbackTitle,
  onClose,
  onShowRequest,
}: {
  id: number | null;
  /** The action label the list already holds, shown while the entry loads. */
  fallbackTitle: string;
  onClose: () => void;
  onShowRequest: (requestId: string) => void;
}) {
  const t = useTranslations("admin.audit.drawer");
  const entry = useAuditEntry(id);
  const entryData = entry.data && entry.data.id === id ? entry.data : undefined;
  return (
    <Drawer open={id !== null} onOpenChange={(open) => !open && onClose()} title={entryData?.action_label ?? fallbackTitle} size="lg">
      {entry.isPending && id !== null && <LoadingBlock lines={6} />}
      {entry.isError && <ErrorState error={entry.error} title={t("loadFailed")} onRetry={() => void entry.refetch()} />}
      {entryData && <EntryBody entry={entryData} onShowRequest={onShowRequest} />}
    </Drawer>
  );
}

function EntryBody({ entry, onShowRequest }: { entry: AuditDetail; onShowRequest: (requestId: string) => void }) {
  const t = useTranslations("admin.audit.drawer");
  const tAudit = useTranslations("admin.audit");
  const locale = useLocale();
  const [showRaw, setShowRaw] = useState(false);
  const subject = entry.subject;
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-600">{t("when")}</dt>
        <dd>
          <bdi>{formatDateTime(entry.created_at, locale)}</bdi>
        </dd>
        <dt className="text-ink-600">{t("person")}</dt>
        <dd className="min-w-0">
          <MaybeLink link={entry.actor.link}>
            <bdi>{entry.actor.label}</bdi>
          </MaybeLink>
        </dd>
        {subject && (
          <>
            <dt className="text-ink-600">{t("record")}</dt>
            <dd className="flex min-w-0 flex-col">
              <span className="text-ink-600">{subject.type_label}</span>
              <MaybeLink link={subject.link}>
                <bdi className="break-words">{subject.label}</bdi>
              </MaybeLink>
              {subject.reference && subject.reference !== subject.label && <LtrText className="text-xs text-ink-600">{subject.reference}</LtrText>}
              {subject.missing && <span className="text-xs text-ink-600">{tAudit("missingRecord")}</span>}
            </dd>
          </>
        )}
        {entry.group_label && (
          <>
            <dt className="text-ink-600">{t("group")}</dt>
            <dd>{entry.group_label}</dd>
          </>
        )}
        {(entry.reason || entry.reason_erased) && (
          <>
            <dt className="text-ink-600">{t("reason")}</dt>
            <dd className="min-w-0 break-words">{entry.reason_erased ? t("reasonErased") : <bdi>{entry.reason}</bdi>}</dd>
          </>
        )}
      </dl>

      <section aria-labelledby="audit-changes" className="flex flex-col gap-2">
        <h3 id="audit-changes" className="text-base font-bold text-ink-900">
          {t("changes")}
        </h3>
        <DiffViewer changes={entry.changes} truncated={entry.truncated} />
      </section>

      <section aria-labelledby="audit-raw" className="flex flex-col gap-2">
        <h3 id="audit-raw" className="text-base font-bold text-ink-900">
          {t("raw")}
        </h3>
        <button
          type="button"
          aria-expanded={showRaw}
          aria-controls="audit-raw-body"
          onClick={() => setShowRaw((v) => !v)}
          className="touch-target w-fit text-start text-sm font-bold text-petrol-700"
        >
          {showRaw ? t("hideRaw") : t("showRaw")}
        </button>
        {showRaw && (
          <div id="audit-raw-body" className="flex flex-col gap-3">
            <p className="text-xs text-ink-600">{t("rawNote")}</p>
            <RawBlock title={t("rawBefore")} value={entry.before_raw} none={t("rawNone")} />
            <RawBlock title={t("rawAfter")} value={entry.after_raw} none={t("rawNone")} />
          </div>
        )}
      </section>

      <section aria-labelledby="audit-technical" className="flex flex-col gap-2">
        <h3 id="audit-technical" className="text-base font-bold text-ink-900">
          {t("technical")}
        </h3>
        <TechnicalDetails technical={entry.technical} onShowRequest={onShowRequest} />
      </section>
    </>
  );
}

function RawBlock({ title, value, none }: { title: string; value: unknown; none: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-ink-600">{title}</span>
      {value === null || value === undefined ? (
        <span className="text-sm text-ink-600">{none}</span>
      ) : (
        // A region that scrolls inside the drawer and can be reached by keyboard.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a region that scrolls on its own must take the keyboard focus (WCAG 2.1.1); the rule cannot see the overflow
        <pre dir="ltr" role="region" aria-label={title} tabIndex={0} className="max-h-72 overflow-auto rounded-md bg-neutral-100 p-3 text-start font-latin text-xs/5 text-ink-900">
          {pretty(value)}
        </pre>
      )}
    </div>
  );
}
