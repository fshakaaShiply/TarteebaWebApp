import type { SeriesMarker } from "@/lib/admin/reports/charts";

/** A point marker whose shape differs by series (not only its colour). Kept apart from ReportChart so the legend can use it without loading recharts. */
export function Marker({ marker, cx, cy, color, size = 4 }: { marker: SeriesMarker; cx: number; cy: number; color: string; size?: number }) {
  if (marker === "square") return <rect x={cx - size} y={cy - size} width={size * 2} height={size * 2} fill={color} />;
  if (marker === "triangle") return <polygon points={`${cx},${cy - size - 1} ${cx - size - 1},${cy + size} ${cx + size + 1},${cy + size}`} fill={color} />;
  if (marker === "diamond") return <polygon points={`${cx},${cy - size - 1} ${cx + size + 1},${cy} ${cx},${cy + size + 1} ${cx - size - 1},${cy}`} fill={color} />;
  return <circle cx={cx} cy={cy} r={size} fill={color} />;
}
