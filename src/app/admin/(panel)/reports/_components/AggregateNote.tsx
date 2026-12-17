"use client";

import { useTranslations } from "next-intl";
import { Notice } from "@/components/admin";
import { useReportFormat } from "@/lib/admin/reports/format";
import type { ReportMeta } from "@/lib/admin/reports/types";

/**
 * Where the stored daily figures stand (built through, approximate days, the last check): for system administrators only
 * (design §4.2; the page also checks the role, the API sends it to nobody else). The check's status is the API's own word.
 */
export function AggregateNote({ aggregates }: { aggregates: NonNullable<ReportMeta["aggregates"]> }) {
  const t = useTranslations("admin.reports.aggregates");
  const ui = useTranslations("admin.ui");
  const format = useReportFormat();
  const entries = Object.entries(aggregates);
  if (entries.length === 0) return null;
  return (
    <Notice tone="neutral" title={t("title")} role="none">
      <ul className="flex flex-col gap-1" data-aggregates>
        {entries.map(([name, a]) => {
          const approximate = a.approximate_dates ?? [];
          return (
            <li key={name} className="flex flex-col gap-0.5">
              <span>
                <bdi dir="ltr" className="font-latin">
                  {name}
                </bdi>
                {": "}
                {a.built_through ? t("builtThrough", { date: format.date(a.built_through) }) : t("notBuilt")}
              </span>
              {approximate.length > 0 && <span>{t("approximate", { count: approximate.length, dates: approximate.map(format.date).join(`${ui("listSeparator")} `) })}</span>}
              <span>{a.last_check ? t("lastCheck", { date: format.date(a.last_check.date), status: a.last_check.status }) : t("noCheck")}</span>
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}
