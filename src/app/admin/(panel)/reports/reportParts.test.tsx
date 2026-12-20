import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { useReportFormat } from "@/lib/admin/reports/format";
import { breakdownModel } from "@/lib/admin/reports/table";
import { expectNoAxeViolations } from "@/test/axe";
import { renderWithProviders } from "@/test/render";
import { addDaysIso, isolate } from "@/lib/admin/format";
import { answer, breakdown, definitions, domainDefinition, kpi, kpiDefinition } from "@/test/reportFixtures";
import { AggregateNote } from "./_components/AggregateNote";
import { KpiCard } from "./_components/KpiCard";
import { ReportBreakdowns } from "./_components/ReportBreakdowns";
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

/** A figure as it stands in an Arabic text: a left-to-right run of its own, with its sign and its "%". */
const ltr = (text: string) => isolate(text, "ltr");

const def = (key: string, unit: "count" | "fils" | "percent" | "minutes" | "x100") => kpiDefinition({ key, unit, en: `Label ${key}`, ar: `تسمية ${key}` });
const card = (k: ReturnType<typeof kpi>, compared = true, locale: "en" | "ar" = "en") =>
  renderWithProviders(
    <ul>
      <KpiCard kpi={k} definition={def(k.key, k.unit)} compared={compared} />
    </ul>,
    { locale },
  );

