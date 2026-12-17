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
const base = { unit: "count" as const, axisLabel: "Counts", points, pointLabel: () => "1 Oct", formatValue: (v: number | null) => String(v) };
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

  it("keeps a missing figure missing (the line breaks), never 0", () => {
    const { container } = render(<ReportChart {...base} series={[{ key: "a", label: "A" }, { key: "b", label: "B" }]} points={[{ start: "2026-10-01", end: "2026-10-01", values: { a: null, b: 2 } }]} rtl={false} />);
    expect(part(container, "LineChart")[0].data[0].a).toBeNull();
    expect(part(container, "Line")[0].connectNulls).toBe(false);
  });
});
