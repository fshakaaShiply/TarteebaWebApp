"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";

/**
 * recharts is a heavy library only this page uses: it is loaded here, on demand, in the browser (never on the server, where it
 * has no size to measure) so no other admin route carries it. Until it arrives, a placeholder of the chart's height holds the place.
 */
function ChartPlaceholder() {
  const t = useTranslations("admin.reports.chart");
  return (
    <div role="status" className="flex h-72 w-full items-center justify-center rounded-md bg-neutral-100 text-sm text-ink-600">
      {t("loading")}
    </div>
  );
}

export const ReportChartLazy = dynamic(() => import("./ReportChart"), { ssr: false, loading: () => <ChartPlaceholder /> });
