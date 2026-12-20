"use client";

import { useLocale, useTranslations } from "next-intl";
import { EmptyState } from "@/components/admin";
import { pickText } from "@/lib/admin/catalog/fields";
import { drawnKpis, isEmptyReport } from "@/lib/admin/reports/cards";
import type { DomainDefinition, Report, ReportMeta } from "@/lib/admin/reports/types";
import { AggregateNote } from "./AggregateNote";
import { KpiCard } from "./KpiCard";
import { ReportBreakdowns } from "./ReportBreakdowns";
import { ReportCharts } from "./ReportCharts";
import { ReportNotes } from "./ReportNotes";

/**
 * Everything one answer draws, for any domain: the cards, the charts (not Staff), the tables, the notes, and (system
 * administrators) where the stored figures stand. An answer in which nothing was counted says so instead of a wall of zeros.
 * The definitions are printed in full after the cards (`print:`): on paper there is no button to open them.
 */
export function ReportBody({
  report,
  meta,
  definition,
  showAggregates,
  onDrawn,
}: {
  report: Report;
  meta: ReportMeta;
  definition: DomainDefinition | undefined;
  showAggregates: boolean;
  onDrawn: () => void;
}) {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const kpis = drawnKpis(report.kpis, definition?.kpis ?? []);
  const byKey = new Map((definition?.kpis ?? []).map((d) => [d.key, d]));
  const empty = isEmptyReport(kpis, report);

  return (
    <div className="flex flex-col gap-4">
      {kpis.length > 0 && (
        <ul aria-label={t("card.cardsLabel")} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-3">
          {kpis.map((kpi) => (
            <KpiCard key={kpi.key} kpi={kpi} definition={byKey.get(kpi.key)} compared={report.compare !== null} />
          ))}
        </ul>
      )}

      {empty ? (
        <EmptyState title={t("empty.title")} body={t("empty.body")} />
      ) : (
        <>
          <ReportCharts report={report} definition={definition} onDrawn={onDrawn} />
          <ReportBreakdowns report={report} />
        </>
      )}

      <ReportNotes report={report} />
      {showAggregates && meta.aggregates && <AggregateNote aggregates={meta.aggregates} definition={definition} />}

      <section className="hidden flex-col gap-2 print:flex" aria-hidden>
        <h2 className="text-lg font-bold">{t("definitions.printTitle")}</h2>
        <dl className="flex flex-col gap-2 text-sm">
          {kpis.map((kpi) => {
            const d = byKey.get(kpi.key);
            return d ? (
              <div key={kpi.key} className="break-inside-avoid">
                <dt className="font-bold">{pickText(d.label, locale)}</dt>
                <dd>{pickText(d.full, locale)}</dd>
              </div>
            ) : null;
          })}
        </dl>
      </section>
    </div>
  );
}

