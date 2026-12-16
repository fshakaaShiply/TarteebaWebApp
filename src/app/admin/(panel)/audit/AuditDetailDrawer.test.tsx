import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditChange } from "@/lib/admin/audit/types";
import { AdminApiError } from "@/lib/admin/client";
import { changes, detail } from "@/test/auditFixtures";
import { renderWithProviders } from "@/test/render";
import { AuditDetailDrawer } from "./AuditDetailDrawer";

const api = vi.hoisted(() => ({ fetchAuditLog: vi.fn() }));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

function open(props: Partial<React.ComponentProps<typeof AuditDetailDrawer>> = {}, locale: "en" | "ar" = "en") {
  const onClose = vi.fn();
  const onShowRequest = vi.fn();
  renderWithProviders(<AuditDetailDrawer id={9812} fallbackTitle="Setting changed" onClose={onClose} onShowRequest={onShowRequest} {...props} />, { permissions: ["audit.view"], locale });
  return { onClose, onShowRequest };
}

beforeEach(() => {
  api.fetchAuditLog.mockReset();
  api.fetchAuditLog.mockResolvedValue(detail);
});

describe("A13 entry drawer: header, reason, differences", () => {
  it("shows the title while loading, then who, when, which record and why", async () => {
    open();
    expect(screen.getByRole("dialog", { name: "Setting changed" })).toBeInTheDocument();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Changes");
    expect(within(drawer).getByRole("link", { name: "Dima" })).toHaveAttribute("href", "/admin/users?user=4");
    expect(within(drawer).getByRole("link", { name: "Staff sign-out after inactivity (minutes)" })).toHaveAttribute("href", "/admin/settings");
    expect(within(drawer).getByText("auth.staff_idle_timeout_minutes")).toBeInTheDocument();
    expect(within(drawer).getByText("Asked by management")).toBeInTheDocument();
    expect(within(drawer).getByText("Settings")).toBeInTheDocument();
  });

  it("says a reason was removed at the customer's request, never an empty cell", async () => {
    api.fetchAuditLog.mockResolvedValue({ ...detail, reason: null, reason_erased: true });
    open();
    expect(await screen.findByText("Removed at the customer's request")).toBeInTheDocument();
  });

  it("names every kind of change in words and with an icon, not by colour alone", async () => {
    open();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Price");
    const item = (label: string) => within(drawer).getByText(label).closest("li") as HTMLElement;
    expect(within(item("Price")).getByText("Changed")).toBeInTheDocument();
    expect(within(item("Phone")).getByText("Added")).toBeInTheDocument();
    expect(within(item("Notes")).getByText("Removed")).toBeInTheDocument();
    for (const label of ["Price", "Phone", "Notes"]) expect(item(label).querySelector("svg[aria-hidden=true]")).not.toBeNull();
    // Before and after are labelled in each item.
    expect(within(item("Price")).getByText("Before")).toBeInTheDocument();
    expect(within(item("Price")).getByText("AED 240.00")).toBeInTheDocument();
    expect(within(item("Price")).getByText("AED 250.50")).toBeInTheDocument();
    // A list change names what was added and removed.
    expect(item("Roles")).toHaveTextContent("Added: c");
    expect(item("Roles")).toHaveTextContent("Removed: a");
  });

  it("names the items of a list change in the API's words, and one without words as code, left to right", async () => {
    const roles: AuditChange = {
      path: "roles",
      label: "الأدوار",
      kind: "changed",
      before: { raw: ["accountant", "hr_manager", "old_role"], text: "المحاسب، مديرة الموارد البشرية، old_role", format: "list" },
      after: { raw: ["accountant", "booking_coordinator", "ops_lead"], text: "المحاسب، منسقة الحجوزات، قائد العمليات", format: "list" },
      added: ["booking_coordinator", "ops_lead"],
      removed: ["hr_manager", "old_role"],
    };
    api.fetchAuditLog.mockResolvedValue({ ...detail, changes: [roles] });
    open({}, "ar");
    const item = (await screen.findByText("الأدوار")).closest("li")!;
    expect(item).toHaveTextContent("أُضيف: منسقة الحجوزات، قائد العمليات");
    expect(item).toHaveTextContent("أُزيل: مديرة الموارد البشرية، old_role");
    expect(item).not.toHaveTextContent("booking_coordinator");
    expect(within(item).getByText("old_role", { selector: "bdi" })).toHaveAttribute("dir", "ltr");
  });

  it("falls back to the codes, left to right, when the labels cannot be told apart", async () => {
    const tags: AuditChange = {
      path: "tags",
      label: "Tags",
      kind: "changed",
      before: { raw: ["a"], text: "A", format: "list" },
      after: { raw: ["a", "b"], text: "A, with, commas", format: "list" },
      added: ["b"],
      removed: [],
    };
    api.fetchAuditLog.mockResolvedValue({ ...detail, changes: [tags] });
    open();
    const item = (await screen.findByText("Tags")).closest("li")!;
    expect(within(item).getByText("b", { selector: "bdi" })).toHaveAttribute("dir", "ltr");
    expect(item).not.toHaveTextContent("Removed:");
  });

  it("shows the time and Arabic amounts in their own direction, with a negative number kept whole", async () => {
    const amount: AuditChange = {
      path: "amount_fils",
      label: "المبلغ",
      kind: "changed",
      before: { raw: 24000, text: "240.00 د.إ", format: "money" },
      after: { raw: -5000, text: "-50.00 د.إ", format: "money" },
    };
    api.fetchAuditLog.mockResolvedValue({ ...detail, changes: [amount] });
    open({}, "ar");
    // In a left-to-right box the day would move behind the time.
    expect((await screen.findByText(/^23 أكتوبر 2026/)).closest("[dir=ltr]")).toBeNull();
    expect(screen.getByText("240.00 د.إ").closest("[dir=ltr]")).toBeNull();
    const negative = screen.getByText("-50.00");
    expect(negative).toHaveAttribute("dir", "ltr");
    expect(negative.parentElement).toHaveTextContent("-50.00 د.إ");
    expect(negative.parentElement).not.toHaveAttribute("dir");
  });

  it("says when the record of the entry no longer exists, and only then", async () => {
    api.fetchAuditLog.mockResolvedValue({ ...detail, subject: { ...detail.subject!, label: "Booking #41", link: null, missing: true } });
    open();
    expect((await screen.findByText("Booking #41")).closest("dd")).toHaveTextContent("This record no longer exists.");
  });

  it("keeps masked values and codes left to right, and links a reference to its page", async () => {
    open({}, "ar");
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Price");
    expect(within(drawer).queryByText("هذا الكائن لم يعد موجودًا.")).toBeNull();
    expect(within(drawer).getByText("******6543").closest("bdi")).toHaveAttribute("dir", "ltr");
    expect(within(drawer).getByRole("link", { name: "Business Bay" })).toHaveAttribute("href", "/admin/zones");
    // A reference the viewer may not open stays text.
    expect(within(drawer).queryByRole("link", { name: "Dubai Marina" })).toBeNull();
    expect(within(drawer).getByText("Dubai Marina")).toBeInTheDocument();
  });

  it("shows a field the API has no label for by its raw path, as code, left to right", async () => {
    open();
    const drawer = await screen.findByRole("dialog");
    const raw = await within(drawer).findByText("mystery.field");
    expect(raw.tagName).toBe("CODE");
    expect(raw).toHaveAttribute("dir", "ltr");
  });

  it("hides unchanged fields until asked, and counts them", async () => {
    const user = userEvent.setup();
    open();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Price");
    expect(within(drawer).queryByText("City")).toBeNull();
    const toggle = within(drawer).getByRole("button", { name: "Show unchanged fields (1)" });
    await user.click(toggle);
    // The name turned into what the next press does: a pressed state beside it would say the fields are hidden.
    expect(within(drawer).getByRole("button", { name: "Hide unchanged fields" })).not.toHaveAttribute("aria-pressed");
    const city = within(drawer).getByText("City").closest("li") as HTMLElement;
    expect(within(city).getByText("Unchanged")).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Hide unchanged fields" }));
    expect(within(drawer).queryByText("City")).toBeNull();
  });

  it("says so when no field changed (an event), and when the API cut the list short", async () => {
    api.fetchAuditLog.mockResolvedValue({ ...detail, changes: [], has_diff: false });
    const { unmount } = renderWithProviders(<AuditDetailDrawer id={9812} fallbackTitle="x" onClose={vi.fn()} onShowRequest={vi.fn()} />, { permissions: ["audit.view"] });
    expect(await screen.findByText("No field changes were recorded for this entry.")).toBeInTheDocument();
    unmount();
    api.fetchAuditLog.mockResolvedValue({ ...detail, changes: changes.slice(0, 1), truncated: true });
    renderWithProviders(<AuditDetailDrawer id={9812} fallbackTitle="x" onClose={vi.fn()} onShowRequest={vi.fn()} />, { permissions: ["audit.view"] });
    expect(await screen.findByText(/changed more fields than are shown here/)).toBeInTheDocument();
  });

  it("renders an erased value with the API's text and an empty side as '(empty)'", async () => {
    api.fetchAuditLog.mockResolvedValue({
      ...detail,
      changes: [{ path: "blocked_reason", label: "Block reason", kind: "changed", before: { raw: null, text: "Removed at the customer's request", format: "erased" }, after: { raw: null, text: null, format: "erased" } }],
    });
    open();
    expect(await screen.findByText("Removed at the customer's request", { selector: "bdi" })).toBeInTheDocument();
    expect(screen.getByText("Removed at the customer's request", { selector: "span" })).toBeInTheDocument();
  });
});

