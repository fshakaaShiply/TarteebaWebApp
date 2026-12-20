import { exportFilters, type ExportReportKey } from "../exports";
import { REPORT_FILTERS } from "./domains";
import type { DomainDefinition, Report, ReportDomain } from "./types";

/** The export key of each domain (P6-R44: `kpi_<domain>`). */
export function reportExportKey(domain: ReportDomain): ExportReportKey {
  return `kpi_${domain}`;
}

/**
 * The groups a domain exports: `series` and the tables of the answer (the definitions list them), the default first.
 * The default is the one the API names (`series`, except Staff: `by_worker`).
 */
export function exportGroups(definition: Pick<DomainDefinition, "groups" | "default_group">): string[] {
  const groups = definition.groups.filter((g) => g !== definition.default_group);
  return [definition.default_group, ...groups];
}

/**
 * What the file is made of (design §4.4): the period the answer counted, the filters the answer applied, and the chosen group.
 * The comparison and the bucket are no filters of the export. The API (slice R6) validates every key and answers 422 for one
 * the report does not take, so only the filters of the answer go: the echo holds a value only for those the page sent.
 */
export function reportExportFilters(report: Pick<Report, "period" | "filters">, group: string): Record<string, unknown> {
  const filters: Record<string, string | number | null> = { from: report.period.from, to: report.period.to };
  for (const name of REPORT_FILTERS) filters[name] = report.filters[name];
  return exportFilters({ ...filters, group });
}
