"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ExportButton } from "@/components/admin/ExportButton";
import { Select } from "@/components/admin";
import { exportGroups, reportExportFilters, reportExportKey } from "@/lib/admin/reports/export";
import { isBreakdownName } from "@/lib/admin/reports/table";
import type { DomainDefinition, Report } from "@/lib/admin/reports/types";
import { useAdminSession } from "@/lib/admin/session";

/**
 * Export of the tab on screen (reports.export): the file holds the figures behind the page, for the same period and
 * filters, and the table chosen here (`group`: the series, or one of the breakdowns). The button hides itself without
 * the permission; so does the choice of table. While another period or filter loads (`waiting`) it can be seen but not used:
 * the report on screen is not the one asked for.
 */
export function DomainExport({ report, definition, waiting }: { report: Report; definition: DomainDefinition; waiting: boolean }) {
  const t = useTranslations("admin.reports");
  const { can } = useAdminSession();
  const groups = exportGroups(definition);
  const [chosen, setChosen] = useState<string | null>(null);
  const group = chosen && groups.includes(chosen) ? chosen : definition.default_group;
  if (!can("reports.export")) return null;
  return (
    <div className="flex flex-wrap items-end gap-2 print:hidden">
      <Select
        label={t("export.group")}
        value={group}
        onChange={(e) => setChosen(e.target.value)}
        options={groups.map((g) => ({ value: g, label: g === "series" ? t("breakdowns.series") : isBreakdownName(g) ? t(`breakdowns.${g}`) : g }))}
        containerClassName="min-w-[200px]"
      />
      <ExportButton report={reportExportKey(report.domain)} label={t("export.label")} filters={reportExportFilters(report, group)} disabled={waiting} />
    </div>
  );
}
