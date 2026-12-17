import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import type { ReportDomain, ReportResponse } from "@/lib/admin/reports/types";
import { expectNoAxeViolations } from "@/test/axe";
import { renderWithProviders } from "@/test/render";
import { answer, breakdown, definitions, kpi } from "@/test/reportFixtures";
import { ReportsScreen } from "./ReportsScreen";

const url = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    get: () => params,
    set(next: string) {
      params = new URLSearchParams(next.split("?")[1] ?? "");
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/admin/reports",
    useSearchParams: () => useSyncExternalStore(url.subscribe, url.get, url.get),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  };
});

const api = { fetchReport: vi.fn(), fetchReportDefinitions: vi.fn(), createExport: vi.fn() };
vi.mock("@/lib/admin/reports/endpoints", () => ({
  fetchReport: (...a: unknown[]) => api.fetchReport(...a),
  fetchReportDefinitions: (...a: unknown[]) => api.fetchReportDefinitions(...a),
}));
vi.mock("@/lib/admin/finance/endpoints", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/finance/endpoints")>()),
  createExport: (...a: unknown[]) => api.createExport(...a),
}));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()),
  fetchZoneOptions: async () => [{ id: 3, code: "marina", name: { en: "Marina", ar: "المرسى" }, is_active: true }],
  fetchServiceOptions: async () => [],
  fetchAllWorkers: async () => [{ id: 7, display_name: "Worker #7", employment_status: "active" }],
  fetchDriverOptions: async () => [{ id: 9, name: "Driver #9", status: "active", is_active: true }],
}));
// recharts has its own tests (reportChart.test.tsx); here the chart is a stand-in that reports in when it is "drawn".
vi.mock("./_components/ReportChartLazy", () => ({
  ReportChartLazy: ({ unit, onDrawn }: { unit: string; onDrawn?: () => void }) => {
    useEffect(() => onDrawn?.(), [onDrawn]);
    return <div data-chart-unit={unit} />;
  },
}));

const ALL = ["reports.view.operations", "reports.view.finance", "reports.view.staff", "workers.view", "bookings.view"];
const consoleError = vi.spyOn(console, "error");
let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchReportDefinitions.mockResolvedValue(definitions());
  api.fetchReport.mockImplementation(async (domain: ReportDomain) => answer(domain));
  consoleError.mockClear();
  replaceState = vi.spyOn(window.history, "replaceState").mockImplementation((_d, _u, next) => url.set(String(next)));
});
afterEach(() => {
  replaceState.mockRestore();
  url.set("/");
  expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/MISSING_MESSAGE/);
});

const tabs = () => within(screen.getByRole("tablist")).getAllByRole("tab").map((t) => t.textContent);
const render = (permissions = ALL, over: Parameters<typeof renderWithProviders>[1] = {}) => renderWithProviders(<ReportsScreen />, { permissions, ...over });
const lastQuery = () => api.fetchReport.mock.lastCall![1];

