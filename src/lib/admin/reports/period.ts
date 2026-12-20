import { addDaysIso, daysBetween } from "../format";
import { MAX_PERIOD_DAYS, OCCUPANCY_FUTURE_DAYS } from "./domains";
import type { ReportDomain } from "./types";

/*
 * The report period and the rules the API puts on it (design §3.1, P6-R06). Both ends are local Asia/Dubai dates and both
 * count. Month to date is the default: `to` is today and `from` the first of its month. At most 366 days; no future day; the
 * one exception is Occupancy, which accepts an end up to 60 days ahead. The page checks these before it asks, so a
 * mistyped year never costs a call; whatever the API refuses anyway (422) is shown in its own words.
 */

export const PERIOD_PRESETS = ["this_week", "last_7_days", "this_month", "last_month", "last_90_days", "this_year"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export type Period = { from: string; to: string };

const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;

/** The days a preset names, from today (Asia/Dubai). The week is the ISO week, Monday first (P6-R08). */
export function presetRange(preset: PeriodPreset, today: string): Period {
  switch (preset) {
    case "this_week": {
      const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
      return { from: addDaysIso(today, -((weekday + 6) % 7)), to: today };
    }
    case "last_7_days":
      return { from: addDaysIso(today, -6), to: today };
    case "this_month":
      return { from: firstOfMonth(today), to: today };
    case "last_month": {
      const lastDay = addDaysIso(firstOfMonth(today), -1);
      return { from: firstOfMonth(lastDay), to: lastDay };
    }
    case "last_90_days":
      return { from: addDaysIso(today, -89), to: today };
    case "this_year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

/** The period the API counts for what the URL holds: a missing end is today, a missing start the first of the end's month. */
export function effectivePeriod(state: { from: string; to: string }, today: string): Period {
  const to = state.to || today;
  return { from: state.from || firstOfMonth(to), to };
}

/** The preset a period equals, or null for a custom one. */
export function matchingPreset(period: Period, today: string): PeriodPreset | null {
  return PERIOD_PRESETS.find((preset) => {
    const range = presetRange(preset, today);
    return range.from === period.from && range.to === period.to;
  }) ?? null;
}

export type PeriodProblem = { field: "from" | "to"; code: "period_order" | "period_too_long" | "future_date" | "occupancy_future" };

/** What the API would refuse in this period (its own checks, in its order), or null. The message is the page's own text for the code. */
export function periodProblem(period: Period, domain: ReportDomain, today: string): PeriodProblem | null {
  if (period.from > period.to) return { field: "to", code: "period_order" };
  if (daysBetween(period.from, period.to) + 1 > MAX_PERIOD_DAYS) return { field: "to", code: "period_too_long" };
  if (domain === "occupancy") {
    if (period.to > addDaysIso(today, OCCUPANCY_FUTURE_DAYS)) return { field: "to", code: "occupancy_future" };
  } else if (period.to > today) {
    return { field: "to", code: "future_date" };
  }
  return null;
}
