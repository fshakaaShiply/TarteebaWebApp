import { describe, expect, it } from "vitest";
import { answer, breakdown, definitions, kpi } from "@/test/reportFixtures";
import { exportGroups, reportExportFilters, reportExportKey } from "./export";
import { barFill, cardState, drawnKpis, isEmptyReport } from "./cards";
import { chartGroups, readableDomains, resolveTab } from "./domains";
import { newerAnswer } from "./hooks";
import { effectivePeriod, matchingPreset, periodProblem, presetRange } from "./period";
import { noteViews } from "./notes";
import { breakdownModel, nextSort, sortRows, type TableRow } from "./table";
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

  it("caps the bar, not the number, and treats all-zero as empty", () => {
    expect(barFill(112.5)).toBe(100);
    expect(barFill(-3)).toBe(0);
    expect(isEmptyReport([kpi("a", "count", 0), kpi("b", "count", null)])).toBe(true);
    expect(isEmptyReport([kpi("a", "count", 0, { previous: 4 })])).toBe(false);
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

  it("keeps the newer answer when an older one arrives late", () => {
    const newer = answer("sales", {}, { generated_at: "2026-10-23T16:00:00+00:00" });
    const older = answer("sales", {}, { generated_at: "2026-10-23T15:00:00+00:00" });
    expect(newerAnswer(newer, older)).toBe(newer);
    expect(newerAnswer(older, newer)).toBe(newer);
  });
});
