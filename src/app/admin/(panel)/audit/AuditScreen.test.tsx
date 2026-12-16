import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import { customerRow, detail, options, page, settingRow } from "@/test/auditFixtures";
import { renderWithProviders } from "@/test/render";
import { AuditScreen } from "./AuditScreen";

const url = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    get: () => params,
    set(next: string) {
      params = new URLSearchParams(next);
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
    usePathname: () => "/admin/audit",
    useSearchParams: () => useSyncExternalStore(url.subscribe, url.get, url.get),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  };
});

const api = vi.hoisted(() => ({ fetchAuditLogs: vi.fn(), fetchAuditLog: vi.fn(), fetchAuditFilterOptions: vi.fn() }));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

const exportApi = vi.hoisted(() => ({ createExport: vi.fn(), fetchExport: vi.fn(), fetchExportUrl: vi.fn() }));
vi.mock("@/lib/admin/finance/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/finance/endpoints")>()), ...exportApi }));

const AUDITOR = ["audit.view"];
const EXPORTER = ["audit.view", "reports.export"];
const lastQuery = () => api.fetchAuditLogs.mock.calls.at(-1)![0] as Record<string, unknown>;
const apiError = (status: number, code: string, message = "x", details: Record<string, unknown> = {}) => new AdminApiError(status, { code, message, details });

beforeEach(() => {
  url.set("");
  Object.values(api).forEach((fn) => fn.mockReset());
  Object.values(exportApi).forEach((fn) => fn.mockReset());
  vi.spyOn(window.history, "replaceState").mockImplementation((_state, _unused, target) => url.set(String(target ?? "").split("?")[1] ?? ""));
  api.fetchAuditLogs.mockResolvedValue(page([settingRow, customerRow]));
  api.fetchAuditLog.mockResolvedValue(detail);
  api.fetchAuditFilterOptions.mockResolvedValue(options);
});

