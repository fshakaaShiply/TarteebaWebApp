import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnsavedChangesProvider } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import type { AdminCaseDetail } from "@/lib/admin/quality/types";
import { attachment, caseDetail, compensation, options } from "@/test/qualityFixtures";
import { renderWithProviders } from "@/test/render";
import { CASE_REFRESH_MS, ComplaintCaseScreen } from "./ComplaintCaseScreen";

const api = vi.hoisted(() => ({
  fetchCase: vi.fn(),
  fetchAssignees: vi.fn(),
  updateCase: vi.fn(),
  postMessage: vi.fn(),
  uploadCaseFile: vi.fn(),
  resolveCase: vi.fn(),
  fetchFreeVisitAvailability: vi.fn(),
  approveCompensation: vi.fn(),
  rejectCompensation: vi.fn(),
  cancelCompensation: vi.fn(),
}));
vi.mock("@/lib/admin/quality/endpoints", () => api);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const COORDINATOR = ["complaints.manage", "bookings.view", "customers.view", "bookings.create_manual"];
const ACCOUNTANT = ["compensation.approve", "refunds.create", "payments.view"];

const apiError = (status: number, code: string, details: Record<string, unknown> = {}) => new AdminApiError(status, { code, message: "api words", details });

function renderCase(c: AdminCaseDetail, permissions: readonly string[] = COORDINATOR, locale: "en" | "ar" = "en") {
  api.fetchCase.mockResolvedValue(c);
  return renderWithProviders(<ComplaintCaseScreen id={String(c.id)} />, { permissions, locale });
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchAssignees.mockResolvedValue([
    { id: 1, name: "Test Admin", roles: ["booking_coordinator"] },
    { id: 4, name: "Omar", roles: ["operations_coordinator"] },
  ]);
  api.fetchFreeVisitAvailability.mockResolvedValue({ data: [], meta: { timezone: "Asia/Dubai", horizon_days: 14, limited_threshold: 2, workers: 2 } });
});

describe("the case page", () => {
  it("shows the customer's words, the team's reply and the internal note apart, with the files as signed links", async () => {
    renderCase(caseDetail());
    expect(await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ })).toBeInTheDocument();
    const thread = screen.getByRole("list", { name: "Messages" });
    expect(within(thread).getByText("The second bathroom was not cleaned at all.")).toBeInTheDocument();
    expect(within(thread).getByText("We are looking into it.")).toBeInTheDocument();
    const note = within(thread).getByText("Supervisor checked the visit with the cleaner.").closest("article")!;
    expect(within(note).getByText("Internal note, the customer never sees it")).toBeInTheDocument();
    // The first reply's deadline: three hours left on the test clock.
    expect(screen.getAllByText("3 h left").length).toBeGreaterThan(0);
    const link = screen.getByRole("link", { name: /Photo 1/ });
    expect(link).toHaveAttribute("href", "https://files.example.test/signed/a1?sig=abc");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("opens the case's change history for audit.view, and hides the link without it (P6-A43)", async () => {
    const c = caseDetail();
    const { unmount } = renderCase(c, [...COORDINATOR, "audit.view"]);
    const link = await screen.findByRole("link", { name: `Change history of ${c.reference}` });
    expect(link).toHaveAttribute("href", `/admin/audit?subject_type=complaint&subject_id=${c.id}`);
    unmount();
    renderCase(c);
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(screen.queryByRole("link", { name: /Change history/ })).toBeNull();
  });

  it("does not offer a link that has expired: it asks for the case again, which carries new links", async () => {
    const stale = caseDetail({ attachments: [attachment({ url_expires_at: "2026-10-23T15:00:00+00:00" })] });
    renderCase(stale);
    const button = await screen.findByRole("button", { name: "Get a new link for Photo 1" });
    expect(screen.queryByRole("link", { name: /Photo 1/ })).toBeNull();
    api.fetchCase.mockResolvedValue(caseDetail());
    await userEvent.click(button);
    expect(await screen.findByRole("link", { name: /Photo 1/ })).toBeInTheDocument();
  });

  it("shows the time line of what happened, in words", async () => {
    renderCase(caseDetail({ events: [{ type: "status_changed", actor: { type: "staff", id: 4, name: "Omar" }, data: { from: "open", to: "in_review", reason: "first reply" }, created_at: "2026-10-23T13:00:00+00:00" }] }));
    await userEvent.click(await screen.findByRole("button", { name: "Show the timeline (1)" }));
    expect(screen.getByText("Status changed from Open to In review · Reason: first reply")).toBeInTheDocument();
  });

  it("says the case was not found, and shows the permission-denied page for a 403", async () => {
    api.fetchCase.mockRejectedValue(apiError(404, "NOT_FOUND"));
    const { unmount } = renderWithProviders(<ComplaintCaseScreen id="99" />, { permissions: COORDINATOR });
    expect(await screen.findByText("This case was not found")).toBeInTheDocument();
    unmount();
    api.fetchCase.mockRejectedValue(apiError(403, "FORBIDDEN"));
    renderWithProviders(<ComplaintCaseScreen id="7" />, { permissions: COORDINATOR });
    expect(await screen.findByText(/access/i)).toBeInTheDocument();
  });

  it("shows the whole page in Arabic", async () => {
    renderCase(caseDetail(), COORDINATOR, "ar");
    expect(await screen.findByText("المحادثة")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "حل الحالة" })).toBeInTheDocument();
    expect(screen.getByText("ملاحظة داخلية، لا يراها العميل")).toBeInTheDocument();
  });

  it("names the visit's slot in the page's language: the API sends a slot's name in both", async () => {
    const fact = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!;
    const { unmount } = renderCase(caseDetail());
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(fact("Visit")).toHaveTextContent("Morning 10:00–14:00");
    unmount();
    renderCase(caseDetail(), COORDINATOR, "ar");
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(fact("الزيارة")).toHaveTextContent("صباحًا 10:00–14:00");
  });

  it("lists the cleaners named with the separator of the page's language", async () => {
    const workers = [
      { id: 1, name: "Maria S." },
      { id: 4, name: "Joy R." },
    ];
    const fact = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!;
    const { unmount } = renderCase(caseDetail({ workers }));
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(fact("Cleaners named").textContent).toBe("Maria S., Joy R.");
    unmount();
    renderCase(caseDetail({ workers }), COORDINATOR, "ar");
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(fact("العاملات المذكورات").textContent).toBe("Maria S.، Joy R.");
  });
});

