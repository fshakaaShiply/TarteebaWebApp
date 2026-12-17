import { describe, expect, it } from "vitest";
import { answer, breakdown, definitions, kpi } from "@/test/reportFixtures";
import { exportGroups, reportExportFilters, reportExportKey } from "./export";
import { barFill, cardState, drawnKpis, isEmptyReport, withholdsShownFigure } from "./cards";
import { dateRanges } from "./dates";
import { chartGroups, readableDomains, resolveTab } from "./domains";
import { domainOfKey, newerAnswer, reportKeys } from "./hooks";
import { effectivePeriod, matchingPreset, periodProblem, presetRange } from "./period";
import { noteViews } from "./notes";
import { breakdownModel, nextSort, PRINT_COLUMNS, printBlocks, sortRows, type TableRow } from "./table";
import { EMPTY_REPORT_URL, readReportUrl, reportQuery, reportUrlSearch } from "./url";
import { seriesStyle } from "./charts";

const TODAY = "2026-10-23";

describe("period", () => {
  it("defaults to month to date and knows the presets (week starts Monday)", () => {
    expect(effectivePeriod(EMPTY_REPORT_URL, TODAY)).toEqual({ from: "2026-10-01", to: TODAY });
    expect(presetRange("this_week", TODAY)).toEqual({ from: "2026-10-19", to: TODAY });
    expect(presetRange("last_month", TODAY)).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(matchingPreset({ from: "2026-10-01", to: TODAY }, TODAY)).toBe("this_month");
    expect(matchingPreset({ from: "2026-10-02", to: TODAY }, TODAY)).toBeNull();
  });

  it("applies the API's rules: order, 366 days, no future day, Occupancy up to today+60", () => {
    expect(periodProblem({ from: "2026-10-05", to: "2026-10-01" }, "sales", TODAY)?.code).toBe("period_order");
    expect(periodProblem({ from: "2025-10-01", to: "2026-10-23" }, "sales", TODAY)?.code).toBe("period_too_long");
    expect(periodProblem({ from: "2025-10-23", to: "2026-10-23" }, "sales", TODAY)).toBeNull();
    expect(periodProblem({ from: "2026-10-01", to: "2026-10-24" }, "sales", TODAY)?.code).toBe("future_date");
    expect(periodProblem({ from: "2026-10-01", to: "2026-12-22" }, "occupancy", TODAY)).toBeNull();
    expect(periodProblem({ from: "2026-10-01", to: "2026-12-23" }, "occupancy", TODAY)?.code).toBe("occupancy_future");
  });
});

describe("url", () => {
  it("round-trips, ignores values that are not ours and does not write the default comparison", () => {
    const state = readReportUrl(new URLSearchParams("tab=quality&from=2026-10-01&compare=previous_period&zone_id=3&channel=web&worker_id=x&tab2=1"));
    expect(state).toMatchObject({ tab: "quality", from: "2026-10-01", compare: "", zone_id: "3", channel: "web", worker_id: "" });
    expect(reportUrlSearch(state)).toBe("tab=quality&from=2026-10-01&zone_id=3&channel=web");
    expect(readReportUrl(new URLSearchParams("tab=nope&channel=fax")).tab).toBe("");
  });

  it("sends only the filters shown, and keeps the others in the URL state", () => {
    const state = readReportUrl(new URLSearchParams("zone_id=3&channel=web&driver_id=9&compare=none"));
    expect(reportQuery(state, ["zone_id", "driver_id"])).toEqual({ compare: "none", zone_id: 3, driver_id: 9 });
    expect(reportQuery(state, ["zone_id", "channel"])).toEqual({ compare: "none", zone_id: 3, channel: "web" });
    expect(reportUrlSearch(state)).toContain("channel=web");
  });
});

describe("tabs and charts", () => {
  it("lists readable domains in the design's order and sends an unreadable tab to the first", () => {
    const defs = definitions({ sales: { readable: false }, staff: { readable: false } });
    const readable = readableDomains(defs);
    expect(readable.map((d) => d.domain)).toEqual(["occupancy", "customers", "quality", "punctuality", "transport", "subscriptions"]);
    expect(resolveTab(readable, "sales")).toBe("occupancy");
    expect(resolveTab(readable, "quality")).toBe("quality");
    expect(resolveTab([], "sales")).toBeNull();
  });

  it("charts only the named keys, one group per unit; Staff has none", () => {
    const unit = { gross_sales_fils: "fils", completed_bookings: "count", other: "count" } as const;
    const report = answer("sales", { series: { bucket: "day", keys: ["gross_sales_fils", "completed_bookings", "other"], points: [{ start: "2026-10-01", end: "2026-10-01", values: {} }] } });
    expect(chartGroups("sales", report.data.series, unit)).toEqual([
      { unit: "fils", keys: ["gross_sales_fils"] },
      { unit: "count", keys: ["completed_bookings"] },
    ]);
    expect(chartGroups("staff", report.data.series, unit)).toEqual([]);
  });

  it("gives every series a different colour, dash and marker pattern", () => {
    const a = seriesStyle(0);
    const b = seriesStyle(1);
    expect(a.color).not.toBe(b.color);
    expect(a.dash).not.toBe(b.dash);
    expect(a.marker).not.toBe(b.marker);
  });
});