describe("A13 audit log list", () => {
  it("shows each entry with the API's labels, links to the person and the record, and the window the API chose", async () => {
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByRole("button", { name: /Details of Setting changed/ })).toBeInTheDocument();
    const row = screen.getByRole("button", { name: /Details of Setting changed/ }).closest("tr")!;
    expect(within(row).getByRole("link", { name: "Dima" })).toHaveAttribute("href", "/admin/users?user=4");
    expect(within(row).getByRole("link", { name: "Staff sign-out after inactivity (minutes)" })).toHaveAttribute("href", "/admin/settings");
    expect(within(row).getByText("Value 30")).toBeInTheDocument();
    expect(within(row).getByText("Value 20 · Reason: Asked by management")).toBeInTheDocument();
    // An erased customer: the reference only, no link; a system actor without one.
    const erased = screen.getByRole("button", { name: /Details of Customer blocked/ }).closest("tr")!;
    expect(within(erased).getByText("C-000123, erased")).toBeInTheDocument();
    expect(within(erased).queryByRole("link", { name: "C-000123, erased" })).toBeNull();
    expect(within(erased).getByText("System")).toBeInTheDocument();
    expect(screen.getByText(/Showing .*2026.* to .*2026/)).toBeInTheDocument();
    expect(lastQuery()).toEqual({ page: 1, per_page: 25 });
  });

  it("is denied without audit.view and reads nothing", () => {
    renderWithProviders(<AuditScreen />, { permissions: ["users.manage"] });
    expect(screen.getByText(/permission|access/i)).toBeInTheDocument();
    expect(api.fetchAuditLogs).not.toHaveBeenCalled();
  });

  it("reads the filters from the URL, every record type the API lists, staff_user too (the security alerts link there)", async () => {
    url.set("subject_type=staff_user&subject_id=7&from=2026-10-01&to=2026-10-20&group=security&action=round.planned&action=setting.updated&request_id=01JDK3REQ&actor_type=staff&actor_id=4&page=2");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await waitFor(() => expect(api.fetchAuditLogs).toHaveBeenCalled());
    expect(lastQuery()).toEqual({
      page: 2,
      per_page: 25,
      from: "2026-10-01",
      to: "2026-10-20",
      actor_type: "staff",
      actor_id: "4",
      group: "security",
      subject_type: "staff_user",
      subject_id: "7",
      request_id: "01JDK3REQ",
      "action[]": ["round.planned", "setting.updated"],
    });
    expect(await screen.findByLabelText("Record type")).toHaveValue("staff_user");
    expect(screen.getByLabelText("Record")).toHaveValue("7");
    expect(screen.getByLabelText("Person")).toHaveValue("4");
    expect(screen.getByLabelText("Action")).toHaveDisplayValue("2 actions selected");
  });

  it("writes a changed filter to the URL and reads again from page 1", async () => {
    const user = userEvent.setup();
    url.set("page=3");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await within(await screen.findByLabelText("Person")).findByRole("option", { name: "Omar" });
    await user.selectOptions(screen.getByLabelText("Person"), "Omar");
    expect(url.get().toString()).toBe("actor_type=staff&actor_id=5");
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, actor_type: "staff", actor_id: "5" }));
  });

  it("turns the Security log chip into the security group, and off again", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const chip = await screen.findByRole("button", { name: "Security log" });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    await user.click(chip);
    expect(url.get().get("group")).toBe("security");
    await waitFor(() => expect(lastQuery()).toMatchObject({ group: "security" }));
    expect(screen.getByRole("button", { name: "Security log" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Security log" }));
    expect(url.get().has("group")).toBe(false);
  });

  it("offers the virtual actions of P6-X36 in the action list, grouped, and sends the chosen code", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const select = await screen.findByLabelText("Action");
    await waitFor(() => expect(within(select).getByRole("option", { name: "Cancellation request declined" })).toBeInTheDocument());
    const bookings = within(select).getByRole("group", { name: "Bookings" });
    expect(within(bookings).getAllByRole("option").map((o) => o.textContent)).toEqual(["Booking cancelled", "Cancellation request declined"]);
    await user.selectOptions(select, "Cancellation request declined");
    expect(url.get().getAll("action")).toEqual(["booking.cancel_review_declined"]);
    await waitFor(() => expect(lastQuery()["action[]"]).toEqual(["booking.cancel_review_declined"]));
  });

  it("searches after a pause, and says when the text is too short to send", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const box = await screen.findByRole("searchbox", { name: "Search the log" });
    await user.type(box, "d");
    expect(screen.getByText("Type at least 2 characters to search.")).toBeInTheDocument();
    await user.type(box, "ima");
    await waitFor(() => expect(lastQuery()).toMatchObject({ q: "dima" }));
    expect(url.get().get("q")).toBe("dima");
    expect(api.fetchAuditLogs.mock.calls.every(([q]) => (q as Record<string, unknown>).q !== "d")).toBe(true);
  });

  it("limits the date pickers to 31 days for a text search with no record or request, and lifts it with one", async () => {
    url.set("q=dima&from=2026-10-01");
    const { unmount } = renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const to = await screen.findByLabelText("To date");
    expect(to).toHaveAttribute("min", "2026-10-01");
    expect(to).toHaveAttribute("max", "2026-10-31");
    expect(screen.getByText("A text search covers at most 31 days. Choose a shorter period, or search by a reference.")).toBeInTheDocument();
    unmount();

    url.set("q=dima&from=2026-10-01&subject_type=booking&subject_id=41");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByLabelText("To date")).toHaveAttribute("max", "2027-10-01");
    expect(screen.queryByText(/A text search covers at most/)).toBeNull();
  });

  it("does not limit a reference search", async () => {
    url.set("q=TRB-AB12CD&from=2026-01-01");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByLabelText("To date")).toHaveAttribute("max", "2027-01-01");
  });

  it("shows the API's own sentence for AUDIT_PERIOD_TOO_LONG in place of the table", async () => {
    url.set("q=dima&from=2026-01-01&to=2026-06-01");
    api.fetchAuditLogs.mockRejectedValue(apiError(422, "AUDIT_PERIOD_TOO_LONG", "A text search covers at most 31 days. Choose a shorter period, or search by a reference.", { max_days: 31 }));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const notice = await screen.findByText("This period is too long");
    expect(notice.closest("[role=status]")).toHaveTextContent("A text search covers at most 31 days. Choose a shorter period, or search by a reference.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("uses its own sentence when the 422 carries none", async () => {
    url.set("from=2025-01-01&to=2026-06-01");
    api.fetchAuditLogs.mockRejectedValue(apiError(422, "AUDIT_PERIOD_TOO_LONG", "AUDIT_PERIOD_TOO_LONG", { max_days: 366 }));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByText("The log period cannot be longer than 366 days.")).toBeInTheDocument();
  });

  it("says nothing matches, and offers a reset when filters are set", async () => {
    url.set("group=security");
    api.fetchAuditLogs.mockResolvedValue(page([]));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByText("No matching entries")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
  });

  it("says no log has this reference when the API resolved a reference to nothing", async () => {
    url.set("q=TRB-NOPE00");
    api.fetchAuditLogs.mockResolvedValue(page([], { from: null, to: null, resolved: { q_kind: "reference", subject: null } }));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByText("No log for this reference")).toBeInTheDocument();
    expect(screen.getByText("Showing the whole history")).toBeInTheDocument();
  });

  it("names the record a reference search resolved to", async () => {
    url.set("q=TRB-AB12CD");
    api.fetchAuditLogs.mockResolvedValue(
      page([settingRow], { from: null, to: null, resolved: { q_kind: "reference", subject: { type: "booking", id: "41", label: "TRB-AB12CD", link: { list: "booking", path: "/api/v1/admin/bookings/41", params: {} } } } }),
    );
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const notice = await screen.findByText(/Showing the history of TRB-AB12CD/);
    expect(within(notice.closest("[role=status]") as HTMLElement).getByRole("link", { name: "TRB-AB12CD" })).toHaveAttribute("href", "/admin/bookings/41");
  });

  it("shows an error with a retry, and reads again on retry", async () => {
    const user = userEvent.setup();
    api.fetchAuditLogs.mockRejectedValueOnce(apiError(500, "SERVER_ERROR", "boom"));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Details of Setting changed/ })).toBeInTheDocument();
  });

  it("shows permission denied when the API answers 403", async () => {
    api.fetchAuditLogs.mockRejectedValue(apiError(403, "FORBIDDEN", "no"));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("marks the data region ready once the first answer is shown (performance §3.11)", async () => {
    const { container } = renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(container.querySelector("[data-ready=true]")).toBeNull();
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    expect(container.querySelector("[data-ready=true]")).not.toBeNull();
  });

  it("keeps working when the filter choices fail to load, and offers to try again", async () => {
    api.fetchAuditFilterOptions.mockRejectedValue(apiError(500, "SERVER_ERROR", "boom"));
    url.set("subject_type=booking");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect(await screen.findByText("The filter choices could not be loaded.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Details of Setting changed/ })).toBeInTheDocument();
    // A record type from the URL stays visible and selectable as its key.
    expect(screen.getByLabelText("Record type")).toHaveValue("booking");
  });

  it("shows a person or actor type from a link as a removable chip", async () => {
    const user = userEvent.setup();
    url.set("actor_type=customer&actor_id=C-000123");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const chips = await screen.findByRole("list", { name: "Filters set by a link" });
    expect(within(chips).getByText("Actor type: customer")).toBeInTheDocument();
    expect(within(chips).getByText("Person: C-000123")).toBeInTheDocument();
    await user.click(within(chips).getByRole("button", { name: /Remove this filter: Actor type/ }));
    expect(url.get().toString()).toBe("");
  });
});

describe("A13 entry drawer from the list", () => {
  it("opens an entry, reads it by id and shows its differences", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await user.click(await screen.findByRole("button", { name: /Details of Setting changed/ }));
    expect(api.fetchAuditLog).toHaveBeenCalledWith(9812);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Price")).toBeInTheDocument();
    expect(within(drawer).getByText("AED 250.50")).toBeInTheDocument();
  });

  it("jumps to the other entries of the same request, dropping every other filter", async () => {
    const user = userEvent.setup();
    url.set("group=security&q=dima");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await user.click(await screen.findByRole("button", { name: /Details of Setting changed/ }));
    await user.click(await screen.findByRole("button", { name: "Show the entries of this request" }));
    expect(url.get().toString()).toBe("request_id=01JDK3REQ");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(lastQuery()).toEqual({ page: 1, per_page: 25, request_id: "01JDK3REQ" }));
  });
});

