"use client";

import { useLocale, useTranslations } from "next-intl";
import { Notice } from "@/components/admin";
import { addDaysIso } from "@/lib/admin/format";
import { useReportFormat } from "@/lib/admin/reports/format";
import { noteViews, type NoteView } from "@/lib/admin/reports/notes";
import type { Report } from "@/lib/admin/reports/types";
import { formatAed } from "@/lib/money";

/**
 * The notes under the figures: the words for each code, in both languages, built from its params. The same code can come
 * twice (for the period, then for its comparison), so the list is keyed by position, never by code. The visits left out of
 * the revenue are listed by number: A03 cannot be opened from a visit (it is addressed by booking), so there is no link yet.
 */
export function ReportNotes({ report }: { report: Report }) {
  const t = useTranslations("admin.reports.notes");
  const views = noteViews(report);
  if (views.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label={t("title")} data-notes>
      {views.map((view) => (
        <li key={view.index}>
          <NoteText view={view} report={report} />
        </li>
      ))}
    </ul>
  );
}

function NoteText({ view, report }: { view: NoteView; report: Report }) {
  const t = useTranslations("admin.reports.notes");
  const ui = useTranslations("admin.ui");
  const locale = useLocale();
  const format = useReportFormat();
  const { note, scope } = view;
  const p = note.params;
  const list = (items: readonly string[]) => items.join(`${ui("listSeparator")} `);

  switch (note.code) {
    case "grace_minutes":
      return <Notice tone="neutral">{t("grace_minutes", { minutes: p.minutes ?? 0 })}</Notice>;
    case "incentive_periods":
      return <Notice tone="neutral">{t("incentive_periods", { months: list((p.periods ?? []).map(format.month)) })}</Notice>;
    case "live_dates":
      return <Notice tone="info">{t("live_dates", { scope, dates: list((p.dates ?? []).map(format.date)) })}</Notice>;
    case "approximate_dates":
      if (report.domain === "subscriptions" && p.to) {
        return <Notice tone="warning">{t("approximate_history", { date: format.date(addDaysIso(p.to, 1)) })}</Notice>;
      }
      return <Notice tone="warning">{t("approximate_dates", { scope, from: format.date(p.from ?? ""), to: format.date(p.to ?? "") })}</Notice>;
    case "document_gap":
      return <Notice tone="warning">{t("document_gap", { amount: formatAed(p.fils ?? 0, locale, { fixed: true }) })}</Notice>;
    case "unpriced_visits":
      return (
        <Notice tone="warning">
          <p>{t("unpriced_visits")}</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {(p.visits ?? []).map((id, index) => (
              <li key={index}>
                <bdi dir="ltr" className="font-latin">
                  {t("unpricedVisit", { id })}
                </bdi>
              </li>
            ))}
          </ul>
        </Notice>
      );
    case "transport_not_recorded":
      return <Notice tone="neutral">{t("transport_not_recorded")}</Notice>;
    case "domain_pending":
      return <Notice tone="info">{t("domain_pending")}</Notice>;
  }
}
