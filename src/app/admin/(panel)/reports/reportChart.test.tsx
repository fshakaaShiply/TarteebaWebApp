import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { colors } from "@/theme/tokens";

// recharts draws nothing without layout; its pieces are replaced by markers that carry the props the page decides.
vi.mock("recharts", () => {
  const box = (name: string) => {
    function Part(props: Record<string, unknown>) {
      return (
        <div data-part={name} data-props={JSON.stringify(props, (k, v) => (k === "children" ? undefined : typeof v === "function" ? "fn" : v))}>
          {props.children as ReactNode}
        </div>
      );
    }
    return Part;
  };
  return {
    ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    BarChart: box("BarChart"),
    LineChart: box("LineChart"),
    Bar: box("Bar"),
    Line: box("Line"),
    XAxis: box("XAxis"),
    YAxis: box("YAxis"),
    CartesianGrid: box("Grid"),
    Tooltip: box("Tooltip"),
  };
});

import ReportChart from "./_components/ReportChart";

const points = [{ start: "2026-10-01", end: "2026-10-01", values: { a: 1, b: 2 } }];
const base = { unit: "count" as const, axisLabel: "Counts", points, pointLabel: () => "1 Oct", formatValue: (v: number | null) => String(v), formatTick: (v: number) => `tick ${v}` };
const part = (container: HTMLElement, name: string) => [...container.querySelectorAll(`[data-part="${name}"]`)].map((n) => JSON.parse(n.getAttribute("data-props")!));

describe("ReportChart", () => {
  it("mirrors in Arabic: the time axis is reversed and the value axis is at the right edge", () => {
    const rtl = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl />).container;
    expect(part(rtl, "XAxis")[0].reversed).toBe(true);
    expect(part(rtl, "YAxis")[0].orientation).toBe("right");
    const ltr = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl={false} />).container;
    expect(part(ltr, "XAxis")[0].reversed).toBe(false);
    expect(part(ltr, "YAxis")[0].orientation).toBe("left");
  });

  it("labels the axis of its one unit", () => {
    const { container } = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl={false} />);
    expect(part(container, "YAxis")[0].label.value).toBe("Counts");
  });

  it("draws one key as columns and several as lines that differ by colour and dash, in token colours", () => {
    const one = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl={false} />).container;
    expect(part(one, "BarChart")).toHaveLength(1);
    const many = render(<ReportChart {...base} series={[{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }]} rtl={false} />).container;
    const lines = part(many, "Line");
    expect(lines.map((l) => l.dataKey)).toEqual(["a", "b", "c"]);
    expect(new Set(lines.map((l) => l.stroke)).size).toBe(3);
    expect(new Set(lines.map((l) => l.strokeDasharray ?? "solid")).size).toBe(3);
    for (const l of lines) expect(Object.values(colors)).toContain(l.stroke);
  });

  it("gives every Arabic text in the left-to-right drawing its own direction", () => {
    const week = { ...base, points: [{ start: "2026-10-19", end: "2026-10-25", values: { a: 1, b: 2 } }], pointLabel: () => "19 أكتوبر – 25 أكتوبر" };
    const rtl = render(<ReportChart {...week} series={[{ key: "a", label: "أ" }]} rtl />).container;
    // Without the isolate the browser lays "19 أكتوبر – 25 أكتوبر" out left to right and swaps its two dates.
    expect(part(rtl, "BarChart")[0].data[0].label).toBe("\u206719 أكتوبر – 25 أكتوبر\u2069");
    expect(part(rtl, "Tooltip")[0].contentStyle).toMatchObject({ direction: "rtl" });
    const ltr = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl={false} />).container;
    expect(part(ltr, "BarChart")[0].data[0].label).toBe("1 Oct");
    expect(part(ltr, "Tooltip")[0].contentStyle).toMatchObject({ direction: "ltr" });
  });

  it("leaves room for a money axis in the hundreds of thousands, and for half of the top tick and of the last label", () => {
    const money = render(<ReportChart {...base} unit="fils" series={[{ key: "a", label: "A" }]} rtl={false} />).container;
    const count = render(<ReportChart {...base} series={[{ key: "a", label: "A" }]} rtl={false} />).container;
    expect(part(money, "YAxis")[0].width).toBeGreaterThanOrEqual(90);
    expect(part(money, "YAxis")[0].width).toBeGreaterThan(part(count, "YAxis")[0].width);
    expect(part(money, "BarChart")[0].margin.top).toBeGreaterThanOrEqual(12);
    const weekly = [{ start: "2026-10-19", end: "2026-10-25", values: { a: 1, b: 2 } }];
    const rtl = render(<ReportChart {...base} points={weekly} series={[{ key: "a", label: "A" }]} rtl />).container;
    expect(part(rtl, "BarChart")[0].margin.left).toBeGreaterThan(part(money, "BarChart")[0].margin.right);
  });

  it("keeps a missing figure missing (the line breaks), never 0", () => {
    const { container } = render(<ReportChart {...base} series={[{ key: "a", label: "A" }, { key: "b", label: "B" }]} points={[{ start: "2026-10-01", end: "2026-10-01", values: { a: null, b: 2 } }]} rtl={false} />);
    expect(part(container, "LineChart")[0].data[0].a).toBeNull();
    expect(part(container, "Line")[0].connectNulls).toBe(false);
  });
});
