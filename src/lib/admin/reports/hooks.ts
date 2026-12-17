"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchReport, fetchReportDefinitions } from "./endpoints";
import type { Definitions, ReportDomain, ReportQuery, ReportResponse } from "./types";

/** An answer is kept for five minutes per domain and filter set (P6-R41); the refresh button asks again. */
export const REPORT_STALE_MS = 5 * 60_000;

export const reportKeys = {
  all: ["admin", "reports"] as const,
  definitions: () => ["admin", "reports", "definitions"] as const,
  report: (domain: ReportDomain, query: ReportQuery) => ["admin", "reports", "report", domain, query] as const,
};

/**
 * The definitions: kept for the session (the person's tabs and the KPI texts do not change while the page is open). A 403
 * from a domain makes the page read them again (useReportDefinitions().refetch), and the tab the person lost goes.
 */
export function useReportDefinitions() {
  return useQuery<Definitions>({ queryKey: reportKeys.definitions(), queryFn: fetchReportDefinitions, staleTime: Infinity });
}

const instant = (answer: ReportResponse) => Date.parse(answer.meta.generated_at);

/**
 * An older answer never overwrites a newer one: should two calls for the same key finish in the wrong order (a refresh while
 * a slow year of Staff is still on its way), the answer made later stays. Same instant: the new one.
 */
export function newerAnswer(current: unknown, incoming: unknown): unknown {
  const a = current as ReportResponse | undefined;
  const b = incoming as ReportResponse;
  if (a?.meta?.generated_at && b?.meta?.generated_at && instant(a) > instant(b)) return a;
  return b;
}

/**
 * One domain's answer for a filter set. `staleTime` five minutes, no read on window focus (P6-R41); while another filter
 * set loads, the figures of the last one stay on screen (`isPlaceholderData`), so a slow year of Staff never empties the
 * page. Switched off while the period is invalid, so a mistyped year is not sent.
 */
export function useReport(domain: ReportDomain | null, query: ReportQuery, enabled: boolean) {
  return useQuery<ReportResponse>({
    queryKey: reportKeys.report(domain ?? "sales", query),
    queryFn: ({ signal }) => fetchReport(domain as ReportDomain, query, signal),
    enabled: enabled && domain !== null,
    staleTime: REPORT_STALE_MS,
    refetchOnWindowFocus: false,
    // The last figures stay while the next filter set loads, but only those of the same domain: another tab never shows them.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[4] === domain ? previous : undefined),
    structuralSharing: newerAnswer,
  });
}