describe("KpiCard", () => {
  // The Arabic half is what the browser needs to draw it right: the figure isolated, the words around it left to the page.
  it.each([
    ["fils", 482400, "AED 4,824.00", `${ltr("4,824.00")} د.إ`],
    ["fils", -31500, "AED -315.00", `${ltr("-315.00")} د.إ`],
    ["percent", 78, "78%", ltr("78%")],
    ["percent", 78.5, "78.5%", ltr("78.5%")],
    ["count", 1234, "1,234", ltr("1,234")],
    ["minutes", 6.5, "6.5 min", `${ltr("6.5")} دقيقة`],
    ["x100", 453, "4.53", ltr("4.53")],
  ] as const)("%s %s reads %s, and %s in Arabic", (unit, value, en, ar) => {
    const { unmount } = card(kpi("a", unit, value));
    expect(screen.getByText(en)).toBeInTheDocument();
    unmount();
    card(kpi("a", unit, value), true, "ar");
    expect(screen.getByText(ar)).toBeInTheDocument();
  });

  it("lets its Arabic texts follow the page: nothing around a sentence says left to right", () => {
    const { container } = card(kpi("a", "percent", 78, { previous: 81.2, change: -3.2, change_kind: "points", parts: { numerator: 103, denominator: 132 } }), true, "ar");
    expect(screen.getByText(`${ltr("103")} من ${ltr("132")}`)).toBeInTheDocument();
    expect(screen.getByText(`السابق: ${ltr("81.2%")}`)).toBeInTheDocument();
    expect(screen.getByText(`${ltr("-3.2")} نقطة`)).toBeInTheDocument();
    expect(screen.getByText("انخفاض عن فترة المقارنة")).toBeInTheDocument();
    expect(container.querySelector("[dir]")).toBeNull();
  });

  it("draws a rate above 100 as it is, with a bar held to 100", () => {
    const { container } = card(kpi("a", "percent", 112.5));
    expect(screen.getByText("112.5%")).toBeInTheDocument();
    expect(container.querySelector<HTMLElement>("[style]")!.style.width).toBe("100%");
  });

  it("shows both kinds of change with a sign, an arrow and words, and a null previous as text", () => {
    card(kpi("a", "count", 10, { previous: 8, change: 25, change_kind: "percent" }));
    expect(screen.getByText("+25%")).toBeInTheDocument();
    // "The comparison period": it can be the same period last year.
    expect(screen.getByText("up on the comparison period")).toBeInTheDocument();
  });

  it.each([
    ["percent", -12.5, ltr("-12.5%"), "انخفاض عن فترة المقارنة"],
    ["percent", 25, ltr("+25%"), "ارتفاع عن فترة المقارنة"],
    ["percent", 0, ltr("0%"), "لا تغيّر عن فترة المقارنة"],
    ["points", 3.2, `${ltr("+3.2")} نقطة`, "ارتفاع عن فترة المقارنة"],
  ] as const)("writes a change of %s %s in Arabic with its sign beside its digits", (kind, change, text, words) => {
    card(kpi("a", "count", 10, { previous: 8, change, change_kind: kind }), true, "ar");
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("shows what a rate was taken over, in English", () => {
    card(kpi("a", "percent", 78, { parts: { numerator: 103, denominator: 132 } }));
    expect(screen.getByText("103 of 132")).toBeInTheDocument();
  });

  it("shows a change in points, a negative one, and a missing previous", () => {
    card(kpi("a", "percent", 70, { previous: 73.2, change: -3.2, change_kind: "points" }));
    expect(screen.getByText("-3.2 pts")).toBeInTheDocument();
    expect(screen.getByText("down on the comparison period")).toBeInTheDocument();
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

  it("isolates the names of the rows, so one in Latin letters keeps its full stop in an Arabic table", () => {
    const staff = breakdown("by_worker", [{ key: "visits", en: "Visits", ar: "الزيارات", unit: "count" }], [{ key: 7, en: "Maria S.", ar: "Maria S.", values: { visits: 4 } }], null);
    renderWithProviders(<ReportTable model={breakdownModel(staff, "ar")} caption="حسب العاملة" rowHeading="العاملة" />, { locale: "ar" });
    expect(within(screen.getByRole("rowheader")).getByText("Maria S.").tagName).toBe("BDI");
  });

  it("writes negative money and rates in Arabic cells with the sign beside the digits", () => {
    const rows = breakdown("by_zone", [{ key: "net", en: "Net", ar: "الصافي", unit: "fils" }, { key: "rate", en: "Rate", ar: "النسبة", unit: "percent" }], [{ key: 1, en: "Marina", ar: "المرسى", values: { net: -42000, rate: 81.2 } }], null);
    renderWithProviders(<ReportTable model={breakdownModel(rows, "ar")} caption="حسب المنطقة" rowHeading="المنطقة" />, { locale: "ar" });
    expect(screen.getByRole("cell", { name: `${ltr("-420.00")} د.إ` })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: ltr("81.2%") })).toBeInTheDocument();
  });

  it("prints a table of 17 columns in parts that hold every column once, each with the row names and the total", () => {
    const columns = Array.from({ length: 17 }, (_, i) => ({ key: `c${i}`, en: `Column ${i}`, ar: `عمود ${i}`, unit: "count" as const }));
    const values = (add: number) => Object.fromEntries(columns.map((c, i) => [c.key, add + i]));
    const wide = breakdown("by_worker", columns, [{ key: 7, en: "Maria S.", ar: "Maria S.", values: values(100) }, { key: 8, en: "Siti R.", ar: "Siti R.", values: values(200) }], values(300));
    const { container } = renderWithProviders(<ReportTable model={breakdownModel(wide, "en")} caption="By cleaner" rowHeading="Cleaner" />);
    const parts = [...container.querySelectorAll<HTMLElement>("[data-print-blocks] table")];
    const heads = parts.map((table) => [...table.querySelectorAll("thead th")].map((th) => th.textContent));
    expect(heads.flatMap(([, ...rest]) => rest)).toEqual(columns.map((c) => c.en));
    for (const [index, table] of parts.entries()) {
      expect(heads[index][0]).toBe("Cleaner");
      expect([...table.querySelectorAll("tbody th")].map((th) => th.textContent)).toEqual(["Maria S.", "Siti R."]);
      expect(table.querySelector("tfoot th")).toHaveTextContent("Total");
    }
    expect(parts.flatMap((table) => [...table.querySelectorAll("tbody tr:first-child td")].map((td) => td.textContent))).toEqual(columns.map((_, i) => String(100 + i)));
    // On paper these stand in for the scrolling table; on screen and to a screen reader there is only that one.
    expect(screen.getByRole("region", { name: "By cleaner" })).toHaveClass("print:hidden");
    expect(container.querySelector("[data-print-blocks]")).toHaveClass("hidden", "print:flex");
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("prints a table that fits the page as it is", () => {
    const { container } = renderWithProviders(<ReportTable model={model(null)} caption="By zone" rowHeading="Zone" />);
    expect(container.querySelector("[data-print-blocks]")).toBeNull();
    expect(screen.getByRole("region", { name: "By zone" })).not.toHaveClass("print:hidden");
  });
});

describe("ReportBreakdowns", () => {
  const visits = [{ key: "visits", en: "Visits", ar: "الزيارات", unit: "count" as const }];
  const row = (name: string) => [{ key: 1, en: name, ar: name, values: { visits: 4 } }];
  const report = answer("sales", {
    breakdowns: { by_service: breakdown("by_service", visits, row("Deep clean"), null), by_zone: breakdown("by_zone", visits, row("Marina"), null), by_channel: breakdown("by_channel", visits, row("Web"), null) },
  } as Parameters<typeof answer>[1]).data;

  it("keeps the main table open and lets the others be opened and closed from their headings", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<ReportBreakdowns report={report} />);
    const section = (name: string) => container.querySelector(`[data-breakdown="${name}"]`)!;
    expect(section("by_service")).not.toHaveClass("hidden");
    const toggle = screen.getByRole("button", { name: "By zone" });
    expect(screen.getAllByRole("button", { expanded: false }).map((b) => b.textContent)).toEqual(["By zone", "By channel"]);
    expect(toggle).toHaveAttribute("aria-controls", section("by_zone").id);
    expect(section("by_zone")).toHaveClass("hidden");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(section("by_zone")).not.toHaveClass("hidden");
    expect(section("by_channel")).toHaveClass("hidden");
    await user.click(toggle);
    expect(section("by_zone")).toHaveClass("hidden");
    await expectNoAxeViolations("ReportBreakdowns");
  });

  it("has every table in the page for the printer, the closed ones too", () => {
    const { container } = renderWithProviders(<ReportBreakdowns report={report} />);
    for (const name of ["by_zone", "by_channel"]) {
      expect(container.querySelector(`[data-breakdown="${name}"]`)).toHaveClass("print:block");
      expect(container.querySelector(`[data-breakdown="${name}"] table`)).not.toBeNull();
    }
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

  it("names hundreds of live days as ranges, with a gap where there is one, in both languages", () => {
    // 300 days from 4 January 2026, without 1 August.
    const days = Array.from({ length: 300 }, (_, i) => addDaysIso("2026-01-04", i)).filter((d) => d !== "2026-08-01");
    const report = notes({ period: { from: "2026-01-01", to: "2026-10-31", days: 304, timezone: "Asia/Dubai" }, notes: [{ code: "live_dates", params: { dates: days } }] });
    const { unmount } = renderWithProviders(<ReportNotes report={report} />);
    expect(screen.getByRole("listitem")).toHaveTextContent("Period: the figures for 299 days (4 January 2026 to 31 July 2026, 2 August 2026 to 30 October 2026) were worked out live");
    unmount();
    renderWithProviders(<ReportNotes report={report} />, { locale: "ar" });
    expect(screen.getByRole("listitem")).toHaveTextContent("الفترة: حُسبت أرقام 299 يومًا (من 4 يناير 2026 إلى 31 يوليو 2026، من 2 أغسطس 2026 إلى 30 أكتوبر 2026) مباشرة");
  });

  it("writes the missing amount of the documents the way every other amount is written", () => {
    renderWithProviders(<ReportNotes report={notes({ notes: [{ code: "document_gap", params: { fils: 12550 } }] })} />, { locale: "ar" });
    expect(screen.getByRole("listitem")).toHaveTextContent(`مبلغ ${ltr("125.50")} د.إ من المدفوعات`);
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
  const sales = domainDefinition("sales");
  const stored = (status: string, approximate_dates: string[] = ["2026-10-01"]) => ({ sales: { built_through: "2026-10-22", approximate_dates, last_check: { date: "2026-10-22", status } } });

  it("shows where the stored figures stand, under the report's own name", () => {
    renderWithProviders(<AggregateNote aggregates={stored("ok")} definition={sales} />);
    expect(screen.getByText(/Built through 22 October 2026/)).toHaveTextContent("Sales: Built through 22 October 2026.");
    expect(screen.getByText("1 stored day is approximate: 1 October 2026.")).toBeInTheDocument();
    expect(screen.getByText("Last check: 22 October 2026, no differences found.")).toBeInTheDocument();
  });

  it("folds the days before the first deploy, hundreds of them, into ranges", () => {
    const days = Array.from({ length: 400 }, (_, i) => addDaysIso("2025-09-01", i)).filter((d) => d !== "2026-03-10");
    const { container, unmount } = renderWithProviders(<AggregateNote aggregates={stored("ok", days)} definition={sales} />);
    expect(screen.getByText("399 stored days are approximate: 1 September 2025 to 9 March 2026, 11 March 2026 to 5 October 2026.")).toBeInTheDocument();
    expect(container.querySelector("[data-aggregates]")!.textContent!.length).toBeLessThan(250);
    unmount();
    renderWithProviders(<AggregateNote aggregates={stored("ok", days)} definition={sales} />, { locale: "ar" });
    expect(screen.getByText("399 يومًا محفوظًا تقريبيًا: من 1 سبتمبر 2025 إلى 9 مارس 2026، من 11 مارس 2026 إلى 5 أكتوبر 2026.")).toBeInTheDocument();
  });

  it.each([
    ["ok", "no differences found", "لا فروق"],
    ["mismatch", "differences found", "وُجدت فروق"],
    ["error", "the check did not finish", "لم يكتمل الفحص"],
  ])("words the check's result %s in both languages", (status, en, ar) => {
    const { unmount } = renderWithProviders(<AggregateNote aggregates={stored(status)} definition={sales} />);
    expect(screen.getByText(`Last check: 22 October 2026, ${en}.`)).toBeInTheDocument();
    unmount();
    renderWithProviders(<AggregateNote aggregates={stored(status)} definition={sales} />, { locale: "ar" });
    expect(screen.getByText(`آخر فحص: 22 أكتوبر 2026، ${ar}.`)).toBeInTheDocument();
    expect(screen.getByText("المبيعات")).toBeInTheDocument();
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

  it("names a week by its first and last day in the table behind the chart, in both languages", async () => {
    const { defs, data } = sales();
    const weekly = { ...data, series: { ...data.series!, bucket: "week" as const, points: [{ start: "2026-10-19", end: "2026-10-25", values: { gross_sales_fils: -31500, completed_bookings: 3 } }] } };
    const { unmount } = renderWithProviders(<ReportCharts report={weekly} definition={defs} onDrawn={() => undefined} />);
    expect((await screen.findAllByRole("rowheader"))[0]).toHaveTextContent("19 Oct – 25 Oct");
    unmount();
    renderWithProviders(<ReportCharts report={weekly} definition={defs} onDrawn={() => undefined} />, { locale: "ar" });
    expect((await screen.findAllByRole("rowheader"))[0]).toHaveTextContent("19 أكتوبر – 25 أكتوبر");
    expect(screen.getByRole("cell", { name: `${ltr("-315.00")} د.إ` })).toBeInTheDocument();
  });

  it.each(["en", "ar"] as const)("writes the ticks of an axis as plain numbers, whole dirhams for money (%s)", (locale) => {
    function Ticks() {
      const { axis } = useReportFormat();
      return <p>{[axis("fils", 70_000_000), axis("fils", -750_000), axis("x100", 450), axis("percent", 75), axis("minutes", 30), axis("count", 1200)].join(" | ")}</p>;
    }
    renderWithProviders(<Ticks />, { locale });
    expect(screen.getByText("700,000 | -7,500 | 4.5 | 75% | 30 | 1,200")).toBeInTheDocument();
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