describe("cards", () => {
  it("leaves out forbidden and not visible figures", () => {
    const defs = definitions().domains[0].kpis.map((k) => (k.key === "completed_bookings" ? { ...k, visible: false } : k));
    const kpis = [kpi("gross_sales_fils", "fils", 1), kpi("completed_bookings", "count", 2), kpi("x", "count", null, { null_reason: "forbidden" })];
    expect(drawnKpis(kpis, defs).map((k) => k.key)).toEqual(["gross_sales_fils"]);
  });

  it("names the state of a missing figure; a retention without eligible customers is too early", () => {
    expect(cardState(kpi("a", "count", 0))).toBe("value");
    expect(cardState(kpi("a", "count", null, { null_reason: "not_recorded" }))).toBe("not_recorded");
    expect(cardState(kpi("a", "count", null, { null_reason: "not_applicable" }))).toBe("not_applicable");
    expect(cardState(kpi("a", "count", null, { null_reason: "no_data" }))).toBe("no_data");
    expect(cardState(kpi("retention_30_percent", "percent", null, { null_reason: "no_data", parts: { numerator: 0, denominator: 0 } }))).toBe("too_early");
    expect(cardState(kpi("a", "percent", null, { null_reason: "no_data", parts: { numerator: 0, denominator: 0 } }))).toBe("no_data");
  });

  it("caps the bar, not the number", () => {
    expect(barFill(112.5)).toBe(100);
    expect(barFill(-3)).toBe(0);
  });

  it("is empty only when nothing in the report was counted", () => {
    const nothing = { series: { bucket: "day" as const, keys: ["a"], points: [{ start: "2026-10-01", end: "2026-10-01", values: { a: 0 } }] }, breakdowns: {} };
    const zeros = [kpi("a", "count", 0), kpi("b", "count", null, { parts: { numerator: 0, denominator: 0 } })];
    expect(isEmptyReport(zeros, nothing)).toBe(true);
    expect(isEmptyReport(zeros, { series: null, breakdowns: {} })).toBe(true);
    expect(isEmptyReport([], nothing)).toBe(false);
    expect(isEmptyReport([kpi("a", "count", 0, { previous: 4 })], nothing)).toBe(false);
    // A figure in the series or in a table is something that happened, even when every card is zero.
    expect(isEmptyReport(zeros, { ...nothing, series: { ...nothing.series, points: [{ start: "2026-10-01", end: "2026-10-01", values: { a: 3 } }] } })).toBe(false);
    const table = breakdown("by_zone", [{ key: "a", en: "A", ar: "أ", unit: "count" }], [{ key: 1, en: "Marina", ar: "المرسى", values: { a: 3 } }], null);
    expect(isEmptyReport(zeros, { series: null, breakdowns: { by_zone: table } } as unknown as Parameters<typeof isEmptyReport>[1])).toBe(false);
  });

  it("does not call a good Quality month empty: no complaint in 200 visits, no answer to 40 requests", () => {
    const quality = [
      kpi("average_rating_x100", "x100", null, { null_reason: "no_data" }),
      kpi("complaints", "count", 0),
      kpi("complaint_rate_percent", "percent", 0, { parts: { numerator: 0, denominator: 200 } }),
      kpi("response_rate_percent", "percent", 0, { parts: { numerator: 0, denominator: 40 } }),
    ];
    expect(isEmptyReport(quality, { series: null, breakdowns: {} })).toBe(false);
  });

  it("sees an answer that withholds a figure the definitions still offer", () => {
    const withheld = answer("sales", { kpis: [kpi("gross_sales_fils", "fils", null, { null_reason: "forbidden" })] }).data;
    expect(withholdsShownFigure(withheld, definitions())).toBe(true);
    const defs = definitions();
    defs.domains[0].kpis[0] = { ...defs.domains[0].kpis[0], visible: false };
    expect(withholdsShownFigure(withheld, defs)).toBe(false);
    expect(withholdsShownFigure(answer("sales").data, definitions())).toBe(false);
    expect(withholdsShownFigure(undefined, definitions())).toBe(false);
  });
});

