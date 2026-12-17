"use client";

import { useEffect, type Key } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { colors } from "@/theme/tokens";
import { isolate } from "@/lib/admin/format";
import { chartRows, seriesStyle } from "@/lib/admin/reports/charts";
import type { KpiUnit } from "@/lib/admin/reports/types";
import { Marker } from "./ChartMarker";

/*
 * The one place that imports recharts (loaded on this route only, by ReportChartLazy). It draws ONE unit: the caller makes a
 * chart per unit, so no axis ever mixes counts, money, percents or minutes. A single key is a column chart; several are
 * lines, each with its own colour, dash and marker. The numbers are in the table under the chart; this is the picture.
 * In Arabic the time axis runs right to left and the value axis sits at the right edge (mirrored). The drawing itself is
 * laid out left to right (its x positions and text anchors are), so every Arabic text in it says its own direction: the
 * ticks are right-to-left isolates, the tooltip a right-to-left box. On paper the drawing is scaled to the page
 * (reports.print.css).
 */

export type ChartSeries = { key: string; label: string };

export type ReportChartProps = {
  unit: KpiUnit;
  /** The axis title, in the page language (e.g. "Amounts (AED)"). */
  axisLabel: string;
  series: readonly ChartSeries[];
  points: readonly { start: string; end: string; values: Readonly<Record<string, number | null>> }[];
  pointLabel: (point: { start: string; end: string }) => string;
  formatValue: (value: number | null) => string;
  /** A tick of the value axis: the number alone, since the axis title names the unit. */
  formatTick: (value: number) => string;
  rtl: boolean;
  /** Called once the chart is in the page: the screen is ready when every chart has been drawn. */
  onDrawn?: () => void;
};

/** Room for the ticks and the axis title beside them: "10,000,000" for money, less for what never gets that long. */
const AXIS_WIDTH: Readonly<Record<KpiUnit, number>> = { fils: 96, count: 72, minutes: 72, percent: 72, x100: 72 };
/**
 * Room around the plot. The top tick is centred on the plot's upper edge and half of it stands above; the label of the last
 * point is centred on the edge across from the value axis, and half of "19 أكتوبر – 25 أكتوبر" stands outside.
 */
const margins = (rtl: boolean, wideLabels: boolean) => {
  const end = wideLabels ? 56 : 24;
  return { top: 14, bottom: 4, right: rtl ? 4 : end, left: rtl ? end : 4 };
};
const AXIS_TEXT = { fontSize: 12, fill: colors["ink-600"] };

type DotProps = { cx?: number; cy?: number; value?: unknown; key?: Key | null };

export default function ReportChart({ unit, axisLabel, series, points, pointLabel, formatValue, formatTick, rtl, onDrawn }: ReportChartProps) {
  useEffect(() => {
    onDrawn?.();
  }, [onDrawn]);

  const data = chartRows(points, series.map((s) => s.key), (point) => (rtl ? isolate(pointLabel(point), "rtl") : pointLabel(point)));
  const margin = margins(rtl, points.some((point) => point.start !== point.end));
  const label = (key: string) => series.find((s) => s.key === key)?.label ?? key;
  const tooltipValue = (value: unknown) => formatValue(typeof value === "number" ? value : null);
  const axes = (
    <>
      <CartesianGrid stroke={colors.line} strokeDasharray="3 3" vertical={false} />
      <XAxis dataKey="label" reversed={rtl} tick={AXIS_TEXT} tickMargin={6} minTickGap={16} interval="equidistantPreserveStart" stroke={colors["line-strong"]} />
      <YAxis
        orientation={rtl ? "right" : "left"}
        tick={AXIS_TEXT}
        stroke={colors["line-strong"]}
        width={AXIS_WIDTH[unit]}
        tickFormatter={formatTick}
        label={{ value: axisLabel, angle: -90, position: rtl ? "insideRight" : "insideLeft", style: { textAnchor: "middle", fill: colors["ink-600"], fontSize: 12 } }}
      />
      <Tooltip separator=": " contentStyle={{ direction: rtl ? "rtl" : "ltr", textAlign: "start" }} formatter={(value, name) => [tooltipValue(value), label(String(name))]} />
    </>
  );

  return (
    <div data-chart-unit={unit} dir="ltr" className="h-72 w-full min-w-0" aria-hidden>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 288 }}>
        {series.length === 1 ? (
          <BarChart data={data} accessibilityLayer={false} margin={margin}>
            {axes}
            <Bar dataKey={series[0].key} name={series[0].label} fill={seriesStyle(0).color} isAnimationActive={false} />
          </BarChart>
        ) : (
          <LineChart data={data} accessibilityLayer={false} margin={margin}>
            {axes}
            {series.map((s, i) => {
              const style = seriesStyle(i);
              return (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={style.color}
                  strokeWidth={2}
                  strokeDasharray={style.dash}
                  connectNulls={false}
                  isAnimationActive={false}
                  dot={(p: DotProps) =>
                    typeof p.cx === "number" && typeof p.cy === "number" && p.value !== null && p.value !== undefined ? (
                      <Marker key={p.key ?? undefined} marker={style.marker} cx={p.cx} cy={p.cy} color={style.color} />
                    ) : (
                      <g key={p.key ?? undefined} />
                    )
                  }
                />
              );
            })}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
