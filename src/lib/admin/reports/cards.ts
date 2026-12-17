import type { Kpi, KpiDefinition } from "./types";

/*
 * Which cards an answer draws, and what each one says when it has no figure (design §6.1, P6-R03, P6-R49). One rule for the
 * eight domains: nothing here knows a domain, except the retention windows, which the Customers hand-over names (R4.md §6).
 */

/** The cards to draw: a figure the person may not see (`forbidden`) and a catalog entry marked not visible are left out, as if absent. */
export function drawnKpis(kpis: readonly Kpi[], definitions: readonly KpiDefinition[]): Kpi[] {
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  return kpis.filter((kpi) => kpi.null_reason !== "forbidden" && byKey.get(kpi.key)?.visible !== false);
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
 * True when nothing happened in the period: every drawn card is null or zero, here and in the comparison. Then the page says
 * "no data in this period" instead of a wall of zeros; one figure above zero, or a drop from one, and the cards show.
 */
export function isEmptyReport(kpis: readonly Pick<Kpi, "value" | "previous">[]): boolean {
  const none = (value: number | null) => value === null || value === 0;
  return kpis.length > 0 && kpis.every((kpi) => none(kpi.value) && none(kpi.previous));
}
