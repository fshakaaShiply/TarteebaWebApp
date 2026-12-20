import { addDaysIso } from "../format";

export type DateRange = { from: string; to: string };

/**
 * A list of local dates as ranges of days in a row, in order: the figures stored after the fact name every day of a year
 * one by one, and a sentence of 365 dates tells nobody anything. A date given twice counts once.
 */
export function dateRanges(dates: readonly string[]): DateRange[] {
  const ranges: DateRange[] = [];
  for (const date of [...new Set(dates)].sort()) {
    const last = ranges.at(-1);
    if (last && addDaysIso(last.to, 1) === date) last.to = date;
    else ranges.push({ from: date, to: date });
  }
  return ranges;
}
