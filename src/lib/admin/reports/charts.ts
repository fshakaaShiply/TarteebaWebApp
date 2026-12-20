import { colors } from "@/theme/tokens";

/*
 * How the lines of a chart differ (WCAG 1.4.1: colour is never the only difference). Series i gets a colour from the design
 * tokens, a dash pattern and a marker shape, so a printout in grey or a colour-blind reader still tells them apart. The
 * colours all have a 3:1 contrast against the card surface (graphics, WCAG 1.4.11).
 */

export const SERIES_COLORS = [colors["petrol-700"], colors["info-700"], colors["warning-700"], colors["success-700"], colors["danger-700"], colors["ink-600"]] as const;
export const SERIES_DASHES = [undefined, "6 3", "2 3", "8 3 2 3"] as const;
export const SERIES_MARKERS = ["circle", "square", "triangle", "diamond"] as const;
export type SeriesMarker = (typeof SERIES_MARKERS)[number];

export type SeriesStyle = { color: string; dash: string | undefined; marker: SeriesMarker };

export function seriesStyle(index: number): SeriesStyle {
  return {
    color: SERIES_COLORS[index % SERIES_COLORS.length],
    dash: SERIES_DASHES[index % SERIES_DASHES.length],
    marker: SERIES_MARKERS[index % SERIES_MARKERS.length],
  };
}

/** The data of one chart: a row per point (its label first), one number or null per key. A null stays null: the line breaks, it is not drawn as 0. */
export function chartRows(
  points: readonly { start: string; end: string; values: Readonly<Record<string, number | null>> }[],
  keys: readonly string[],
  label: (point: { start: string; end: string }) => string,
): Record<string, string | number | null>[] {
  return points.map((point) => {
    const row: Record<string, string | number | null> = { label: label(point) };
    for (const key of keys) row[key] = point.values[key] ?? null;
    return row;
  });
}
