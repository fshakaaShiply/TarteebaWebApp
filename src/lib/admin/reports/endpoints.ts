import { adminApi, unwrap } from "../client";
import type { Definitions, ReportDomain, ReportQuery, ReportResponse } from "./types";

/** GET /admin/reports/definitions: the domains the person may read, their filters, groups and the bilingual KPI texts. */
export async function fetchReportDefinitions(): Promise<Definitions> {
  const body = await unwrap(adminApi.GET("/v1/admin/reports/definitions"));
  return body.data;
}

/**
 * GET /admin/reports/{domain}: one answer shape for all eight domains. `signal` ends the call when a newer one replaces it.
 * The query holds only what the domain takes (the API answers 422 `prohibited` for any other filter).
 */
export async function fetchReport(domain: ReportDomain, query: ReportQuery, signal?: AbortSignal): Promise<ReportResponse> {
  return unwrap(adminApi.GET("/v1/admin/reports/{domain}", { params: { path: { domain }, query }, signal }));
}
