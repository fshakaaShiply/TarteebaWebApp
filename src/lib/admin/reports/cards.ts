import type { Definitions, Kpi, KpiDefinition, Report } from "./types";

/*
 * Which cards an answer draws, and what each one says when it has no figure (design §6.1, P6-R03, P6-R49). One rule for the
 * eight domains: nothing here knows a domain, except the retention windows, which the Customers hand-over names (R4.md §6).
 */

/** The cards to draw: a figure the person may not see (`forbidden`) and a catalog entry marked not visible are left out, as if absent. */
export function drawnKpis(kpis: readonly Kpi[], definitions: readonly KpiDefinition[]): Kpi[] {
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  return kpis.filter((kpi) => kpi.null_reason !== "forbidden" && byKey.get(kpi.key)?.visible !== false);
}

/**
 * True when an answer withholds (`forbidden`) a figure the definitions still say the person may see. Both follow the same
 * rights, so one of them was read before those rights changed.
 */
export function withholdsShownFigure(report: Pick<Report, "domain" | "kpis"> | undefined, definitions: Definitions | undefined): boolean {
  if (!report || !definitions) return false;
  const visible = new Set(definitions.domains.find((d) => d.domain === report.domain)?.kpis.flatMap((d) => (d.visible ? [d.key] : [])));
  return report.kpis.some((kpi) => kpi.null_reason === "forbidden" && visible.has(kpi.key));
}

/** `retention_30_percent` and its kin: a share of the customers whose window has run out; its denominator is the eligible count. */
export const isRetention = (kpi: Pick<Kpi, "key">): boolean => /^retention_\d+_percent$/.test(kpi.key);

export type CardState = "value" | "too_early" | "not_recorded" | "no_data" | "not_applicable";

/**
 * What a card says. A figure is a figure, whatever its size. Without one: a retention with nobody eligible yet is "too early"
 * (not "no data": the window simply has not run out), then the API's reason; a null with no reason reads as no data.
 */
export function cardState(kpi: Kpi): CardState {
  if (kpi.value !== null) return "value";
  if (isRetention(kpi) && kpi.parts?.denominator === 0) return "too_early";
  if (kpi.null_reason === "not_recorded") return "not_recorded";
  if (kpi.null_reason === "not_applicable") return "not_applicable";
  return "no_data";
}

/** How much of a bar a percentage fills: 0 to 100 whatever the figure (a rate can be 112.5 or negative; the bar never breaks). */
export function barFill(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * True when nothing happened in the period: then the page says "no data in this period" instead of a wall of zeros. A zero
 * can also be the good news (no complaint in 200 visits), so a report is only empty when nothing in it was counted: every
 * drawn card is null or zero here and in the comparison, no rate was taken over anything (`parts.denominator`), and
 * neither the series nor a table holds a figure other than zero.
 */
export function isEmptyReport(kpis: readonly Pick<Kpi, "value" | "previous" | "parts">[], report: Pick<Report, "series" | "breakdowns">): boolean {
  const nothing = (value: number | null | undefined) => value === null || value === undefined || value === 0;
  if (kpis.length === 0 || !kpis.every((kpi) => nothing(kpi.value) && nothing(kpi.previous) && nothing(kpi.parts?.denominator))) return false;
  const cells = [...(report.series?.points ?? []), ...Object.values(report.breakdowns).flatMap((b) => b.rows)];
  return cells.every((cell) => Object.values(cell.values).every(nothing));
}