describe("handling a case", () => {
  it("assigns it with the version it read as If-Match", async () => {
    renderCase(caseDetail());
    api.updateCase.mockResolvedValue(caseDetail({ version: 6, assignee: { id: 4, name: "Omar" } }));
    await screen.findByRole("option", { name: "Omar" });
    await userEvent.selectOptions(screen.getByLabelText("Assigned to"), "4");
    expect(api.updateCase).toHaveBeenCalledWith(7, { assignee_id: 4 }, 5);
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("takes it for the signed-in person with one button", async () => {
    renderCase(caseDetail());
    api.updateCase.mockResolvedValue(caseDetail({ version: 6, assignee: { id: 1, name: "Test Admin" } }));
    await userEvent.click(await screen.findByRole("button", { name: "Assign to me" }));
    expect(api.updateCase).toHaveBeenCalledWith(7, { assignee_id: 1 }, 5);
  });

  it("changes the priority, and tells the person when someone else changed the case first", async () => {
    renderCase(caseDetail());
    api.updateCase.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 7 }));
    await userEvent.selectOptions(await screen.findByLabelText("Priority"), "urgent");
    expect(api.updateCase).toHaveBeenCalledWith(7, { priority: "urgent" }, 5);
    expect(await screen.findByText("The case changed meanwhile")).toBeInTheDocument();
    // The case was read again.
    await waitFor(() => expect(api.fetchCase.mock.calls.length).toBeGreaterThan(1));
  });

  it("names the cleaners from the visit's own list and saves them together", async () => {
    renderCase(caseDetail());
    api.updateCase.mockResolvedValue(caseDetail({ version: 6 }));
    const nirmala = await screen.findByRole("checkbox", { name: "Nirmala P." });
    // Maria is already named; Nirmala is added to her.
    expect(screen.getByRole("checkbox", { name: "Maria S." })).toBeChecked();
    await userEvent.click(nirmala);
    await userEvent.click(screen.getByRole("button", { name: "Save cleaners" }));
    expect(api.updateCase).toHaveBeenCalledWith(7, { worker_ids: [1, 4] }, 5);
  });

  it("is read-only for the accountant: nothing to type, assign or resolve", async () => {
    renderCase(caseDetail({ actions: { assign: false, reply: false, resolve: false, close: false, reopen: false, approve: false, reject: false, cancel_compensation: false } }), ACCOUNTANT);
    expect(await screen.findByText(/You can read this case/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Reply to the case" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull();
    expect(screen.queryByLabelText("Assigned to")).toBeNull();
    // The assignee list is not even asked for.
    expect(api.fetchAssignees).not.toHaveBeenCalled();
  });
});

describe("replying", () => {
  it("sends a public reply with one Idempotency-Key and offers to wait for the customer", async () => {
    renderCase(caseDetail());
    const updated = caseDetail({ version: 6 });
    api.postMessage.mockResolvedValue(updated);
    await userEvent.type(await screen.findByLabelText(/Your reply/), "Which room was it?");
    await userEvent.click(screen.getByRole("checkbox", { name: /Wait for the customer's answer/ }));
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledTimes(1));
    expect(api.postMessage).toHaveBeenCalledWith(7, { body: "Which room was it?", is_internal: false, await_customer: true }, expect.stringMatching(UUID));
    expect(await screen.findByText("Reply sent")).toBeInTheDocument();
    expect(screen.getByLabelText(/Your reply/)).toHaveValue("");
  });

  it("an internal note carries no wait flag and says only staff see it", async () => {
    renderCase(caseDetail());
    api.postMessage.mockResolvedValue(caseDetail({ version: 6 }));
    await userEvent.click(await screen.findByRole("radio", { name: "Internal note" }));
    expect(screen.queryByRole("checkbox", { name: /Wait for the customer/ })).toBeNull();
    expect(screen.getByText(/Only staff see an internal note/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Your note/), "Called the supervisor");
    await userEvent.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    expect(api.postMessage.mock.calls[0][1]).toEqual({ body: "Called the supervisor", is_internal: true });
  });

  it("offers no wait box on a case the customer cannot see", async () => {
    renderCase(caseDetail({ customer_visible: false, type: "rating_followup" }));
    await screen.findByLabelText(/Your reply/);
    expect(screen.queryByRole("checkbox", { name: /Wait for the customer/ })).toBeNull();
    expect(screen.getByText(/The customer cannot see this case yet/)).toBeInTheDocument();
  });

  it("uploads the photos first and names them in the message", async () => {
    renderCase(caseDetail());
    api.uploadCaseFile.mockResolvedValue(attachment({ id: "UP1" }));
    api.postMessage.mockResolvedValue(caseDetail({ version: 6 }));
    await userEvent.type(await screen.findByLabelText(/Your reply/), "See the photo");
    const input = screen.getByLabelText("Files") as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "bathroom.jpg", { type: "image/jpeg" }));
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    expect(api.uploadCaseFile).toHaveBeenCalledTimes(1);
    expect(api.postMessage.mock.calls[0][1]).toEqual({ body: "See the photo", is_internal: false, attachment_ids: ["UP1"] });
  });

  // P5-Q134: the uploader limits apply to staff too, so the upload can answer 429 TOO_MANY_PENDING_UPLOADS {max}.
  it("says in words that too many files are waiting (429 TOO_MANY_PENDING_UPLOADS {max}) and keeps the draft to try again", async () => {
    renderCase(caseDetail());
    api.uploadCaseFile.mockRejectedValue(new AdminApiError(429, { code: "TOO_MANY_PENDING_UPLOADS", message: "api words", details: { max: 10 } }));
    await userEvent.type(await screen.findByLabelText(/Your reply/), "See the photo");
    await userEvent.upload(screen.getByLabelText("Files"), new File(["x"], "bathroom.jpg", { type: "image/jpeg" }));
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("Too many files are waiting to be attached (the limit is 10). Send the reply first or try later.")).toBeInTheDocument();
    expect(api.postMessage).not.toHaveBeenCalled();
    // The text and the file stay for the next try.
    expect(screen.getByLabelText(/Your reply/)).toHaveValue("See the photo");
    expect(screen.getByText("bathroom.jpg")).toBeInTheDocument();
  });

  it("keeps a PDF off a public reply before anything is uploaded", async () => {
    renderCase(caseDetail());
    await userEvent.type(await screen.findByLabelText(/Your reply/), "Here is the report");
    await userEvent.upload(screen.getByLabelText("Files"), new File(["x"], "report.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect((await screen.findAllByText("A PDF can only go on an internal note.")).length).toBeGreaterThan(0);
    expect(api.uploadCaseFile).not.toHaveBeenCalled();
    expect(api.postMessage).not.toHaveBeenCalled();
  });

  it("guards a draft: closing the tab and leaving through a link ask first, and nothing is asked once it is sent", async () => {
    const push = vi.fn();
    api.fetchCase.mockResolvedValue(caseDetail());
    api.postMessage.mockResolvedValue(caseDetail({ version: 6 }));
    renderWithProviders(
      <UnsavedChangesProvider navigate={push}>
        <ComplaintCaseScreen id="7" />
      </UnsavedChangesProvider>,
      { permissions: COORDINATOR },
    );
    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await screen.findByLabelText(/Your reply/);
    expect(unload()).toBe(false);

    await userEvent.type(screen.getByLabelText(/Your reply/), "Which room was it?");
    expect(unload()).toBe(true);
    await userEvent.click(screen.getByRole("link", { name: "Back to the inbox" }));
    const ask = await screen.findByRole("alertdialog", { name: "Leave without saving?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Your reply/)).toHaveValue("Which room was it?");

    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("Reply sent")).toBeInTheDocument();
    await waitFor(() => expect(unload()).toBe(false));
  });

  it("sends the same key again after a lost answer, and a new one once the text changes", async () => {
    renderCase(caseDetail());
    api.postMessage.mockRejectedValueOnce(apiError(502, "BAD_GATEWAY")).mockResolvedValue(caseDetail({ version: 6 }));
    await userEvent.type(await screen.findByLabelText(/Your reply/), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("The reply may have been sent")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledTimes(2));
    expect(api.postMessage.mock.calls[1][2]).toBe(api.postMessage.mock.calls[0][2]);
  });
});

async function openResolve(c = caseDetail()) {
  renderCase(c);
  await userEvent.click(await screen.findByRole("button", { name: "Resolve" }));
  return screen.findByRole("dialog");
}

describe("resolving", () => {
  it("proposes a refund to the accountant: the second step shows the money, and only then it is sent", async () => {
    const dialog = await openResolve();
    api.resolveCase.mockResolvedValue({ data: caseDetail({ version: 6 }), meta: { result: "pending_approval" } });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "partial");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "We are sorry; half the visit is refunded.");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Refund/ }));
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), "30.00");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    // Nothing is sent until the exact money is confirmed.
    expect(api.resolveCase).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/Nothing is paid yet/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Send for approval: Refund AED 30.00" }));
    await waitFor(() => expect(api.resolveCase).toHaveBeenCalledTimes(1));
    expect(api.resolveCase).toHaveBeenCalledWith(
      7,
      { outcome: "partial", resolution: "We are sorry; half the visit is refunded.", compensation: { type: "refund", amount_fils: 3000 } },
      5,
      expect.stringMatching(UUID),
    );
    expect(await screen.findByText("Sent to the accountant for approval")).toBeInTheDocument();
  });

  it("caps the amount by the maximum the case gives and says so", async () => {
    const dialog = await openResolve();
    expect(within(dialog).getByRole("radio", { name: /^Refund/ })).toHaveAccessibleName(/At most AED 120\.00/);
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "Sorry.");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Refund/ }));
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), "150");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(await within(dialog).findByText("The amount is more than this visit allows.")).toBeInTheDocument();
    expect(api.resolveCase).not.toHaveBeenCalled();
  });

  it("switches a type off with the reason when the case says it is unavailable", async () => {
    const dialog = await openResolve(
      caseDetail({ compensation_options: options({ credit: { available: false, max_fils: 0, reason: "wallet_disabled" }, free_visit: { available: false, reason: "visit_not_eligible" } }) }),
    );
    const credit = within(dialog).getByRole("radio", { name: /^Balance credit/ });
    expect(credit).toBeDisabled();
    expect(credit).toHaveAccessibleName(/The customer balance is not switched on yet/);
    expect(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: /^Refund/ })).toBeEnabled();
  });

  it("switches the free visit off without the permission to book by hand", async () => {
    renderCase(caseDetail(), ["complaints.manage", "bookings.view"]);
    await userEvent.click(await screen.findByRole("button", { name: "Resolve" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ })).toHaveAccessibleName(/permission to create bookings by hand/);
  });

  it("books a free visit on a date and slot from the case's own availability", async () => {
    api.fetchFreeVisitAvailability.mockResolvedValue({
      data: [
        { date: "2026-10-26", slots: [{ slot_template_id: 1, code: "MORNING", name: "Morning", start: "10:00", end: "14:00", status: "available" }, { slot_template_id: 2, code: "EVENING", name: "Evening", start: "16:00", end: "20:00", status: "full" }] },
        { date: "2026-10-27", slots: [{ slot_template_id: 2, code: "EVENING", name: "Evening", start: "16:00", end: "20:00", status: "closed" }] },
      ],
      meta: { timezone: "Asia/Dubai", horizon_days: 14, limited_threshold: 2, workers: 2 },
    });
    const dialog = await openResolve();
    api.resolveCase.mockResolvedValue({ data: caseDetail({ version: 6 }), meta: { result: "resolved" } });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "We will send a cleaner again.");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ }));
    const date = await within(dialog).findByLabelText(/^Date of the free visit/);
    // Only the day with a bookable slot is offered; the full and the closed slots are not.
    expect(within(date).getAllByRole("option")).toHaveLength(2);
    await userEvent.selectOptions(date, "2026-10-26");
    const slot = within(dialog).getByLabelText(/^Time slot/);
    expect(within(slot).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a slot", "Morning · 10:00–14:00"]);
    await userEvent.selectOptions(slot, "1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Book the free visit and resolve/ }));
    await waitFor(() => expect(api.resolveCase).toHaveBeenCalled());
    expect(api.resolveCase.mock.calls[0][1]).toEqual({
      outcome: "upheld",
      resolution: "We will send a cleaner again.",
      // The team size is sent only when the person changed it from the original visit's.
      compensation: { type: "free_visit", free_visit: { date: "2026-10-26", slot_template_id: 1 } },
    });
    expect(await screen.findByText("TC-4XQ8NM resolved")).toBeInTheDocument();
  });

  it("resolves a hidden follow-up quietly, with no reply to the customer", async () => {
    const dialog = await openResolve(caseDetail({ type: "rating_followup", customer_visible: false, source: "rating" }));
    api.resolveCase.mockResolvedValue({ data: caseDetail({ version: 6 }), meta: { result: "resolved" } });
    expect(within(dialog).getByText("The customer has not been told about this case. Leave it empty to resolve it quietly.")).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "not_upheld");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(within(dialog).getByText("The customer is not told about this case")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reply and resolve" }));
    await waitFor(() => expect(api.resolveCase).toHaveBeenCalled());
    expect(api.resolveCase.mock.calls[0][1]).toEqual({ outcome: "not_upheld" });
  });

  it("does not resend a refused version: 409 STALE_VERSION says nothing was saved and shows the case as read again", async () => {
    const dialog = await openResolve();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "Sorry.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    api.resolveCase.mockRejectedValueOnce(apiError(409, "STALE_VERSION", { current_version: 7 })).mockResolvedValue({ data: caseDetail({ version: 8 }), meta: { result: "resolved" } });
    // Someone else changed the case: the page reads version 7.
    api.fetchCase.mockResolvedValue(caseDetail({ version: 7, priority: "urgent" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reply and resolve" }));
    expect(await within(dialog).findByText("The case changed meanwhile")).toBeInTheDocument();
    expect(await within(dialog).findByText(/The case was read again: check it, then confirm once more/)).toBeInTheDocument();
    // Back on the form, and the next confirmation carries the new version and a new key.
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reply and resolve" }));
    await waitFor(() => expect(api.resolveCase).toHaveBeenCalledTimes(2));
    expect(api.resolveCase.mock.calls[0][2]).toBe(5);
    expect(api.resolveCase.mock.calls[1][2]).toBe(7);
    expect(api.resolveCase.mock.calls[1][3]).not.toBe(api.resolveCase.mock.calls[0][3]);
  });

  it("words the API's refusal: a compensation already waiting", async () => {
    const dialog = await openResolve();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "Sorry.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    api.resolveCase.mockRejectedValue(apiError(409, "COMPENSATION_PENDING"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reply and resolve" }));
    expect(await within(dialog).findByText(/A compensation is waiting for approval/)).toBeInTheDocument();
  });
});