describe("A12 reports: tabs and filters", () => {
  it("shows only the readable domains, in the design's order, and sends an unreadable tab to the first", async () => {
    api.fetchReportDefinitions.mockResolvedValue(definitions({ sales: { readable: false }, staff: { readable: false } }));
    url.set("/admin/reports?tab=sales");
    render();
    expect(await screen.findByRole("tab", { name: "Occupancy" })).toHaveAttribute("aria-selected", "true");
    expect(tabs()).toEqual(["Occupancy", "Customers", "Quality", "Punctuality", "Transport", "Subscriptions"]);
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalled());
    expect(api.fetchReport.mock.calls[0][0]).toBe("occupancy");
  });

  it("keeps the tab in the URL and shows only the filters the domain takes", async () => {
    const user = userEvent.setup();
    render();
    await screen.findByRole("tab", { name: "Sales" });
    expect(screen.getByLabelText("Zone")).toBeInTheDocument();
    expect(screen.getByLabelText("Channel")).toBeInTheDocument();
    expect(screen.queryByLabelText("Cleaner")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Driver")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Transport" }));
    expect(url.get().get("tab")).toBe("transport");
    expect(await screen.findByLabelText("Driver")).toBeInTheDocument();
    expect(screen.queryByLabelText("Channel")).not.toBeInTheDocument();
  });

  it("drops a filter the next tab does not take from the request, but keeps it in the URL for the way back", async () => {
    const user = userEvent.setup();
    url.set("/admin/reports?tab=sales&channel=web&zone_id=3");
    render();
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledWith("sales", { channel: "web", zone_id: 3 }, expect.anything()));
    await user.click(screen.getByRole("tab", { name: "Occupancy" }));
    await waitFor(() => expect(api.fetchReport.mock.lastCall![0]).toBe("occupancy"));
    expect(lastQuery()).toEqual({ zone_id: 3 });
    expect(url.get().get("channel")).toBe("web");
    await user.click(screen.getByRole("tab", { name: "Sales" }));
    // Sales is still cached (five minutes): no new call, and the filter is back in its field.
    expect(screen.getByLabelText("Channel")).toHaveValue("web");
    expect(url.get().get("zone_id")).toBe("3");
  });

  it("does not offer or send a filter whose list the person cannot read", async () => {
    url.set("/admin/reports?tab=occupancy&worker_id=7");
    render(["reports.view.operations"]);
    await screen.findByRole("tab", { name: "Occupancy" });
    expect(screen.queryByLabelText("Cleaner")).not.toBeInTheDocument();
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalled());
    expect(lastQuery().worker_id).toBeUndefined();
  });

  it("sends a chosen filter and writes it to the URL", async () => {
    const user = userEvent.setup();
    url.set("/admin/reports?tab=transport");
    render();
    const driver = await screen.findByLabelText("Driver");
    await screen.findByRole("option", { name: /Driver #9/ });
    await user.selectOptions(driver, "9");
    expect(url.get().get("driver_id")).toBe("9");
    await waitFor(() => expect(lastQuery()).toEqual({ driver_id: 9 }));
  });
});

describe("A12 reports: period", () => {
  it("does not ask for a period the API would refuse, and says why at the field", async () => {
    url.set("/admin/reports?from=2026-10-10&to=2026-10-01");
    render();
    expect(await screen.findByText("The end date is before the start date.")).toBeInTheDocument();
    expect(api.fetchReport).not.toHaveBeenCalled();
  });

  it("refuses a future day, except for Occupancy up to 60 days ahead", async () => {
    url.set("/admin/reports?tab=sales&to=2026-10-30");
    const { unmount } = render();
    expect(await screen.findByText("The end date can't be in the future.")).toBeInTheDocument();
    unmount();
    url.set("/admin/reports?tab=occupancy&to=2026-10-30");
    render();
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledWith("occupancy", { to: "2026-10-30" }, expect.anything()));
  });

  it("asks once the date field stops changing, not for each digit of a typed year", async () => {
    render();
    const from = await screen.findByLabelText("From");
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledTimes(1));
    for (const v of ["0002-10-01", "0020-10-01", "0202-10-01", "2026-10-05"]) fireEvent.change(from, { target: { value: v } });
    await waitFor(() => expect(lastQuery()).toEqual({ from: "2026-10-05" }));
    expect(api.fetchReport.mock.calls.filter((c) => c[1].from && c[1].from < "2026-01-01")).toHaveLength(0);
  });
});

