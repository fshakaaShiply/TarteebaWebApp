"use client";

import { useEffect, type Key } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { colors } from "@/theme/tokens";
import { chartRows, seriesStyle } from "@/lib/admin/reports/charts";
import type { KpiUnit } from "@/lib/admin/reports/types";
import { Marker } from "./ChartMarker";

/*
 * The one place that imports recharts (loaded on this route only, by ReportChartLazy). It draws ONE unit: the caller makes a
 * chart per unit, so no axis ever mixes counts, money, percents or minutes. A single key is a column chart; several are
 * lines, each with its own colour, dash and marker. The numbers are in the table under the chart; this is the picture.
 * In Arabic the time axis runs right to left and the value axis sits at the right edge (mirrored).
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
  rtl: boolean;
  /** Called once the chart is in the page: the screen is ready when every chart has been drawn. */
  onDrawn?: () => void;
};

const AXIS_TEXT = { fontSize: 12, fill: colors["ink-600"] };

type DotProps = { cx?: number; cy?: number; value?: unknown; key?: Key | null };

export default function ReportChart({ unit, axisLabel, series, points, pointLabel, formatValue, rtl, onDrawn }: ReportChartProps) {
  useEffect(() => {
    onDrawn?.();
  }, [onDrawn]);

  const data = chartRows(points, series.map((s) => s.key), pointLabel);
  const label = (key: string) => series.find((s) => s.key === key)?.label ?? key;
  const tooltipValue = (value: unknown) => formatValue(typeof value === "number" ? value : null);
  const axes = (
    <>
      <CartesianGrid stroke={colors.line} strokeDasharray="3 3" vertical={false} />
      <XAxis dataKey="label" reversed={rtl} tick={AXIS_TEXT} tickMargin={6} minTickGap={16} stroke={colors["line-strong"]} />
      <YAxis
        orientation={rtl ? "right" : "left"}
        tick={AXIS_TEXT}
        stroke={colors["line-strong"]}
        width={72}
        tickFormatter={(v: number) => formatValue(v)}
        label={{ value: axisLabel, angle: -90, position: rtl ? "insideRight" : "insideLeft", style: { textAnchor: "middle", fill: colors["ink-600"], fontSize: 12 } }}
      />
      <Tooltip formatter={(value, name) => [tooltipValue(value), label(String(name))]} />
    </>
  );

  return (
    <div data-chart-unit={unit} dir="ltr" className="h-72 w-full min-w-0" aria-hidden>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 288 }}>
        {series.length === 1 ? (
          <BarChart data={data} accessibilityLayer={false} margin={{ top: 8, right: 8, bottom: 4, left: 4 }}>
            {axes}
            <Bar dataKey={series[0].key} name={series[0].label} fill={seriesStyle(0).color} isAnimationActive={false} />
          </BarChart>
        ) : (
          <LineChart data={data} accessibilityLayer={false} margin={{ top: 8, right: 8, bottom: 4, left: 4 }}>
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
