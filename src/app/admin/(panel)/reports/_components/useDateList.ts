"use client";

import { useTranslations } from "next-intl";
import { useReportFormat } from "@/lib/admin/reports/format";
import type { DateRange } from "@/lib/admin/reports/dates";

/** Local dates in words, for the notes: one date, and a list of ranges ("4 May 2026 to 20 October 2026, 22 October 2026"). */
export function useDateList() {
  const t = useTranslations("admin.reports");
  const ui = useTranslations("admin.ui");
  const format = useReportFormat();
  const range = ({ from, to }: DateRange) => (from === to ? format.date(from) : t("dateRange", { from: format.date(from), to: format.date(to) }));
  return { date: format.date, list: (ranges: readonly DateRange[]) => ranges.map(range).join(ui("listSeparator")) };
}