describe("A12 reports: the answer", () => {
  it("draws the cards from the answer with the API's labels, and leaves out forbidden and not visible figures", async () => {
    const defs = definitions();
    defs.domains[0].kpis[1] = { ...defs.domains[0].kpis[1], visible: false };
    api.fetchReportDefinitions.mockResolvedValue(defs);
    api.fetchReport.mockResolvedValue(
      answer("sales", { kpis: [kpi("gross_sales_fils", "fils", 482400, { previous: 400000, change: 20.6, change_kind: "percent" }), kpi("completed_bookings", "count", 5), kpi("secret", "count", null, { null_reason: "forbidden" })] }),
    );
    const { container } = render();
    expect(await screen.findByText("AED 4,824.00")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Gross sales" })).toBeInTheDocument();
    expect(screen.getByText("+20.6%")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Completed bookings" })).not.toBeInTheDocument();
    expect(container.querySelector('[data-kpi="secret"]')).toBeNull();
  });

  it("shows the labels in Arabic from the API, and Latin digits", async () => {
    render(ALL, { locale: "ar" });
    expect(await screen.findByRole("heading", { name: "إجمالي المبيعات" })).toBeInTheDocument();
    expect(screen.getByText("4,824.00 د.إ")).toBeInTheDocument();
  });

  it("is marked ready once the data and the charts are drawn", async () => {
    const { container } = render();
    expect(container.querySelector("[data-ready=true]")).toBeNull();
    await waitFor(() => expect(container.querySelector("[data-ready=true]")).not.toBeNull());
    expect(container.querySelector("[data-chart-unit]")).not.toBeNull();
  });

  it("has no chart for Staff, and no total row when the API sent none", async () => {
    url.set("/admin/reports?tab=staff");
    api.fetchReport.mockResolvedValue(
      answer("staff", {
        series: null,
        breakdowns: { by_worker: breakdown("by_worker", [{ key: "visits", en: "Visits", ar: "الزيارات", unit: "count" }], [{ key: 7, en: "Worker #7", ar: "عاملة 7", values: { visits: 4 } }], null) },
      }),
    );
    const { container } = render();
    expect(await screen.findByText("Worker #7")).toBeInTheDocument();
    expect(container.querySelector("[data-chart-unit]")).toBeNull();
    expect(screen.queryByText("Total")).not.toBeInTheDocument();
    await waitFor(() => expect(container.querySelector("[data-ready=true]")).not.toBeNull());
  });

  it("says there is no data when nothing happened, keeping the filters", async () => {
    api.fetchReport.mockResolvedValue(answer("sales", { kpis: [kpi("gross_sales_fils", "fils", 0), kpi("completed_bookings", "count", 0)] }));
    const { container } = render();
    expect(await screen.findByText("No data in this period")).toBeInTheDocument();
    expect(screen.getByLabelText("Zone")).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector("[data-ready=true]")).not.toBeNull());
  });

  it("shows the aggregates note to system administrators only", async () => {
    const withAggregates = answer("sales", {}, { aggregates: { sales: { built_through: "2026-10-22", last_check: null } } });
    api.fetchReport.mockResolvedValue(withAggregates);
    const { unmount } = render(ALL, { me: { roles: ["system_admin"] } });
    expect(await screen.findByText("Stored figures")).toBeInTheDocument();
    unmount();
    render(ALL, { me: { roles: ["accountant"] } });
    await screen.findByRole("heading", { name: "Gross sales" });
    expect(screen.queryByText("Stored figures")).not.toBeInTheDocument();
  });

  it("states when the answer was made, and a refresh asks again", async () => {
    const user = userEvent.setup();
    render();
    expect(await screen.findByText(/Made 23 Oct 2026|Made .*2026/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledTimes(2));
  });

  it("keeps the old numbers visible, marked as being renewed, while a slow answer is on its way", async () => {
    const user = userEvent.setup();
    render();
    await screen.findByText("AED 4,824.00");
    let finish!: (v: ReportResponse) => void;
    api.fetchReport.mockReturnValueOnce(new Promise<ReportResponse>((r) => (finish = r)));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Updating the figures…")).toBeInTheDocument();
    expect(screen.getByText("AED 4,824.00")).toBeInTheDocument();
    finish(answer("sales", { kpis: [kpi("gross_sales_fils", "fils", 999900), kpi("completed_bookings", "count", 1)] }, { generated_at: "2026-10-23T16:00:30+00:00" }));
    expect(await screen.findByText("AED 9,999.00")).toBeInTheDocument();
    expect(screen.queryByText("Updating the figures…")).not.toBeInTheDocument();
  });

  it("does not let an older answer overwrite a newer one", async () => {
    const user = userEvent.setup();
    api.fetchReport.mockResolvedValueOnce(answer("sales", { kpis: [kpi("gross_sales_fils", "fils", 200000)] }, { generated_at: "2026-10-23T16:00:00+00:00" }));
    render();
    await screen.findByText("AED 2,000.00");
    api.fetchReport.mockResolvedValueOnce(answer("sales", { kpis: [kpi("gross_sales_fils", "fils", 100000)] }, { generated_at: "2026-10-23T15:00:00+00:00" }));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.fetchReport).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("Updating the figures…")).not.toBeInTheDocument());
    expect(screen.getByText("AED 2,000.00")).toBeInTheDocument();
    expect(screen.queryByText("AED 1,000.00")).not.toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    render();
    await screen.findByText("AED 4,824.00");
    await expectNoAxeViolations("A12 reports");
  });
});

