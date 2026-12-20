"use client";

import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";
import { AdminApiError } from "../client";
import { adminKeys } from "../keys";
import { withholdsShownFigure } from "./cards";
import { fetchReport, fetchReportDefinitions } from "./endpoints";
import type { Definitions, DomainDefinition, ReportDomain, ReportQuery, ReportResponse } from "./types";

/** An answer is kept for five minutes per domain and filter set (P6-R41); the refresh button asks again. */
export const REPORT_STALE_MS = 5 * 60_000;

export const reportKeys = {
  all: ["admin", "reports"] as const,
  definitions: () => ["admin", "reports", "definitions"] as const,
  /** Every domain's answers: what goes when the person's rights change. */
  answers: () => ["admin", "reports", "report"] as const,
  report: (domain: ReportDomain, query: ReportQuery) => ["admin", "reports", "report", domain, query] as const,
};

/** The domain an answer's key names (its place in `reportKeys.report`). */
export function domainOfKey(key: readonly unknown[]): unknown {
  return key[reportKeys.answers().length];
}

export const isForbidden = (error: unknown): boolean => error instanceof AdminApiError && error.status === 403;

/**
 * The definitions: kept for the session (the person's tabs and the KPI texts do not change while the page is open). When
 * the API shows that the person's rights changed, the page reads them again (useRightsChanges).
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
 * set loads, or while the period in the fields is one the API would refuse, the figures of the last one stay on screen
 * (`isPlaceholderData`), so a slow year of Staff never empties the page. Switched off while the period is invalid, so a
 * mistyped year is not sent.
 */
export function useReport(domain: ReportDomain | null, query: ReportQuery, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery<ReportResponse>({
    queryKey: reportKeys.report(domain ?? "sales", query),
    queryFn: ({ signal }) => fetchReport(domain as ReportDomain, query, signal),
    enabled: enabled && domain !== null,
    staleTime: REPORT_STALE_MS,
    refetchOnWindowFocus: false,
    // Only figures of the same domain (another tab never shows them), and only while they are still in the cache: an answer
    // dropped because the person's rights changed does not come back for the time the next one takes.
    placeholderData: (previous, previousQuery) =>
      previousQuery && domainOfKey(previousQuery.queryKey) === domain && queryClient.getQueryCache().get(previousQuery.queryHash) === previousQuery ? previous : undefined,
    structuralSharing: newerAnswer,
  });
}

/**
 * The person's rights changed while the page is open. The API shows it in three ways: a domain answers 403, a domain's
 * answer withholds a figure the definitions still offer, or the definitions themselves answer 403 (no report is left). An
 * answer in the cache was made under the old rights, so no other tab may draw it again: every one that is not on screen is
 * dropped, then the definitions (the tabs, the cards) and the session (the menu, this page) are read again. `onLost` is told
 * once, with the domain's definition, when the domain on screen is no longer among the readable ones; it must be a stable
 * function (useCallback).
 */
export function useRightsChanges(
  domain: ReportDomain | null,
  definitions: UseQueryResult<Definitions>,
  report: UseQueryResult<ReportResponse>,
  onLost: (lost: DomainDefinition) => void,
): { refused: boolean; denied: boolean } {
  const queryClient = useQueryClient();
  const refused = isForbidden(report.error);
  const denied = isForbidden(definitions.error);
  const { refetch: readDefinitions } = definitions;
  const withheld = !report.isPlaceholderData && withholdsShownFigure(report.data?.data, definitions.data);

  useEffect(() => {
    if (!domain || (!refused && !withheld)) return;
    queryClient.removeQueries({ queryKey: reportKeys.answers(), type: "inactive" });
    void queryClient.invalidateQueries({ queryKey: adminKeys.me() });
    void readDefinitions().then(({ data, isSuccess }) => {
      const lost = refused && isSuccess ? data.domains.find((d) => d.domain === domain && !d.readable) : undefined;
      if (lost) onLost(lost);
    });
    // The instants make each refusal and each answer count once.
  }, [domain, refused, withheld, report.errorUpdatedAt, report.dataUpdatedAt, queryClient, readDefinitions, onLost]);

  // The refused answer itself was still on screen then; it goes once another tab has taken its place.
  useEffect(() => {
    queryClient.removeQueries({ queryKey: reportKeys.answers(), type: "inactive", predicate: (query) => isForbidden(query.state.error) });
  }, [domain, queryClient]);

  useEffect(() => {
    if (!denied) return;
    queryClient.removeQueries({ queryKey: reportKeys.answers() });
    void queryClient.invalidateQueries({ queryKey: adminKeys.me() });
  }, [denied, definitions.errorUpdatedAt, queryClient]);

  return { refused, denied };
}
