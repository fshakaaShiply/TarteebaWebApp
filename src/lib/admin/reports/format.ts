"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatDayMonth, formatDayMonthYear, formatDecimal, formatMonth } from "../format";
import { formatAed } from "@/lib/money";
import type { KpiUnit } from "./types";

/*
 * How A12 writes a figure. Digits are Latin in both languages. Money is integer fils from the API, shown as AED with two
 * decimals (the page never computes a price). A rate comes from the API with one decimal at most (a whole rate without one:
 * `78`, not `78.0`) and can be above 100. A rating or a visits-per-customer figure arrives times 100 (`453` = 4.53). A null
 * is a dash: whoever draws a null decides whether a reason goes beside it (KpiCard).
 */

export const DASH = "—";

export type ChangeKind = "percent" | "points";

export type ReportFormat = {
  /** A figure in its unit; "—" for null. */
  value: (unit: KpiUnit, value: number | null | undefined) => string;
  /** The change against the previous period: "+12.5%" (percent) or "+3.2 pts" (points), signed; null for no figure. */
  change: (kind: ChangeKind, change: number | null | undefined) => string | null;
  /** A whole count: "1,234". */
  count: (value: number) => string;
  /** A local date as day and month. */
  day: (iso: string) => string;
  /** A local date with its year ("13 October 2026"). */
  date: (iso: string) => string;
  /** A month ("October 2026") from "YYYY-MM" or a date in it. */
  month: (value: string) => string;
  /** The label of a series point: its first day, and its last when the bucket spans several. */
  bucket: (start: string, end: string) => string;
};

/** "+3", "-3", "0": the sign is always written, so a rise is never read as a plain number. */
function signed(value: number, text: string): string {
  if (value > 0) return `+${text}`;
  if (value < 0) return `-${text}`;
  return text;
}

export function useReportFormat(): ReportFormat {
  const locale = useLocale();
  const t = useTranslations("admin.reports.units");
  return useMemo<ReportFormat>(() => {
    const count = (value: number) => formatDecimal(value, 2);
    const value: ReportFormat["value"] = (unit, v) => {
      if (v === null || v === undefined) return DASH;
      switch (unit) {
        case "fils":
          return formatAed(v, locale, { fixed: true });
        case "percent":
          return `${formatDecimal(v, 1)}%`;
        case "minutes":
          return t("minutes", { value: formatDecimal(v, 1) });
        case "x100":
          return formatDecimal(v / 100, 2, 2);
        case "count":
          return count(v);
      }
    };
    return {
      value,
      change: (kind, change) => {
        if (change === null || change === undefined) return null;
        const text = formatDecimal(Math.abs(change), 1);
        return kind === "points" ? t("points", { value: signed(change, text) }) : `${signed(change, text)}%`;
      },
      count,
      day: (iso) => formatDayMonth(iso, locale),
      date: (iso) => formatDayMonthYear(iso, locale),
      month: (value) => formatMonth(value.length === 7 ? `${value}-01` : value, locale),
      bucket: (start, end) => (start === end ? formatDayMonth(start, locale) : `${formatDayMonth(start, locale)} – ${formatDayMonth(end, locale)}`),
    };
  }, [locale, t]);
}

/** The tick of a series point on a chart or in its table: the bucket's first day. */
export function pointLabel(format: Pick<ReportFormat, "bucket">, point: { start: string; end: string }): string {
  return format.bucket(point.start, point.end);
}
