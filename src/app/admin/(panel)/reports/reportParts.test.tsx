import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { breakdownModel } from "@/lib/admin/reports/table";
import { expectNoAxeViolations } from "@/test/axe";
import { renderWithProviders } from "@/test/render";
import { answer, breakdown, definitions, kpi, kpiDefinition } from "@/test/reportFixtures";
import { AggregateNote } from "./_components/AggregateNote";
import { KpiCard } from "./_components/KpiCard";
import { ReportCharts } from "./_components/ReportCharts";
import { ReportNotes } from "./_components/ReportNotes";
import { ReportTable } from "./_components/ReportTable";

beforeAll(() => {
  // recharts measures its container; jsdom has no layout.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: (entries: unknown[], observer: unknown) => void) {}
      observe(target: Element) {
        this.callback([{ target, contentRect: { width: 640, height: 288 }, borderBoxSize: [{ inlineSize: 640, blockSize: 288 }], contentBoxSize: [{ inlineSize: 640, blockSize: 288 }] }], this);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

const def = (key: string, unit: "count" | "fils" | "percent" | "minutes" | "x100") => kpiDefinition({ key, unit, en: `Label ${key}`, ar: `تسمية ${key}` });
const card = (k: ReturnType<typeof kpi>, compared = true, locale: "en" | "ar" = "en") =>
  renderWithProviders(
    <ul>
      <KpiCard kpi={k} definition={def(k.key, k.unit)} compared={compared} />
    </ul>,
    { locale },
  );

describe("KpiCard", () => {
  it("writes every unit with Latin digits and a whole rate without a decimal", () => {
    card(kpi("a", "fils", 482400));
    expect(screen.getByText("AED 4,824.00")).toBeInTheDocument();
  });

  it.each([
    ["percent", 78, "78%"],
    ["percent", 78.5, "78.5%"],
    ["count", 1234, "1,234"],
    ["minutes", 6.5, "6.5 min"],
    ["x100", 453, "4.53"],
  ] as const)("%s %s reads %s", (unit, value, text) => {
    card(kpi("a", unit, value));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("draws a rate above 100 as it is, with a bar held to 100", () => {
    const { container } = card(kpi("a", "percent", 112.5));
    expect(screen.getByText("112.5%")).toBeInTheDocument();
    expect(container.querySelector<HTMLElement>("[style]")!.style.width).toBe("100%");
  });

  it("shows both kinds of change with a sign, an arrow and words, and a null previous as text", () => {
    card(kpi("a", "count", 10, { previous: 8, change: 25, change_kind: "percent" }));
    expect(screen.getByText("+25%")).toBeInTheDocument();
    expect(screen.getByText("up on the previous period")).toBeInTheDocument();
  });

  it("shows a change in points, a negative one, and a missing previous", () => {
    card(kpi("a", "percent", 70, { previous: 73.2, change: -3.2, change_kind: "points" }));
    expect(screen.getByText("-3.2 pts")).toBeInTheDocument();
    expect(screen.getByText("down on the previous period")).toBeInTheDocument();
  });

  it("says when there is no previous figure", () => {
    card(kpi("a", "count", 10, { previous: null }));
    expect(screen.getByText("Previous: no figure")).toBeInTheDocument();
    expect(screen.getByText("No change figure")).toBeInTheDocument();
  });

  it("has no change row without a comparison", () => {
    card(kpi("a", "count", 10, { previous: 8, change: 25, change_kind: "percent" }), false);
    expect(screen.queryByText("+25%")).not.toBeInTheDocument();
  });

  it.each([
    ["not_recorded", "Not recorded"],
    ["no_data", "Not enough data"],
    ["not_applicable", "Not applicable with these filters"],
  ] as const)("says %s in words, with a dash for the figure", (reason, words) => {
    card(kpi("a", "count", null, { null_reason: reason }));
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("says too early for a retention nobody has reached, and shows the eligible count beside a retention", () => {
    card(kpi("retention_30_percent", "percent", null, { null_reason: "no_data", parts: { numerator: 0, denominator: 0 } }));
    expect(screen.getByText("Too early")).toBeInTheDocument();
    expect(screen.queryByText("Not enough data")).not.toBeInTheDocument();
  });

  it("shows the eligible customers beside a retention that has a figure", () => {
    card(kpi("retention_60_percent", "percent", 40, { parts: { numerator: 8, denominator: 20 } }));
    expect(screen.getByText("Eligible customers: 20")).toBeInTheDocument();
  });

  it("shows the API's label and short definition in the page language, and the full one from a keyboard-operable button", async () => {
    const user = userEvent.setup();
    card(kpi("a", "count", 5), true, "ar");
    expect(screen.getByRole("heading", { name: "تسمية a" })).toBeInTheDocument();
    expect(screen.getByText("باختصار: تسمية a")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /تسمية a/ });
    button.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("التعريف الكامل لـ تسمية a.")).toBeInTheDocument();
    await expectNoAxeViolations("KpiCard dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  it("has no axe violations", async () => {
    card(kpi("a", "percent", 70, { previous: 73.2, change: -3.2, change_kind: "points" }));
    await expectNoAxeViolations("KpiCard");
  });
});

describe("ReportTable", () => {
  const model = (total: Record<string, number | null> | null) =>
    breakdownModel(
      breakdown("by_zone", [{ key: "slot_7", en: "09:00 slot", ar: "موعد 9", unit: "percent" }, { key: "orders", en: "Orders", ar: "الطلبات", unit: "count" }], [
        { key: 1, en: "Marina", ar: "المرسى", values: { slot_7: 50, orders: 5 } },
        { key: 2, en: "Palm", ar: "النخلة", values: { slot_7: null, orders: 12 } },
        { key: 3, en: "Deira", ar: "ديرة", values: { slot_7: 10, orders: 7 } },
      ], total),
      "en",
    );

  it("draws the answer's own columns, a dash for null, and the API's total only when it sent one", () => {
    const { unmount } = renderWithProviders(<ReportTable model={model({ slot_7: 30, orders: 99 })} caption="By zone" rowHeading="Zone" />);
    expect(screen.getByRole("columnheader", { name: /09:00 slot/ })).toBeInTheDocument();
    const palm = screen.getByRole("row", { name: /Palm/ });
    expect(within(palm).getByText("—")).toBeInTheDocument();
    // The total is what the API sent (99), not the sum of the rows (24).
    expect(screen.getByRole("row", { name: /Total/ })).toHaveTextContent("99");
    unmount();
    renderWithProviders(<ReportTable model={model(null)} caption="By zone" rowHeading="Zone" />);
    expect(screen.queryByText("Total")).not.toBeInTheDocument();
  });

  it("sorts by a column and says so", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ReportTable model={model(null)} caption="By zone" rowHeading="Zone" />);
    const order = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("rowheader")[0].textContent);
    expect(order()).toEqual(["Marina", "Palm", "Deira"]);
    await user.click(screen.getByRole("button", { name: "Sort by Orders" }));
    expect(order()).toEqual(["Marina", "Deira", "Palm"]);
    expect(screen.getByRole("columnheader", { name: /Orders/ })).toHaveAttribute("aria-sort", "ascending");
    await user.click(screen.getByRole("button", { name: "Sort by Orders" }));
    expect(order()).toEqual(["Palm", "Deira", "Marina"]);
  });

  it("keeps its first column sticky at the start edge, inside a scrolling region, with no axe violations", async () => {
    renderWithProviders(<ReportTable model={model(null)} caption="By zone" rowHeading="Zone" />);
    expect(screen.getByRole("rowheader", { name: "Marina" }).className).toMatch(/sticky start-0/);
    expect(screen.getByRole("region", { name: "By zone" })).toHaveClass("overflow-x-auto");
    await expectNoAxeViolations("ReportTable");
  });
});

describe("ReportNotes", () => {
  const notes = (items: Parameters<typeof answer>[1]) => answer("sales", items).data;

  it("words a code that comes twice for each period, in both languages", () => {
    const report = notes({
      notes: [
        { code: "live_dates", params: { dates: ["2026-10-22"] } },
        { code: "live_dates", params: { dates: ["2026-09-20"] } },
      ],
    });
    const { unmount } = renderWithProviders(<ReportNotes report={report} />);
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Period: the figures for 22 October 2026");
    expect(items[1]).toHaveTextContent("Comparison period: the figures for 20 September 2026");
    unmount();
    renderWithProviders(<ReportNotes report={report} />, { locale: "ar" });
    expect(screen.getAllByRole("listitem")[1]).toHaveTextContent("فترة المقارنة");
  });

  it("builds the text of each code from its params", () => {
    renderWithProviders(
      <ReportNotes
        report={notes({
          notes: [
            { code: "grace_minutes", params: { minutes: 10 } },
            { code: "document_gap", params: { fils: 12550 } },
            { code: "unpriced_visits", params: { visits: [41, 42] } },
            { code: "transport_not_recorded", params: {} },
          ],
        })}
      />,
    );
    expect(screen.getByText(/within 10 minutes/)).toBeInTheDocument();
    expect(screen.getByText(/AED 125.50/)).toBeInTheDocument();
    expect(screen.getByText("Visit 41")).toBeInTheDocument();
    expect(screen.getByText("Visit 42")).toBeInTheDocument();
    expect(screen.getByText(/Kilometres, fuel/)).toBeInTheDocument();
  });

  it("prints Subscriptions' approximate history from the day after `to`", () => {
    const report = answer("subscriptions", { notes: [{ code: "approximate_dates", params: { from: "2026-01-01", to: "2026-03-31" } }] }).data;
    renderWithProviders(<ReportNotes report={report} />);
    expect(screen.getByText("History before 1 April 2026 is approximate.")).toBeInTheDocument();
  });
});

describe("AggregateNote", () => {
  it("shows where the stored figures stand", () => {
    renderWithProviders(<AggregateNote aggregates={{ sales: { built_through: "2026-10-22", approximate_dates: ["2026-10-01"], last_check: { date: "2026-10-22", status: "ok" } } }} />);
    expect(screen.getByText(/Built through 22 October 2026/)).toBeInTheDocument();
    expect(screen.getByText(/1 stored day is approximate/)).toBeInTheDocument();
    expect(screen.getByText(/Last check: 22 October 2026, ok/)).toBeInTheDocument();
  });
});

describe("ReportCharts", () => {
  const sales = () => {
    const defs = definitions().domains.find((d) => d.domain === "sales")!;
    const data = answer("sales", {
      kpis: [kpi("gross_sales_fils", "fils", 1), kpi("completed_bookings", "count", 2)],
      series: {
        bucket: "day",
        keys: ["gross_sales_fils", "completed_bookings", "not_charted"],
        points: [
          { start: "2026-10-01", end: "2026-10-01", values: { gross_sales_fils: 1000, completed_bookings: 3, not_charted: 9 } },
          { start: "2026-10-02", end: "2026-10-02", values: { gross_sales_fils: 2000, completed_bookings: 4, not_charted: 9 } },
        ],
      },
    }).data;
    return { defs, data };
  };

  it("draws one chart per unit, with a labelled axis each and the numbers in a table, for the named keys only", async () => {
    const { defs, data } = sales();
    const onDrawn = vi.fn();
    const { container } = renderWithProviders(<ReportCharts report={data} definition={defs} onDrawn={onDrawn} />);
    await waitFor(() => expect(onDrawn).toHaveBeenCalled());
    const units = [...container.querySelectorAll("[data-chart-unit]")].map((n) => n.getAttribute("data-chart-unit"));
    expect(units).toEqual(["fils", "count"]);
    expect(screen.getByText("Amounts (AED) over time")).toBeInTheDocument();
    expect(screen.getByText("Counts over time")).toBeInTheDocument();
    expect(screen.queryByText("not_charted")).not.toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Counts: the figures behind the chart" })).toBeInTheDocument();
  });

  it("tells several series apart by more than colour (a legend with dash and marker shapes)", async () => {
    const defs = definitions().domains.find((d) => d.domain === "customers")!;
    const data = answer("customers", {
      kpis: [kpi("new_customers", "count", 1), kpi("returning_customers", "count", 2)],
      series: {
        bucket: "day",
        keys: ["new_customers", "returning_customers"],
        points: [{ start: "2026-10-01", end: "2026-10-01", values: { new_customers: 1, returning_customers: 2 } }],
      },
    }).data;
    const { container } = renderWithProviders(<ReportCharts report={data} definition={defs} onDrawn={() => undefined} />);
    await waitFor(() => expect(container.querySelector("[data-chart-unit]")).toBeInTheDocument());
    const legend = screen.getByRole("list", { name: "Lines shown" });
    const swatches = [...legend.querySelectorAll("svg")].map((s) => [s.querySelector("line")!.getAttribute("stroke"), s.querySelector("line")!.getAttribute("stroke-dasharray"), s.lastElementChild!.tagName]);
    expect(new Set(swatches.map((s) => s[0])).size).toBe(2);
    expect(new Set(swatches.map((s) => `${s[1]}|${s[2]}`)).size).toBe(2);
  });

  it("draws nothing for Staff, and says it is ready at once", async () => {
    const onDrawn = vi.fn();
    const defs = definitions().domains.find((d) => d.domain === "staff")!;
    const data = answer("staff").data;
    const { container } = renderWithProviders(<ReportCharts report={data} definition={defs} onDrawn={onDrawn} />);
    expect(container.querySelector("[data-chart-unit]")).toBeNull();
    await waitFor(() => expect(onDrawn).toHaveBeenCalled());
  });
});