describe("A12 reports: errors", () => {
  it("shows an error with a retry", async () => {
    const user = userEvent.setup();
    api.fetchReport.mockRejectedValueOnce(new AdminApiError(500, { code: "SERVER_ERROR", message: "", details: {} }));
    render();
    expect(await screen.findByText("The report couldn't be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("AED 4,824.00")).toBeInTheDocument();
  });

  it("shows the API's own sentence under the filters for a 422", async () => {
    api.fetchReport.mockRejectedValue(new AdminApiError(422, { code: "VALIDATION_FAILED", message: "", details: { fields: { zone_id: ["Zone 3 does not exist."] } } }));
    render();
    expect(await screen.findByText("The report can't be shown for these filters")).toBeInTheDocument();
    expect(screen.getByText("Zone 3 does not exist.")).toBeInTheDocument();
    expect(screen.getByLabelText("Zone")).toBeInTheDocument();
  });

  it("says when to try again for a 429", async () => {
    api.fetchReport.mockRejectedValue(new AdminApiError(429, { code: "RATE_LIMITED", message: "", details: { retry_after_seconds: 30 } }));
    render();
    expect(await screen.findByText(/30 seconds/)).toBeInTheDocument();
  });

  it("reads the definitions again on a 403 while open, and the lost tab goes", async () => {
    api.fetchReportDefinitions.mockResolvedValueOnce(definitions()).mockResolvedValue(definitions({ sales: { readable: false } }));
    api.fetchReport.mockRejectedValueOnce(new AdminApiError(403, { code: "FORBIDDEN", message: "", details: { required_any: ["reports.view.finance"] } }));
    api.fetchReport.mockImplementation(async (domain: ReportDomain) => answer(domain));
    render();
    await waitFor(() => expect(api.fetchReportDefinitions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument());
    expect(await screen.findByRole("tab", { name: "Occupancy", selected: true })).toBeInTheDocument();
  });

  it("shows the definitions' own error with a retry", async () => {
    api.fetchReportDefinitions.mockRejectedValueOnce(new AdminApiError(500, { code: "SERVER_ERROR", message: "", details: {} }));
    render();
    expect(await screen.findByText("The report couldn't be loaded")).toBeInTheDocument();
  });

  it("is a permission-denied page when no domain is readable", async () => {
    api.fetchReportDefinitions.mockResolvedValue(definitions({ sales: { readable: false }, occupancy: { readable: false }, customers: { readable: false }, quality: { readable: false }, punctuality: { readable: false }, staff: { readable: false }, transport: { readable: false }, subscriptions: { readable: false } }));
    render();
    expect(await screen.findByText(/don't have access/i)).toBeInTheDocument();
  });
});

describe("A12 reports: export", () => {
  it("shows the export button only with reports.export, and sends the page's filters and the chosen group", async () => {
    const user = userEvent.setup();
    api.createExport.mockResolvedValue({ id: 1, status: "queued" });
    // The API echoes the filters it applied (`filters` of the answer); the export is made from that echo.
    api.fetchReport.mockImplementation(async (domain: ReportDomain, query: { zone_id?: number }) =>
      answer(domain, { filters: { zone_id: query.zone_id ?? null, service_id: null, channel: null, worker_id: null, driver_id: null } }),
    );
    url.set("/admin/reports?tab=sales&zone_id=3");
    const { unmount } = render();
    await screen.findByText("AED 4,824.00");
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    unmount();

    render([...ALL, "reports.export"]);
    await screen.findByText("AED 4,824.00");
    await user.selectOptions(screen.getByLabelText("Export the table"), "by_zone");
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(await screen.findByRole("button", { name: /Excel/ }));
    await waitFor(() => expect(api.createExport).toHaveBeenCalled());
    expect(api.createExport).toHaveBeenCalledWith({ report: "kpi_sales", format: "xlsx", filters: { from: "2026-10-01", to: "2026-10-23", zone_id: 3, group: "by_zone" } });
  });
});

describe("A12 reports: print", () => {
  it("has a print header with the period, the filters and the time, and hides the controls in print", async () => {
    const { container } = render();
    await screen.findByText("AED 4,824.00");
    const header = container.querySelector("[data-print-header]")!;
    expect(header).toHaveTextContent("Sales report");
    expect(header).toHaveTextContent("Generated");
    expect(header).toHaveTextContent("Definitions version 2026-10-01");
    expect(screen.getByRole("tablist")).toHaveClass("print:hidden");
    expect(screen.getByRole("button", { name: "Refresh" })).toHaveClass("print:hidden");
  });
});
