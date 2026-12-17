"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Card } from "@/components/admin";
import { breakdownModel, isBreakdownName } from "@/lib/admin/reports/table";
import type { Report } from "@/lib/admin/reports/types";
import { ReportTable } from "./ReportTable";

/**
 * Every breakdown of the answer, in the API's order, each as its own table with its own columns; one component for all
 * domains. The first is the report's main table and always open; the others are sections that open from their heading
 * (design §6.1), so a report with five tables is not five screens long. A closed section stays in the page, undrawn, and is
 * printed: on paper there is nothing to click.
 */
export function ReportBreakdowns({ report }: { report: Report }) {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const id = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const entries = Object.entries(report.breakdowns);
  if (entries.length === 0) return null;
  const toggle = (name: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  return (
    <section aria-label={t("table.sectionsLabel")} className="flex flex-col gap-4">
      {entries.map(([name, breakdown], index) => {
        const known = isBreakdownName(name);
        const title = known ? t(`breakdowns.${name}`) : name;
        const main = index === 0;
        const shown = main || open.has(name);
        return (
          <Card
            key={name}
            title={
              main ? (
                title
              ) : (
                <button
                  type="button"
                  data-section-toggle
                  aria-expanded={shown}
                  aria-controls={`${id}-${name}`}
                  onClick={() => toggle(name)}
                  className="touch-target inline-flex items-center gap-2 rounded-sm text-start font-bold hover:text-petrol-700"
                >
                  {title}
                  <ChevronDown aria-hidden className={clsx("size-5 shrink-0 transition-transform print:hidden", shown && "rotate-180")} strokeWidth={1.75} />
                </button>
              )
            }
            className="print:shadow-none"
          >
            <div id={`${id}-${name}`} data-breakdown={name} className={shown ? undefined : "hidden print:block"}>
              <ReportTable model={breakdownModel(breakdown, locale)} caption={title} rowHeading={known ? t(`rowLabel.${name}`) : name} />
            </div>
          </Card>
        );
      })}
    </section>
  );
}
