"use client";

import { useLocale, useTranslations } from "next-intl";
import { Card } from "@/components/admin";
import { breakdownModel, isBreakdownName } from "@/lib/admin/reports/table";
import type { Report } from "@/lib/admin/reports/types";
import { ReportTable } from "./ReportTable";

/** Every breakdown of the answer, in the API's order, each as its own table with its own columns; one component for all domains. */
export function ReportBreakdowns({ report }: { report: Report }) {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const entries = Object.entries(report.breakdowns);
  if (entries.length === 0) return null;
  return (
    <section aria-label={t("table.sectionsLabel")} className="flex flex-col gap-4">
      {entries.map(([name, breakdown]) => {
        const known = isBreakdownName(name);
        const title = known ? t(`breakdowns.${name}`) : name;
        return (
          <Card key={name} title={title} className="print:break-inside-avoid-page print:shadow-none">
            <div data-breakdown={name}>
              <ReportTable model={breakdownModel(breakdown, locale)} caption={title} rowHeading={known ? t(`rowLabel.${name}`) : name} />
            </div>
          </Card>
        );
      })}
    </section>
  );
}
