"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { fetchAuditFilterOptions, fetchAuditLog, fetchAuditLogs } from "../endpoints";
import { adminKeys } from "../keys";
import { AUDIT_PER_PAGE, EMPTY_AUDIT_FILTERS, auditApiQuery, auditFiltersFromParams, auditFiltersToParams, hasAuditFilters, rangeValid, searchValid, type AuditFilters } from "./query";

/**
 * The audit log's filters in the page URL. Changes use history.replaceState, which Next keeps in step with
 * useSearchParams, so filtering never makes a server round trip; any change but the page starts on page 1.
 */
export function useAuditUrlFilters() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => auditFiltersFromParams(searchParams), [searchParams]);

  const write = useCallback(
    (next: AuditFilters) => {
      const query = auditFiltersToParams(next).toString();
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );

  const set = useCallback((changes: Partial<Omit<AuditFilters, "page">>) => write({ ...filters, ...changes, page: 1 }), [filters, write]);
  /** Replaces every filter (the "same request" link keeps nothing else). */
  const replace = useCallback((next: Partial<Omit<AuditFilters, "page">>) => write({ ...EMPTY_AUDIT_FILTERS, ...next, page: 1 }), [write]);
  const setPage = useCallback((page: number) => write({ ...filters, page }), [filters, write]);
  const reset = useCallback(() => write(EMPTY_AUDIT_FILTERS), [write]);

  return { filters, set, replace, setPage, reset, filtered: hasAuditFilters(filters) };
}

/** GET /admin/audit-logs for the filters; waits while the range or the search is not one the API accepts. */
export function useAuditList(filters: AuditFilters) {
  const query = auditApiQuery(filters, AUDIT_PER_PAGE);
  const valid = rangeValid(filters) && searchValid(filters.q);
  return useQuery({
    queryKey: adminKeys.auditList(query),
    queryFn: () => fetchAuditLogs(query),
    placeholderData: keepPreviousData,
    enabled: valid,
  });
}

/** One entry with its changes, read when its drawer opens. */
export function useAuditEntry(id: number | null) {
  return useQuery({
    queryKey: adminKeys.auditEntry(id ?? 0),
    queryFn: () => fetchAuditLog(id as number),
    enabled: id !== null,
    // An entry never changes once written (the log is append-only), but its labels follow the language.
    staleTime: 5 * 60_000,
  });
}

/** The actions, groups, record types and people of the filters. */
export function useAuditFilterOptions() {
  return useQuery({ queryKey: adminKeys.auditFilterOptions(), queryFn: fetchAuditFilterOptions, staleTime: 10 * 60_000 });
}