describe("the free visit's place refusals in the resolve dialog (P5-Q134)", () => {
  it.each([
    ["ADDRESS_BLOCKED", {}, /Staff blocked the booking's address/],
    ["ADDRESS_OUT_OF_SERVICE_AREA", {}, /no longer in a zone we serve/],
    ["SERVICE_UNAVAILABLE", {}, /service is no longer offered/],
  ])("says %s in words when the date strip is refused", async (code, details, words) => {
    api.fetchFreeVisitAvailability.mockRejectedValue(apiError(422, code, details));
    const dialog = await openResolve();
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ }));
    expect(await within(dialog).findByText(words)).toBeInTheDocument();
    expect(within(dialog).queryByText(code)).toBeNull();
  });

  it.each([
    ["SLOT_NOT_AVAILABLE_FOR_SERVICE", {}, /That time is not offered for the booking's service/],
    ["WORKERS_OUT_OF_RANGE", { min_workers: 1, max_workers: 3 }, /The team must have between 1 and 3 cleaners/],
    ["COMPENSATION_TYPE_UNAVAILABLE", { type: "free_visit", reason: "cap_reached" }, /already been given or is waiting for approval/],
  ])("says %s in words when the booking is refused on resolve", async (code, details, words) => {
    api.fetchFreeVisitAvailability.mockResolvedValue({
      data: [{ date: "2026-10-26", slots: [{ slot_template_id: 1, code: "MORNING", name: "Morning", start: "10:00", end: "14:00", status: "available" }] }],
      meta: { timezone: "Asia/Dubai", horizon_days: 14, limited_threshold: 2, workers: 2 },
    });
    const dialog = await openResolve();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await userEvent.type(within(dialog).getByLabelText(/^Reply to the customer/), "We will send a cleaner again.");
    await userEvent.click(within(dialog).getByRole("radio", { name: /^Free cleaning visit/ }));
    await userEvent.selectOptions(await within(dialog).findByLabelText(/^Date of the free visit/), "2026-10-26");
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Time slot/), "1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    api.resolveCase.mockRejectedValue(apiError(422, code, details));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Book the free visit and resolve/ }));
    expect(await within(dialog).findByText(words)).toBeInTheDocument();
    expect(within(dialog).queryByText(code)).toBeNull();
  });
});

