import { pickText } from "../catalog/fields";
import type { Breakdown, KpiUnit, ReportSeries } from "./types";

/*
 * What the report table draws (design §6.1): any breakdown of an answer, and the series behind a chart, in one model. The
 * client never adds anything up: a total is the API's `total` row, and there is none when `total` is null (a table whose rows
 * overlap, such as by-worker, where one visit counts for each of its cleaners). Labels are the API's, in the page language.
 */

export type TableColumn = { key: string; label: string; unit: KpiUnit };
export type TableRow = { key: string; label: string; values: Readonly<Record<string, number | null | undefined>> };
export type TableModel = { columns: TableColumn[]; rows: TableRow[]; total: Readonly<Record<string, number | null | undefined>> | null };

/** The breakdown names of the eight domains (design §4.2): the page has a title and a row heading for each. */
export const BREAKDOWN_NAMES = [
  "by_payable_type",
  "by_service",
  "by_channel",
  "by_zone",
  "by_worker",
  "by_slot",
  "exclusions",
  "cohorts",
  "by_first_kind",
  "reasons_by_zone",
  "reasons_by_service",
  "reasons_by_worker",
  "rating_distribution",
  "cancellations_by_reason",
  "by_vehicle",
  "by_driver",
  "by_type",
  "by_status",
] as const;
export type BreakdownName = (typeof BREAKDOWN_NAMES)[number];

export function isBreakdownName(value: string): value is BreakdownName {
  return (BREAKDOWN_NAMES as readonly string[]).includes(value);
}

/** A breakdown as a table. The columns are the answer's own (Occupancy's slot columns are dynamic), in its order. */
export function breakdownModel(breakdown: Breakdown, locale: string): TableModel {
  return {
    columns: breakdown.columns.map((c) => ({ key: c.key, label: pickText(c.label, locale) || c.key, unit: c.unit })),
    rows: breakdown.rows.map((r) => ({ key: String(r.key), label: pickText(r.label, locale), values: r.values })),
    total: breakdown.total ? breakdown.total.values : null,
  };
}

/** The numbers behind a chart: one row per point, one column per charted key. Never a total. */
export function seriesModel(
  series: ReportSeries,
  keys: readonly string[],
  described: Readonly<Record<string, { label: string; unit: KpiUnit }>>,
  pointLabel: (point: { start: string; end: string }) => string,
): TableModel {
  return {
    columns: keys.map((id) => ({ key: id, ...described[id] })),
    rows: series.points.map((point) => ({ key: point.start, label: pointLabel(point), values: point.values })),
    total: null,
  };
}

export type SortState = { column: string; direction: "asc" | "desc" } | null;

/** The sort the next click on a column header gives: ascending, then descending, then the API's own order. */
export function nextSort(current: SortState, column: string): SortState {
  if (!current || current.column !== column) return { column, direction: "asc" };
  return current.direction === "asc" ? { column, direction: "desc" } : null;
}

export const LABEL_COLUMN = "$label";

/**
 * The rows in the sort order; the API's order without a sort. Numbers compare as numbers, labels by the page language's
 * collation; a missing figure goes last whichever way the column is sorted, and equal rows keep the API's order.
 */
export function sortRows(rows: readonly TableRow[], sort: SortState, locale: string): TableRow[] {
  if (!sort) return [...rows];
  const sign = sort.direction === "asc" ? 1 : -1;
  const indexed = rows.map((row, index) => ({ row, index }));
  indexed.sort((a, b) => {
    if (sort.column === LABEL_COLUMN) {
      const byLabel = a.row.label.localeCompare(b.row.label, locale, { numeric: true });
      return byLabel !== 0 ? sign * byLabel : a.index - b.index;
    }
    const x = a.row.values[sort.column];
    const y = b.row.values[sort.column];
    const xNone = x === null || x === undefined;
    const yNone = y === null || y === undefined;
    if (xNone || yNone) return xNone && yNone ? a.index - b.index : xNone ? 1 : -1;
    return x === y ? a.index - b.index : sign * (x - y);
  });
  return indexed.map((i) => i.row);
}

/** The most figure columns an A4 page (portrait, 10 px text) holds beside the row names without cutting one off. */
export const PRINT_COLUMNS = 7;

/**
 * The columns of a table as it is printed: all of them when they fit the page, else blocks of nearly equal size, in order,
 * each printed as a table of its own with the row names. No column is ever left out, however many the answer brings.
 */
export function printBlocks(columns: readonly TableColumn[]): TableColumn[][] {
  const size = Math.ceil(columns.length / Math.max(1, Math.ceil(columns.length / PRINT_COLUMNS)));
  const blocks: TableColumn[][] = [];
  for (let start = 0; start < columns.length; start += size) blocks.push(columns.slice(start, start + size));
  return blocks;
}