describe("tables", () => {
  const model = breakdownModel(
    breakdown("by_zone", [{ key: "slot_7", en: "09:00", ar: "٩", unit: "percent" }, { key: "average", en: "Average", ar: "المتوسط", unit: "percent" }], [
      { key: 1, en: "Marina", ar: "المرسى", values: { slot_7: 50, average: 50 } },
      { key: 2, en: "Palm", ar: "النخلة", values: { slot_7: null, average: 80 } },
      { key: 3, en: "Deira", ar: "ديرة", values: { slot_7: 10, average: 10 } },
    ], null),
    "en",
  );

  it("takes its columns from the answer and shows no total when the API sent none", () => {
    expect(model.columns.map((c) => c.key)).toEqual(["slot_7", "average"]);
    expect(model.total).toBeNull();
  });

  it("sorts by column with missing figures last either way, and keeps the API order without a sort", () => {
    const names = (rows: TableRow[]) => rows.map((r) => r.label);
    expect(names(sortRows(model.rows, null, "en"))).toEqual(["Marina", "Palm", "Deira"]);
    expect(names(sortRows(model.rows, { column: "slot_7", direction: "asc" }, "en"))).toEqual(["Deira", "Marina", "Palm"]);
    expect(names(sortRows(model.rows, { column: "slot_7", direction: "desc" }, "en"))).toEqual(["Marina", "Deira", "Palm"]);
    expect(nextSort(null, "a")).toEqual({ column: "a", direction: "asc" });
    expect(nextSort({ column: "a", direction: "desc" }, "a")).toBeNull();
  });
});

describe("print blocks", () => {
  const columns = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `c${i}`, label: `C${i}`, unit: "count" as const }));

  it.each([
    [1, [1]],
    [PRINT_COLUMNS, [PRINT_COLUMNS]],
    [PRINT_COLUMNS + 1, [4, 4]],
    [17, [6, 6, 5]],
    [24, [6, 6, 6, 6]],
  ])("prints %i columns in blocks of %j, each column once and in order", (n, sizes) => {
    const blocks = printBlocks(columns(n));
    expect(blocks.map((b) => b.length)).toEqual(sizes);
    expect(blocks.flat()).toEqual(columns(n));
  });

  it("has no block for a table without columns", () => {
    expect(printBlocks([])).toEqual([]);
  });
});

describe("date ranges", () => {
  it("folds days in a row into one range and keeps a gap, whatever the order or a date given twice", () => {
    expect(dateRanges(["2026-10-02", "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-05"])).toEqual([
      { from: "2026-10-01", to: "2026-10-03" },
      { from: "2026-10-05", to: "2026-10-05" },
    ]);
    expect(dateRanges([])).toEqual([]);
  });

  it("runs over the ends of months and years", () => {
    expect(dateRanges(["2025-12-31", "2026-01-01", "2028-02-28", "2028-02-29", "2028-03-01"])).toEqual([
      { from: "2025-12-31", to: "2026-01-01" },
      { from: "2028-02-28", to: "2028-03-01" },
    ]);
  });
});

describe("notes", () => {
  it("tells the same code apart by its dates, never by the code", () => {
    const report = answer("sales", {
      notes: [
        { code: "live_dates", params: { dates: ["2026-10-22"] } },
        { code: "live_dates", params: { dates: ["2026-09-20"] } },
      ],
    });
    expect(noteViews(report.data).map((v) => v.scope)).toEqual(["period", "comparison"]);
  });
});

describe("export and answers", () => {
  it("uses kpi_<domain>, the answer's period and filters and the chosen group", () => {
    const report = answer("quality", { filters: { zone_id: 3, service_id: null, channel: null, worker_id: null, driver_id: null } });
    expect(reportExportKey("quality")).toBe("kpi_quality");
    expect(reportExportFilters(report.data, "by_zone")).toEqual({ from: "2026-10-01", to: "2026-10-23", zone_id: 3, group: "by_zone" });
    expect(exportGroups({ groups: ["series", "by_zone"], default_group: "by_zone" })).toEqual(["by_zone", "series"]);
  });

  it("finds the domain in an answer's own key (the figures kept on screen depend on it)", () => {
    expect(domainOfKey(reportKeys.report("quality", { zone_id: 3 }))).toBe("quality");
    expect(reportKeys.report("quality", {}).slice(0, reportKeys.answers().length)).toEqual(reportKeys.answers());
  });

  it("keeps the newer answer when an older one arrives late", () => {
    const newer = answer("sales", {}, { generated_at: "2026-10-23T16:00:00+00:00" });
    const older = answer("sales", {}, { generated_at: "2026-10-23T15:00:00+00:00" });
    expect(newerAnswer(newer, older)).toBe(newer);
    expect(newerAnswer(older, newer)).toBe(newer);
  });
});
