import type { Report, ReportNote } from "./types";

/*
 * The notes of an answer (design §4.2). The same code can come twice: first for the period, then for its comparison (R3.md §1,
 * R5.md §1), each with its own dates. So a note has no identity of its code: the list is keyed by position, and a note that
 * names dates says which period it is about by finding them in the period's range or in the comparison's.
 */

export type NoteScope = "period" | "comparison" | "none";

export type NoteView = { index: number; note: ReportNote; scope: NoteScope };

const within = (date: string, range: { from: string; to: string } | null) => range !== null && date >= range.from && date <= range.to;

/** The period a note's dates belong to: only when all of them lie in one of the two ranges and not in the other. */
function scopeOf(dates: readonly string[], report: Pick<Report, "period" | "compare">): NoteScope {
  if (dates.length === 0) return "none";
  const inPeriod = dates.every((d) => within(d, report.period));
  const inComparison = dates.every((d) => within(d, report.compare));
  if (inPeriod && !inComparison) return "period";
  if (inComparison && !inPeriod) return "comparison";
  return "none";
}

export function noteViews(report: Pick<Report, "domain" | "notes" | "period" | "compare">): NoteView[] {
  return report.notes.map((note, index) => {
    const { dates, from, to } = note.params;
    // Occupancy's `approximate_dates` names the dates filled in by hand; Subscriptions' says where the recording began, for
    // the period and its comparison together, so it belongs to neither.
    const named = note.code === "live_dates" ? (dates ?? []) : note.code === "approximate_dates" && report.domain === "occupancy" && from && to ? [from, to] : [];
    return { index, note, scope: scopeOf(named, report) };
  });
}