describe("A13 entry drawer: raw view and technical details", () => {
  it("shows the stored JSON only on request, left to right, exactly as the API sent it (masked)", async () => {
    const user = userEvent.setup();
    open();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Price");
    expect(within(drawer).queryByRole("region", { name: "After (stored)" })).toBeNull();
    const toggle = within(drawer).getByRole("button", { name: "Show raw data" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(within(drawer).getByText("Sensitive values are masked, exactly as the server sends them.")).toBeInTheDocument();
    const after = within(drawer).getByRole("region", { name: "After (stored)" });
    expect(after).toHaveAttribute("dir", "ltr");
    expect(after.textContent).toBe(JSON.stringify(detail.after_raw, null, 2));
    expect(after.textContent).toContain("******6543");
    await user.click(within(drawer).getByRole("button", { name: "Hide raw data" }));
    expect(within(drawer).queryByRole("region", { name: "After (stored)" })).toBeNull();
  });

  it("says 'none' for a payload that was never stored", async () => {
    const user = userEvent.setup();
    api.fetchAuditLog.mockResolvedValue({ ...detail, before_raw: null });
    open();
    await user.click(await screen.findByRole("button", { name: "Show raw data" }));
    expect(screen.getByText("none")).toBeInTheDocument();
  });

  it("lists IP, device and request id, and jumps to the entries of the same request", async () => {
    const user = userEvent.setup();
    const { onShowRequest } = open();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Technical details");
    expect(within(drawer).getByText("203.0.113.9").closest("bdi")).toHaveAttribute("dir", "ltr");
    expect(within(drawer).getByText("Mozilla/5.0 (test)")).toBeInTheDocument();
    expect(within(drawer).getByText("01JDK3REQ")).toBeInTheDocument();
    expect(within(drawer).getByText("3 entries in the same request")).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Show the entries of this request" }));
    expect(onShowRequest).toHaveBeenCalledWith("01JDK3REQ");
  });

  it("offers no 'same request' link for a single entry or without a request id", async () => {
    api.fetchAuditLog.mockResolvedValue({ ...detail, technical: { ip: null, user_agent: null, request_id: null, same_request_count: null } });
    open();
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Technical details");
    expect(within(drawer).queryByRole("button", { name: "Show the entries of this request" })).toBeNull();
    expect(within(drawer).getAllByText("Not recorded")).toHaveLength(3);
  });
});

describe("A13 entry drawer: states", () => {
  it("shows an error with a retry", async () => {
    const user = userEvent.setup();
    api.fetchAuditLog.mockRejectedValueOnce(new AdminApiError(404, { code: "NOT_FOUND", message: "x", details: {} }));
    open();
    expect(await screen.findByText("This entry could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Changes")).toBeInTheDocument());
  });

  it("is closed, and reads nothing, without an id", () => {
    open({ id: null });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.fetchAuditLog).not.toHaveBeenCalled();
  });
});
