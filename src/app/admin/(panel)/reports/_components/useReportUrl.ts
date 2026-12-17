"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { EMPTY_REPORT_URL, hasReportFilters, readReportUrl, reportUrlSearch, type ReportUrlState } from "@/lib/admin/reports/url";

/**
 * The tab, period, comparison and filters of A12 in the page URL. A change is written with history.replaceState, which Next
 * keeps in step with useSearchParams (no server round trip, no entry added to the history for every keystroke). The links
 * people share and the way back both keep every filter, including those the current tab does not use.
 */
export function useReportUrl() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const state = useMemo(() => readReportUrl(searchParams), [searchParams]);

  const write = useCallback(
    (next: ReportUrlState) => {
      const query = reportUrlSearch(next);
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );
  const set = useCallback((changes: Partial<ReportUrlState>) => write({ ...state, ...changes }), [state, write]);
  const reset = useCallback(() => write({ ...EMPTY_REPORT_URL, tab: state.tab }), [state.tab, write]);

  return { state, set, reset, filtered: hasReportFilters(state) };
}
