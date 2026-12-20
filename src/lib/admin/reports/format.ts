"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatDayMonth, formatDayMonthYear, formatDecimal, formatMonth, isolate } from "../format";
import { formatAed } from "@/lib/money";
import type { KpiUnit } from "./types";

/*
 * How A12 writes a figure. Digits are Latin in both languages. Money is integer fils from the API, shown as AED with two
 * decimals (the page never computes a price). A rate comes from the API with one decimal at most (a whole rate without one:
 * `78`, not `78.0`) and can be above 100. A rating or a visits-per-customer figure arrives times 100 (`453` = 4.53). A null
 * is a dash: whoever draws a null decides whether a reason goes beside it (KpiCard).
 *
 * In Arabic every figure is a left-to-right run of its own inside the text (isolate), with its sign and its "%": without it
 * "-315.00" shows its minus at the far side of the number and "81.2%" loses its sign to the next word. Only the figure is
 * isolated, never its unit word or the sentence around it: those follow the page ("103 من 132", "45 دقيقة"). So a caller
 * never puts dir="ltr" around a formatted text.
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
  /** A number on a chart's value axis: without its unit, which the axis title names (a percentage keeps its sign). */
  axis: (unit: KpiUnit, value: number) => string;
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
    const figure = (text: string) => (locale === "ar" ? isolate(text, "ltr") : text);
    const count = (value: number) => figure(formatDecimal(value, 2));
    const value: ReportFormat["value"] = (unit, v) => {
      if (v === null || v === undefined) return DASH;
      switch (unit) {
        case "fils":
          return formatAed(v, locale, { fixed: true }).replace(/-?\d[\d,.]*/, figure);
        case "percent":
          return figure(`${formatDecimal(v, 1)}%`);
        case "minutes":
          return t("minutes", { value: figure(formatDecimal(v, 1)) });
        case "x100":
          return figure(formatDecimal(v / 100, 2, 2));
        case "count":
          return count(v);
      }
    };
    return {
      value,
      change: (kind, change) => {
        if (change === null || change === undefined) return null;
        const text = formatDecimal(Math.abs(change), 1);
        return kind === "points" ? t("points", { value: figure(signed(change, text)) }) : figure(`${signed(change, text)}%`);
      },
      count,
      // Ticks are round numbers the chart picks between the figures, not amounts: dividing one by 100 rounds no money.
      axis: (unit, v) => (unit === "percent" ? `${formatDecimal(v, 1)}%` : formatDecimal(unit === "fils" || unit === "x100" ? v / 100 : v, 2)),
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