describe("closing, reopening and withdrawing", () => {
  it("closes an active case with a reason the person picks", async () => {
    renderCase(caseDetail());
    api.updateCase.mockResolvedValue(caseDetail({ version: 6, status: "closed" }));
    await userEvent.click(await screen.findByRole("button", { name: "Close case" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close case" }));
    expect(await within(dialog).findByText("Choose a reason for closing the case.")).toBeInTheDocument();
    expect(api.updateCase).not.toHaveBeenCalled();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Reason/), "duplicate");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close case" }));
    await waitFor(() => expect(api.updateCase).toHaveBeenCalledWith(7, { status: "closed", close_reason: "duplicate" }, 5));
  });

  it("will not close a resolved case while its compensation has not reached the customer", async () => {
    const executed = compensation({ status: "executed", status_label: { ar: "تم المنح", en: "Given" }, settled_at: null, refund: { id: 3, ulid: "R3", status: "processing", status_label: { ar: "قيد المعالجة", en: "Processing" } } });
    renderCase(caseDetail({ status: "resolved", compensations: [executed], actions: { assign: true, reply: true, resolve: false, close: true, reopen: true, approve: false, reject: false, cancel_compensation: false } }));
    await userEvent.click(await screen.findByRole("button", { name: "Close case" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("The compensation has not reached the customer")).toBeInTheDocument();
    expect(within(dialog).getByText(/Refund was given but its status is still: Processing/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Close case" })).toBeDisabled();
  });

  it("reopens a resolved case only with a reason, and sends it", async () => {
    renderCase(caseDetail({ status: "resolved", actions: { assign: true, reply: true, resolve: false, close: true, reopen: true, approve: false, reject: false, cancel_compensation: false } }));
    api.updateCase.mockResolvedValue(caseDetail({ version: 6 }));
    await userEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reopen" }));
    expect(await within(dialog).findByText("Write why the case is being reopened.")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Why is it reopened/), "The customer called again");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(api.updateCase).toHaveBeenCalledWith(7, { status: "in_review", reason: "The customer called again" }, 5));
  });

  it("withdraws a proposal that still waits, with its own version", async () => {
    const pending = compensation({ version: 3 });
    renderCase(caseDetail({ compensations: [pending], pending_resolution: { outcome: "partial", resolution: "Half is refunded.", compensation_id: 12, requested_by: 5, requested_at: "2026-10-23T15:30:00+00:00" }, actions: { assign: true, reply: true, resolve: false, close: true, reopen: false, approve: false, reject: false, cancel_compensation: true } }));
    api.cancelCompensation.mockResolvedValue({ ...pending, status: "cancelled" });
    expect(await screen.findByText("The reply is held until the accountant decides")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Withdraw proposal" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), "Wrong visit");
    await userEvent.click(within(dialog).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(api.cancelCompensation).toHaveBeenCalledWith(12, "Wrong visit", 3));
  });
});

describe("the timed refresh", () => {
  const seconds = (n: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(n * 1000);
    });
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it("re-reads the case every 20 seconds as a background poll, and shows what changed", async () => {
    expect(CASE_REFRESH_MS).toBe(20_000);
    renderCase(caseDetail());
    await screen.findByRole("heading", { level: 1, name: /TC-4XQ8NM/ });
    expect(api.fetchCase.mock.calls).toEqual([[7]]);

    // The customer answered meanwhile.
    const answered = caseDetail({
      version: 6,
      customer_replied: true,
      messages: [...caseDetail().messages, { id: "01JD00000000000000000000M3", author_type: "customer", author: { id: null, name: "Laila Hassan" }, kind: "message", body: "It was the second bathroom.", is_internal: false, attachments: [], created_at: "2026-10-23T16:00:10+00:00" }],
    });
    api.fetchCase.mockResolvedValue(answered);
    await seconds(20);
    expect(await screen.findByText("It was the second bathroom.")).toBeInTheDocument();
    expect(api.fetchCase.mock.calls).toEqual([[7], [7, { background: true }]]);
  });

  it("a poll never changes an open resolve dialog: it still sends the version it opened with", async () => {
    renderCase(caseDetail());
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await screen.findByRole("button", { name: "Resolve" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText(/^Outcome/), "upheld");
    await user.type(within(dialog).getByLabelText(/^Reply to the customer/), "Sorry.");
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));

    expect(screen.queryByText("Customer replied")).toBeNull();
    api.fetchCase.mockResolvedValue(caseDetail({ version: 6, customer_replied: true }));
    await seconds(20);
    await waitFor(() => expect(api.fetchCase).toHaveBeenCalledTimes(2));
    // The page behind shows the newer case; the dialog is the same one, on its own copy.
    expect(await screen.findByText("Customer replied")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBe(dialog);

    api.resolveCase.mockResolvedValue({ data: caseDetail({ version: 7 }), meta: { result: "resolved" } });
    await user.click(within(dialog).getByRole("button", { name: "Send reply and resolve" }));
    await waitFor(() => expect(api.resolveCase).toHaveBeenCalledTimes(1));
    expect(api.resolveCase.mock.calls[0][2]).toBe(5);
  });
});

describe("a payment link", () => {
  it("opens A09's payment page by the payment's numeric id (P5-F161, P5-Q129), not a search by its ULID", async () => {
    renderCase(caseDetail({ payment: { ...caseDetail().payment!, id: 812, ulid: "01jd0000000000000000000812" } }), [...COORDINATOR, "payments.view"]);
    const link = await screen.findByRole("link", { name: "Open the payment in finance" });
    expect(link).toHaveAttribute("href", "/admin/finance/payments/812");
  });

  it("is not offered to staff without the payments permission (the API sends no link)", async () => {
    renderCase(caseDetail({ payment: { ...caseDetail().payment!, link: null } }));
    await screen.findByRole("heading", { level: 3, name: "Payment" });
    expect(screen.queryByRole("link", { name: "Open the payment in finance" })).toBeNull();
  });
});