describe("A13 export", () => {
  it("is hidden without reports.export", async () => {
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("confirms that the download is recorded in the log, then exports the filters on screen for the shown period", async () => {
    const user = userEvent.setup();
    url.set("group=security&action=setting.updated&subject_type=booking&subject_id=TRB-AB12CD");
    exportApi.createExport.mockResolvedValue({ id: 5, status: "ready", file_name: "audit.xlsx" });
    exportApi.fetchExportUrl.mockResolvedValue({ url: "https://files.test/x" });
    renderWithProviders(<AuditScreen />, { permissions: EXPORTER });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export the audit log" });
    expect(within(dialog).getByText(/recorded in the audit log/)).toBeInTheDocument();
    // The list's window (meta.from / meta.to) is the file's period to start with.
    expect(within(dialog).getByLabelText("From date")).toHaveValue("2026-10-17");
    expect(within(dialog).getByLabelText("To date")).toHaveValue("2026-10-23");
    await user.selectOptions(within(dialog).getByLabelText("File format"), "CSV (.csv)");
    await user.click(within(dialog).getByRole("button", { name: "Export and record it" }));
    await waitFor(() => expect(exportApi.createExport).toHaveBeenCalled());
    expect(exportApi.createExport).toHaveBeenCalledWith({
      report: "audit_logs",
      format: "csv",
      filters: { from: "2026-10-17", to: "2026-10-23", group: "security", action: ["setting.updated"], subject_type: "booking", subject_id: "TRB-AB12CD" },
    });
  });

  it("limits the export period like the list: 31 days for a text search, and blocks a longer one", async () => {
    const user = userEvent.setup();
    url.set("q=dima&from=2026-10-01&to=2026-10-20");
    renderWithProviders(<AuditScreen />, { permissions: EXPORTER });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog");
    const to = within(dialog).getByLabelText("To date");
    expect(to).toHaveAttribute("max", "2026-10-31");
    expect(within(dialog).getByText(/A text search covers at most 31 days/)).toBeInTheDocument();
    await user.clear(to);
    await user.type(to, "2026-11-15");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("The period cannot be longer than 31 days.");
    expect(within(dialog).getByRole("button", { name: "Export and record it" })).toBeDisabled();
  });

  it("starts a record's export over the longest period, since its history has no window of its own", async () => {
    const user = userEvent.setup();
    url.set("subject_type=booking&subject_id=41");
    api.fetchAuditLogs.mockResolvedValue(page([settingRow], { from: null, to: null }));
    renderWithProviders(<AuditScreen />, { permissions: EXPORTER });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = await screen.findByRole("dialog");
    const from = (within(dialog).getByLabelText("From date") as HTMLInputElement).value;
    const to = (within(dialog).getByLabelText("To date") as HTMLInputElement).value;
    expect(Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1).toBe(366);
  });

  it("shows the API's sentence when the export request itself answers AUDIT_PERIOD_TOO_LONG", async () => {
    const user = userEvent.setup();
    exportApi.createExport.mockRejectedValue(apiError(422, "AUDIT_PERIOD_TOO_LONG", "A text search covers at most 31 days. Choose a shorter period, or search by a reference.", { max_days: 31 }));
    renderWithProviders(<AuditScreen />, { permissions: EXPORTER });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(await screen.findByRole("button", { name: "Export and record it" }));
    expect(await screen.findByText("A text search covers at most 31 days. Choose a shorter period, or search by a reference.")).toBeInTheDocument();
  });
});
