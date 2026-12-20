"use client";

import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { useReportFormat } from "@/lib/admin/reports/format";
import { LABEL_COLUMN, nextSort, printBlocks, sortRows, type SortState, type TableColumn, type TableModel, type TableRow } from "@/lib/admin/reports/table";

/*
 * One table for every breakdown of every domain: the columns come with the answer (Occupancy's slot columns are not known in
 * advance). It scrolls sideways inside its card and its first column stays in view (sticky at the start edge, so in Arabic
 * at the right). A click on a heading sorts by it. The total row is the API's, drawn only when it sent one: the page never
 * adds rows up. A null cell is a dash. Names in the first column are isolated (<bdi>): "Maria S." keeps its full stop.
 *
 * A sheet of paper does not scroll, so a table with more columns than an A4 page holds (Staff has 17) is printed as several
 * tables under each other, each with the row names and the next few columns (`printBlocks`). Those are in the page but only
 * drawn in print, and hidden from screen readers, which have the whole table.
 */
export function ReportTable({ model, caption, rowHeading }: { model: TableModel; caption: string; rowHeading: string }) {
  const t = useTranslations("admin.reports.table");
  const locale = useLocale();
  const headingId = useId();
  const [sort, setSort] = useState<SortState>(null);
  const rows = useMemo(() => sortRows(model.rows, sort, locale), [model.rows, sort, locale]);
  const blocks = useMemo(() => printBlocks(model.columns), [model.columns]);
  const split = blocks.length > 1;

  if (model.rows.length === 0) return <p className="text-sm text-ink-600">{t("empty")}</p>;

  const ariaSort = (column: string) => (sort?.column === column ? (sort.direction === "asc" ? "ascending" : "descending") : "none");
  const header = (column: string, label: string, first: boolean) => {
    const active = sort?.column === column;
    const Icon = !active ? ChevronsUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;
    return (
      <th key={column} scope="col" aria-sort={ariaSort(column)} className={headerClasses(first)}>
        <button
          type="button"
          onClick={() => setSort(nextSort(sort, column))}
          aria-label={t("sortBy", { column: label })}
          className={clsx("inline-flex items-center gap-1 rounded-sm font-bold hover:text-ink-900 print:pointer-events-none", first ? "" : "flex-row-reverse")}
        >
          {label}
          <Icon aria-hidden className="size-3.5 print:hidden" strokeWidth={1.75} />
        </button>
      </th>
    );
  };

  return (
    <>
      <div
        className={clsx("max-w-full overflow-x-auto", split ? "print:hidden" : "print:overflow-visible")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a region that scrolls sideways must be reachable by keyboard so it can be scrolled (WCAG 2.1.1)
        tabIndex={0}
        role="region"
        aria-labelledby={headingId}
      >
        <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
          <caption id={headingId} className="sr-only">
            {caption}
          </caption>
          <thead>
            <tr>
              {header(LABEL_COLUMN, rowHeading, true)}
              {model.columns.map((column) => header(column.key, column.label, false))}
            </tr>
          </thead>
          <TableRows columns={model.columns} rows={rows} total={model.total} />
        </table>
      </div>
      {split && (
        <div aria-hidden className="hidden flex-col gap-3 print:flex" data-print-blocks>
          {blocks.map((columns) => (
            <table key={columns[0].key} className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className={headerClasses(true)}>{rowHeading}</th>
                  {columns.map((column) => (
                    <th key={column.key} className={headerClasses(false)}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <TableRows columns={columns} rows={rows} total={model.total} />
            </table>
          ))}
        </div>
      )}
    </>
  );
}

const headerClasses = (first: boolean) =>
  clsx("border-b border-line bg-surface px-3 py-2 text-xs font-bold whitespace-nowrap text-ink-600", first ? "sticky start-0 z-10 text-start" : "text-end");

/** The rows and the API's total (if any) for some of the columns: all of them on screen, one block of them on paper. */
function TableRows({ columns, rows, total }: { columns: readonly TableColumn[]; rows: readonly TableRow[]; total: TableModel["total"] }) {
  const t = useTranslations("admin.reports.table");
  const format = useReportFormat();
  return (
    <>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="print:break-inside-avoid">
            <th scope="row" className="sticky start-0 z-10 border-b border-line bg-surface px-3 py-2 text-start font-medium whitespace-nowrap text-ink-900">
              <bdi>{row.label}</bdi>
            </th>
            {columns.map((column) => (
              <td key={column.key} className="border-b border-line px-3 py-2 text-end font-latin whitespace-nowrap text-ink-900">
                {format.value(column.unit, row.values[column.key] ?? null)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {total && (
        <tfoot>
          <tr>
            <th scope="row" className="sticky start-0 z-10 bg-neutral-100 px-3 py-2 text-start font-bold whitespace-nowrap text-ink-900">
              {t("total")}
            </th>
            {columns.map((column) => (
              <td key={column.key} className="bg-neutral-100 px-3 py-2 text-end font-latin font-bold whitespace-nowrap text-ink-900">
                {format.value(column.unit, total[column.key] ?? null)}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </>
  );
}
