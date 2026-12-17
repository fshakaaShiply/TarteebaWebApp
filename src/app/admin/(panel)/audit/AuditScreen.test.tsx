import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import { customerRow, detail, options, page, settingRow } from "@/test/auditFixtures";
import { exportRecord } from "@/test/financeFixtures";
import { renderWithProviders } from "@/test/render";
import { MIN_WIDTH } from "./AuditTable";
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

  it("reads right to left in Arabic: the date keeps its order, and only the code of a chip is isolated, not its words", async () => {
    url.set("actor_type=customer&actor_id=C-000123");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR, locale: "ar" });
    const row = (await screen.findByRole("button", { name: /^تفاصيل Setting changed/ })).closest("tr")!;
    // In a left-to-right box the day would move behind the time.
    expect(within(row).getByText(/^23 أكتوبر 2026، 16:31$/).closest("[dir=ltr]")).toBeNull();
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["الوقت", "المستخدم", "الإجراء", "الكائن"]);
    // Before and after are not columns any more: they sit under the action, with their labels.
    expect(within(row).getByText("قبل")).toBeInTheDocument();
    expect(within(row).getByText("بعد")).toBeInTheDocument();
    const [type, person] = within(screen.getByRole("list", { name: "عوامل تصفية جاءت من رابط" })).getAllByRole("listitem");
    expect(type).toHaveTextContent("نوع المنفّذ: customer");
    expect(within(type).getByText(/نوع المنفّذ/).closest("[dir=ltr]")).toBeNull();
    expect(within(type).getByText("customer")).toHaveAttribute("dir", "ltr");
    expect(within(person).getByText("C-000123")).toHaveAttribute("dir", "ltr");
    expect(within(person).getByRole("button", { name: "إزالة هذا العامل: المستخدم: C-000123" })).toBeInTheDocument();
  });

  it("needs no sideways scroll at 1024 px: before and after show under the action, and the table is no wider than the content", async () => {
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const row = (await screen.findByRole("button", { name: /Details of Setting changed/ })).closest("tr")!;
    // 1024 px window, 248 px side bar, 2 × 24 px padding.
    const content = 1024 - 248 - 48;
    expect(MIN_WIDTH).toBeLessThanOrEqual(content);
    expect(Number.parseInt(row.closest("table")!.style.minWidth, 10)).toBeLessThanOrEqual(content);
    expect(within(row).getByText("Before")).toBeInTheDocument();
    expect(within(row).getByText("After")).toBeInTheDocument();
    expect(within(row).getByText("Value 30")).toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers).not.toContain("Before");
    expect(headers).not.toContain("After");
  });

  it("says when a record no longer exists, on its row only", async () => {
    const gone = { ...settingRow, id: 9810, subject: { ...settingRow.subject!, type: "booking", type_label: "Booking", label: "Booking #41", reference: null, link: null, missing: true } };
    api.fetchAuditLogs.mockResolvedValue(page([gone, settingRow]));
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    expect((await screen.findByText("Booking #41")).closest("td")).toHaveTextContent("This record no longer exists.");
    expect(screen.getAllByText("This record no longer exists.")).toHaveLength(1);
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
    // The id alone: with actor_type=staff the API would leave out everything a driver did.
    expect(url.get().toString()).toBe("actor_id=5");
    await waitFor(() => expect(lastQuery()).toEqual({ page: 1, per_page: 25, actor_id: "5" }));
    expect(screen.getByLabelText("Person")).toHaveValue("5");
    expect(screen.queryByRole("list", { name: "Filters set by a link" })).toBeNull();
    await user.selectOptions(screen.getByLabelText("Person"), "Everyone");
    expect(url.get().toString()).toBe("");
  });

  it("asks for the record type before the record: the API ignores an id alone, and the whole log would pass for its history", async () => {
    const user = userEvent.setup();
    url.set("subject_id=TRB-AB12CD");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const record = await screen.findByLabelText("Record");
    expect(record).toBeDisabled();
    expect(record).toHaveValue("");
    expect(record).toHaveAccessibleDescription("Choose a record type first. A reference such as TRB-… also works in the search box.");
    await waitFor(() => expect(lastQuery()).toEqual({ page: 1, per_page: 25 }));
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    await within(screen.getByLabelText("Record type")).findByRole("option", { name: "Booking" });
    await user.selectOptions(screen.getByLabelText("Record type"), "Booking");
    expect(record).toBeEnabled();
    expect(record).not.toHaveAccessibleDescription();
    await user.type(record, "TRB-AB12CD");
    await waitFor(() => expect(lastQuery()).toEqual({ page: 1, per_page: 25, subject_type: "booking", subject_id: "TRB-AB12CD" }));
  });

  it("keeps a text that cannot be a reference in its box, says so, and goes on filtering by the last one it applied", async () => {
    const user = userEvent.setup();
    url.set("subject_type=booking");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const record = await screen.findByLabelText("Record");
    await user.type(record, "TRB-AB12/");
    expect(record).toHaveValue("TRB-AB12/");
    expect(record).toBeInvalid();
    expect(record).toHaveAccessibleDescription(/^This text is not applied/);
    expect(url.get().get("subject_id")).toBe("TRB-AB12");
    await user.type(record, "{Backspace}CD");
    expect(record).toHaveValue("TRB-AB12CD");
    expect(record).not.toBeInvalid();
    expect(url.get().get("subject_id")).toBe("TRB-AB12CD");

    // A pasted reference brings its invisible direction marks along.
    await user.clear(record);
    await user.click(record);
    await user.paste("\u2066TRB-K2M9QX\u2069 ");
    expect(record).toHaveValue("TRB-K2M9QX");
    expect(url.get().get("subject_id")).toBe("TRB-K2M9QX");

    // The request id box follows the same rule, and "Clear filters" empties the refused text too.
    await user.type(screen.getByLabelText("Request id"), "ر");
    expect(screen.getByLabelText("Request id")).toHaveValue("ر");
    expect(screen.getByLabelText("Request id")).toBeInvalid();
    expect(url.get().has("request_id")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(url.get().toString()).toBe("");
    expect(screen.getByLabelText("Request id")).toHaveValue("");
    expect(screen.getByLabelText("Request id")).not.toBeInvalid();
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

  it("limits the start date of a text search while no end date is chosen, and says how to go further back", async () => {
    url.set("q=dima");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const from = await screen.findByLabelText("From date");
    // The test clock's day: 23 October 2026.
    expect(from).toHaveAttribute("min", "2026-09-23");
    expect(from).toHaveAttribute("max", "2026-10-23");
    expect(screen.getByText("The start date goes back 31 days at most. For an older period, choose the end date first.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-08-20" } });
    await waitFor(() => expect(from).toHaveAttribute("min", "2026-07-21"));
    expect(from).toHaveAttribute("max", "2026-08-20");
    expect(screen.queryByText(/For an older period/)).toBeNull();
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
    // Nothing is shown, so the page does not claim to show a whole history.
    expect(screen.queryByText("Showing the whole history")).toBeNull();
  });

  it("names the record a reference search resolved to", async () => {
    url.set("q=TRB-AB12CD");
    api.fetchAuditLogs.mockResolvedValue(
      page([settingRow], { from: null, to: null, resolved: { q_kind: "reference", subject: { type: "booking", id: "41", label: "TRB-AB12CD", link: { list: "booking", path: "/api/v1/admin/bookings/41", params: {} } } } }),
    );
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const notice = await screen.findByText(/Showing the history of TRB-AB12CD/);
    expect(screen.getByText("Showing the whole history")).toBeInTheDocument();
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
    // By its words: the toasts' own (empty) live region is an alert too.
    expect((await screen.findByText("You don't have access to this page")).closest("[role=alert]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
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
    expect(within(chips).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Actor type: customer", "Person: C-000123"]);
    await user.click(within(chips).getByRole("button", { name: "Remove this filter: Actor type: customer" }));
    expect(url.get().toString()).toBe("");
  });

  it("never filters by an actor type without showing it, staff included", async () => {
    const user = userEvent.setup();
    url.set("actor_type=staff");
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    const chips = await screen.findByRole("list", { name: "Filters set by a link" });
    expect(chips).toHaveTextContent("Actor type: staff");
    expect(screen.getByLabelText("Person")).toHaveValue("");
    await user.click(within(chips).getByRole("button", { name: "Remove this filter: Actor type: staff" }));
    expect(url.get().toString()).toBe("");

    // A driver is in the list of people: the type is a chip of its own, and the person stays when it goes.
    act(() => url.set("actor_type=driver&actor_id=5"));
    await waitFor(() => expect(screen.getByLabelText("Person")).toHaveDisplayValue("Omar"));
    const driver = screen.getByRole("list", { name: "Filters set by a link" });
    expect(within(driver).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Actor type: driver"]);
    await user.click(within(driver).getByRole("button", { name: "Remove this filter: Actor type: driver" }));
    expect(url.get().toString()).toBe("actor_id=5");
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
  const assign = vi.fn();
  const realLocation = window.location;
  beforeEach(() => {
    assign.mockReset();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, assign } });
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  });

  it("follows a queued export to its download after the dialog has closed, one at a time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    // The API always answers "queued": a job writes the file.
    exportApi.createExport.mockResolvedValue(exportRecord({ status: "queued", file_name: null }));
    exportApi.fetchExport.mockResolvedValueOnce(exportRecord({ status: "running", file_name: null })).mockResolvedValueOnce(exportRecord({ status: "ready", file_name: "audit.xlsx" }));
    exportApi.fetchExportUrl.mockResolvedValue({ url: "https://files.test/audit.xlsx?sig=1", expires_at: "2026-10-23T16:15:00+00:00", file_name: "audit.xlsx" });
    renderWithProviders(<AuditScreen />, { permissions: EXPORTER });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(await screen.findByRole("button", { name: "Export and record it" }));
    expect(await screen.findByText("Preparing your file…")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();

    // Busy, with the focus back on it; a second press opens nothing, since every export is written to the log.
    const button = screen.getByRole("button", { name: "Export" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await user.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();

    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
    }
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://files.test/audit.xlsx?sig=1"));
    expect(exportApi.fetchExport).toHaveBeenCalledTimes(2);
    expect(exportApi.createExport).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/taking longer than usual/)).toBeNull();
    await waitFor(() => expect(button).not.toHaveAttribute("aria-disabled"));
    await user.click(button);
    expect(await screen.findByRole("dialog", { name: "Export the audit log" })).toBeInTheDocument();
  });

  it("is hidden without reports.export", async () => {
    renderWithProviders(<AuditScreen />, { permissions: AUDITOR });
    await screen.findByRole("button", { name: /Details of Setting changed/ });
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("confirms that the download is recorded in the log, then exports the filters on screen for the shown period", async () => {
    const user = userEvent.setup();
    url.set("group=security&action=setting.updated&subject_type=booking&subject_id=TRB-AB12CD");
    exportApi.createExport.mockResolvedValue(exportRecord({ status: "queued", file_name: null }));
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
