"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";
import { Card } from "@/components/admin";
import { pickText } from "@/lib/admin/catalog/fields";
import { chartGroups } from "@/lib/admin/reports/domains";
import { pointLabel, useReportFormat } from "@/lib/admin/reports/format";
import { seriesModel } from "@/lib/admin/reports/table";
import { seriesStyle } from "@/lib/admin/reports/charts";
import type { DomainDefinition, KpiUnit, Report } from "@/lib/admin/reports/types";
import { ReportChartLazy } from "./ReportChartLazy";
import { ReportTable } from "./ReportTable";
import { Marker } from "./ChartMarker";

/**
 * The charts of a report: one chart per unit (so no axis mixes units, and each has its own labelled axis), only for the
 * keys the hand-over names for the domain, each followed by the table of the very numbers drawn. Staff has no chart, and a
 * report without a series has none. `onDrawn` fires once when every chart is on screen (the page's readiness mark).
 */
export function ReportCharts({ report, definition, onDrawn }: { report: Report; definition: DomainDefinition | undefined; onDrawn: () => void }) {
  const t = useTranslations("admin.reports.chart");
  const locale = useLocale();
  const format = useReportFormat();
  const units = useMemo(() => {
    const out: Record<string, KpiUnit> = {};
    for (const k of report.kpis) out[k.key] = k.unit;
    for (const k of definition?.kpis ?? []) out[k.key] = k.unit;
    return out;
  }, [definition, report.kpis]);
  const labels = useMemo(() => Object.fromEntries((definition?.kpis ?? []).map((k) => [k.key, pickText(k.label, locale)])), [definition, locale]);
  const groups = useMemo(() => chartGroups(report.domain, report.series, units), [report.domain, report.series, units]);

  // Ready once every unit has drawn its chart (or at once when nothing is charted).
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (groups.length === 0) onDrawn();
  }, [groups, onDrawn]);
  const drawnBy = useMemo(
    () =>
      Object.fromEntries(
        groups.map((g) => [
          g.unit,
          () => {
            seen.current.add(g.unit);
            if (seen.current.size >= groups.length) onDrawn();
          },
        ]),
      ) as Record<string, () => void>,
    [groups, onDrawn],
  );

  if (!report.series || groups.length === 0) return null;
  const series = report.series;
  return (
    <section aria-labelledby="report-charts" className="flex flex-col gap-4">
      <h2 id="report-charts" className="sr-only">
        {t("seriesLabel")}
      </h2>
      {groups.map((group) => {
        const title = t(`groups.${group.unit}`);
        const items = group.keys.map((key) => ({ key, label: labels[key] || key }));
        return (
          <Card key={group.unit} title={t("title", { title })} className="print:shadow-none">
            <div className="print:break-inside-avoid" role="img" aria-label={t("alt", { title, points: series.points.length })}>
              <ReportChartLazy
                unit={group.unit}
                axisLabel={title}
                series={items}
                points={series.points}
                pointLabel={(p) => pointLabel(format, p)}
                formatValue={(v) => format.value(group.unit, v)}
                formatTick={(v) => format.axis(group.unit, v)}
                rtl={locale === "ar"}
                onDrawn={drawnBy[group.unit]}
              />
            </div>
            <ul aria-label={t("seriesLabel")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-900">
              {items.map((item, i) => {
                const style = seriesStyle(i);
                return (
                  <li key={item.key} className="flex items-center gap-1.5">
                    <svg aria-hidden width="28" height="10" viewBox="0 0 28 10">
                      <line x1="0" y1="5" x2="28" y2="5" stroke={style.color} strokeWidth="2" strokeDasharray={style.dash} />
                      <Marker marker={style.marker} cx={14} cy={5} color={style.color} size={3.5} />
                    </svg>
                    {item.label}
                  </li>
                );
              })}
            </ul>
            <ReportTable
              model={seriesModel(series, group.keys, Object.fromEntries(group.keys.map((k) => [k, { label: labels[k] || k, unit: group.unit }])), (p) => pointLabel(format, p))}
              caption={t("tableCaption", { title })}
              rowHeading={t("period")}
            />
          </Card>
        );
      })}
    </section>
  );
}
