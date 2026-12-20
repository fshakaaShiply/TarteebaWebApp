import type { Ok } from "../schemaTypes";

/*
 * A12 report types: all of them come from the generated schema (GET /admin/reports/{domain} and /definitions), none is
 * written by hand. One answer shape serves the eight domains (design reports §4.2, P6-R43).
 */

export type ReportResponse = Ok<"admin.reporting.reports.show">;
export type Report = ReportResponse["data"];
export type ReportMeta = ReportResponse["meta"];
export type ReportDomain = Report["domain"];
export type Kpi = Report["kpis"][number];
export type KpiUnit = Kpi["unit"];
export type ReportSeries = NonNullable<Report["series"]>;
export type Breakdown = Report["breakdowns"][string];
export type BreakdownRow = Breakdown["rows"][number];
export type BreakdownColumn = Breakdown["columns"][number];
export type ReportNote = Report["notes"][number];
export type NoteCode = ReportNote["code"];

export type Definitions = Ok<"admin.reporting.reports.definitions">["data"];
export type DomainDefinition = Definitions["domains"][number];
export type KpiDefinition = DomainDefinition["kpis"][number];
export type ReportFilterName = DomainDefinition["filters"][number];

export type CompareMode = "previous_period" | "previous_year" | "none";

/** The query parameters of GET /admin/reports/{domain} the page sends (only the filters the domain takes). */
export type ReportQuery = {
  from?: string;
  to?: string;
  compare?: CompareMode;
  zone_id?: number;
  service_id?: number;
  channel?: "app" | "web" | "phone" | "whatsapp" | "admin";
  worker_id?: number;
  driver_id?: number;
};
