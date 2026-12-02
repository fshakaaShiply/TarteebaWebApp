import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import { IdempotencyKeys, newIdempotencyKey } from "@/lib/admin/idempotency";
import { adminKeys } from "@/lib/admin/keys";
import { subscriptionKeys } from "@/lib/admin/subscriptions/keys";
import type { AdminPaymentDetail, AdminRefundRow, RefundReason } from "@/lib/admin/types";
import { renderWithProviders } from "@/test/render";
import { PaymentDetailScreen } from "./PaymentDetailScreen";
import { RefundDialog } from "./RefundDialog";

const api = { createRefund: vi.fn(), fetchPayment: vi.fn(), fetchRefundReasons: vi.fn() };
vi.mock("@/lib/admin/endpoints", () => ({
  createRefund: (...a: unknown[]) => api.createRefund(...a),
  fetchPayment: (...a: unknown[]) => api.fetchPayment(...a),
  fetchRefundReasons: (...a: unknown[]) => api.fetchRefundReasons(...a),
}));

// Whether the customer balance is on (the public config): off by owner ruling, so by default the dialog offers the card only.
const walletApi = { fetchWalletEnabled: vi.fn() };
vi.mock("@/lib/admin/finance/endpoints", () => ({ fetchWalletEnabled: (...a: unknown[]) => walletApi.fetchWalletEnabled(...a) }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// GET /admin/refund-reasons (shape and labels from the API contract): staff reasons, then the system-only one.
const REASONS: RefundReason[] = [
  { code: "customer_cancellation", label: { ar: "إلغاء من العميل حسب السياسة", en: "Customer cancellation per policy" }, selectable: true, requires_text: false },
  { code: "complaint_compensation", label: { ar: "تعويض شكوى", en: "Complaint compensation" }, selectable: true, requires_text: false },
  { code: "other", label: { ar: "سبب آخر", en: "Other" }, selectable: true, requires_text: true },
  { code: "price_difference", label: { ar: "فرق السعر بعد تعديل الحجز", en: "Price difference after a booking change" }, selectable: false, requires_text: false },
];

const refund = (over: Partial<AdminRefundRow> = {}): AdminRefundRow => ({
  id: 3,
  ulid: "01R3",
  amount_fils: 18000,
  currency: "AED",
  status: "processing",
  status_label: { ar: "قيد المعالجة", en: "Processing" },
  reason_code: "complaint_compensation",
  reason_label: { ar: "تعويض شكوى", en: "Complaint compensation" },
  reason_text: null,
  requested_by: { type: "staff", id: 4, name: "Test Accountant" },
  gateway: "fake",
  gateway_refund_ref: null,
  failure_code: null,
  failure_message: null,
  credit_note_id: null,
  credit_note: null,
  estimated_arrival_text: { ar: "خلال 5 إلى 10 أيام عمل", en: "within 5 to 10 business days" },
  needs_review: false,
  destination: "card",
  context: null,
  review: { reason: null, reason_label: null, cleared_at: null, cleared_by: null, note: null },
  version: 1,
  created_at: "2026-10-23T17:40:00+00:00",
  submitted_at: "2026-10-23T17:40:00+00:00",
  succeeded_at: null,
  failed_at: null,
  last_checked_at: null,
  payment: { id: 9, ulid: "01m5mxexxwvwpdgwypmp1b0f25", status: "captured", gateway_payment_ref: "fpay_0dc4e2ad", payable_type: "booking", payable_id: 9 },
  customer: null,
  ...over,
});

const payment = (over: Partial<AdminPaymentDetail> = {}): AdminPaymentDetail => ({
  id: 9,
  ulid: "01m5mxexxwvwpdgwypmp1b0f25",
  customer: { id: 2, ulid: "01C2", name: "Omar Khalid", phone: "+971500000002" },
  payable: { type: "booking", id: 9, public_id: "01B9", reference: "TRB-7K2Q9M", subscription: null, parent: null },
  gateway: "fake",
  gateway_payment_ref: "fpay_0dc4e2ad",
  method: "card",
  card: { brand: "visa", brand_label: "Visa", last4: "4242", label: "Visa •••• 4242", payment_method_id: null },
  intent: "authorize",
  status: "captured",
  status_label: { ar: "تم الدفع", en: "Paid" },
  currency: "AED",
  amount_fils: 24000,
  vat_fils: 1143,
  discount_fils: 0,
  net_fils: 22857,
  captured_fils: 24000,
  refunded_fils: 0,
  fee_fils: null,
  net_settled_fils: null,
  invoice: {
    id: 318,
    number: "INV-2026-000318",
    status: "issued",
    status_label: { ar: "مدفوعة", en: "Paid" },
    issue_date: "2026-10-23",
    total_fils: 24000,
    credited_fils: 0,
    currency: "AED",
  },
  needs_review: false,
  attempts: 1,
  failure_code: null,
  created_at: "2026-10-23T17:38:11+00:00",
  authorized_at: "2026-10-23T17:38:11+00:00",
  captured_at: "2026-10-23T17:38:19+00:00",
  voided_at: null,
  version: 5,
  refundable_fils: 24000,
  three_ds_status: null,
  failure_message: null,
  gateway_session_ref: "fses_2d07",
  verifying_since: null,
  review_reason: null,
  review_reason_label: null,
  void_reason: null,
  review: { needs_review: false, reason: null, reason_label: null, cleared_at: null, cleared_by: null, note: null },
  disputed_fils: 0,
  reconciliation: [],
  void_reason_label: null,
  updated_at: "2026-10-23T17:38:19+00:00",
  events: [
    {
      id: 28,
      source: "call",
      type: "call.capture",
      outcome: "applied",
      provider_event_id: null,
      signature_valid: null,
      received_at: "2026-10-23T17:38:19+00:00",
      processed_at: "2026-10-23T17:38:19+00:00",
      payload: { raw: { status: "captured", amount_fils: 24000 } },
    },
  ],
  refunds: [],
  ...over,
});

function openDialog(p = payment()) {
  const onClose = vi.fn();
  // The payment page owns the key store (it outlives the dialog).
  const keys = new IdempotencyKeys(newIdempotencyKey, { holdAfterUnknown: true });
  renderWithProviders(<RefundDialog payment={p} keys={keys} onClose={onClose} />, { permissions: ["payments.view", "refunds.create"] });
  return { onClose, user: userEvent.setup() };
}

async function fill(user: ReturnType<typeof userEvent.setup>, amount: string, reason = "complaint_compensation") {
  const field = screen.getByLabelText(/Amount to refund/);
  await user.clear(field);
  await user.type(field, amount);
  // The reasons arrive from GET /admin/refund-reasons.
  await waitFor(() => expect(screen.getByLabelText(/^Reason/)).toBeEnabled());
  await user.selectOptions(screen.getByLabelText(/^Reason/), reason);
}

async function fillAndReview(user: ReturnType<typeof userEvent.setup>, amount: string, reason = "complaint_compensation") {
  await fill(user, amount, reason);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

const consoleError = vi.spyOn(console, "error");

describe("RefundDialog", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.fetchRefundReasons.mockResolvedValue(REASONS);
    walletApi.fetchWalletEnabled.mockReset();
    walletApi.fetchWalletEnabled.mockResolvedValue(false);
    consoleError.mockClear();
  });
  afterEach(() => {
    expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/MISSING_MESSAGE/);
  });

  it("never asks for more than is left, then confirms the exact amount and sends it in fils", async () => {
    api.createRefund.mockResolvedValue(refund());
    const { user, onClose } = openDialog();
    // Starts at the whole refundable amount; the reason must be chosen.
    expect(screen.getByLabelText(/Amount to refund/)).toHaveValue("240.00");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Choose the reason for the refund.")).toBeInTheDocument();

    await fillAndReview(user, "240.01");
    expect(await screen.findByText("At most AED 240.00 can be refunded.")).toBeInTheDocument();
    expect(api.createRefund).not.toHaveBeenCalled();

    await fillAndReview(user, "180");
    const dialog = await screen.findByRole("dialog", { name: "Confirm the refund" });
    expect(dialog).toHaveTextContent("RefundAED 180.00");
    expect(dialog).toHaveTextContent("Left to refund afterwardsAED 60.00");
    expect(dialog).toHaveTextContent("Complaint compensation");
    expect(api.createRefund).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Refund AED 180.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    const [paymentId, payload, key] = api.createRefund.mock.calls[0];
    expect(paymentId).toBe(9);
    expect(payload).toEqual({ amount_fils: 18000, reason_code: "complaint_compensation", reason_text: null });
    expect(key).toMatch(UUID);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // The toast states the provider's status, not "refunded", and a refund still processing is not a success yet.
    const toast = await screen.findByText("Refund of AED 180.00 sent. Provider status: Processing.");
    expect(toast.parentElement).toHaveClass("bg-info-50");
  });

  it("marks A08 (a period's refunded and refundable amounts) and the bookings stale after a refund", async () => {
    api.createRefund.mockResolvedValue(refund());
    const onClose = vi.fn();
    const keys = new IdempotencyKeys(newIdempotencyKey, { holdAfterUnknown: true });
    const { queryClient } = renderWithProviders(<RefundDialog payment={payment()} keys={keys} onClose={onClose} />, { permissions: ["payments.view", "refunds.create"] });
    // A subscription page loaded a moment ago (the app-wide staleTime is 30 s): it must not come back from the cache.
    queryClient.setQueryData(subscriptionKeys.detail(31), { id: 31 });
    queryClient.setQueryData(adminKeys.booking(9), { id: 9 });
    const user = userEvent.setup();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(queryClient.getQueryState(subscriptionKeys.detail(31))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(adminKeys.booking(9))?.isInvalidated).toBe(true);
  });

  it("uses the success tone only when the provider reports the refund done", async () => {
    api.createRefund.mockResolvedValue(refund({ status: "succeeded", status_label: { ar: "تم الاسترداد", en: "Refunded" } }));
    const { user } = openDialog();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    const toast = await screen.findByText("Refund of AED 180.00 sent. Provider status: Refunded.");
    expect(toast.parentElement).toHaveClass("bg-sage-100");
  });

  it("keeps the dialog open with the provider's message when the provider declines at once (201, failed)", async () => {
    api.createRefund.mockResolvedValue(
      refund({ status: "failed", status_label: { ar: "تعذر الاسترداد", en: "Refund failed" }, failure_code: "card_expired", failure_message: "The card has expired." }),
    );
    const { user, onClose } = openDialog();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));

    const form = await screen.findByRole("dialog", { name: "Refund this payment" });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("The provider declined the refund of AED 180.00");
    expect(alert).toHaveTextContent("The card has expired.");
    expect(alert).toHaveTextContent("No money was refunded. Provider status: Refund failed. (card_expired)");
    expect(onClose).not.toHaveBeenCalled();
    // Back on the form, no success message anywhere.
    expect(screen.getByRole("dialog", { name: "Refund this payment" })).toBeInTheDocument();
    expect(screen.queryByText(/sent\. Provider status/)).not.toBeInTheDocument();
  });

  it("never sends the refund from a double-click on Continue", async () => {
    api.createRefund.mockResolvedValue(refund());
    const { user } = openDialog();
    await fill(user, "180");
    await user.dblClick(screen.getByRole("button", { name: "Continue" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm the refund" });
    // In a browser the second click lands on what now sits where Continue was: the Refund button. It is the click's
    // second of a double-click (detail 2), which never refunds.
    fireEvent.click(within(dialog).getByRole("button", { name: "Refund AED 180.00" }), { detail: 2 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.createRefund).not.toHaveBeenCalled();
    // Focus is on the summary, not on the Refund button.
    expect(document.activeElement).toHaveTextContent("Left to refund afterwards");
    expect(document.activeElement).not.toBe(within(dialog).getByRole("button", { name: "Refund AED 180.00" }));
  });

  it("stays open when the second click of a double-click lands outside the shorter confirm step", async () => {
    // The page behind the modal has pointer-events: none, so this user's check is off (for the click outside). The click
    // goes to a fresh element: user-event caches an earlier check on document.body even with the check off.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const onClose = vi.fn();
    const keys = new IdempotencyKeys(newIdempotencyKey, { holdAfterUnknown: true });
    renderWithProviders(<RefundDialog payment={payment()} keys={keys} onClose={onClose} />, { permissions: ["payments.view", "refunds.create"] });
    await fillAndReview(user, "180");
    await screen.findByRole("dialog", { name: "Confirm the refund" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const outside = document.body.appendChild(document.createElement("div"));
    await user.click(outside);
    outside.remove();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Confirm the refund" })).toBeInTheDocument();
  });

  it("never sends the refund from pressing Enter twice on Continue", async () => {
    api.createRefund.mockResolvedValue(refund());
    const { user } = openDialog();
    await fill(user, "180");
    screen.getByRole("button", { name: "Continue" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("dialog", { name: "Confirm the refund" });
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(api.createRefund).not.toHaveBeenCalled();
    // A deliberate activation of the Refund button still works.
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
  });

  it("goes back to the amount from the confirmation", async () => {
    const { user } = openDialog();
    await fillAndReview(user, "180");
    await user.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByLabelText(/Amount to refund/)).toHaveFocus());
    expect(screen.getByLabelText(/Amount to refund/)).toHaveValue("180");
  });

  it("shows a customer without a name by phone, isolated left to right", async () => {
    const { user } = openDialog(payment({ customer: { id: 2, ulid: "01C2", name: "", phone: "+971500000002" } }));
    await fillAndReview(user, "180");
    const phone = within(await screen.findByRole("dialog", { name: "Confirm the refund" })).getByText("+971500000002");
    expect(phone.tagName).toBe("BDI");
    expect(phone).toHaveAttribute("dir", "ltr");
  });

  it("needs a note for other", async () => {
    const { user } = openDialog();
    await fillAndReview(user, "50", "other");
    expect(await screen.findByText("Explain the reason in a note.")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Note/), "Agreed by phone");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("dialog", { name: "Confirm the refund" })).toHaveTextContent("“Agreed by phone”");
  });

  it("offers only the API's selectable reasons, by the API's labels, and asks for a note when the reason requires one", async () => {
    // The API decides which reasons need a note: here a customer cancellation does.
    api.fetchRefundReasons.mockResolvedValue(REASONS.map((r) => (r.code === "customer_cancellation" ? { ...r, requires_text: true } : r)));
    api.createRefund.mockResolvedValue(refund());
    const { user } = openDialog();
    const select = screen.getByLabelText(/^Reason/);
    await waitFor(() => expect(select).toBeEnabled());
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason",
      "Customer cancellation per policy",
      "Complaint compensation",
      "Other",
    ]);
    expect(screen.getByLabelText(/^Note/)).not.toBeRequired();

    await fillAndReview(user, "50", "customer_cancellation");
    expect(await screen.findByText("Explain the reason in a note.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Note/)).toBeRequired();
    await user.type(screen.getByLabelText(/^Note/), "Cancelled two days ahead");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm the refund" });
    expect(dialog).toHaveTextContent("ReasonCustomer cancellation per policy");
    await user.click(within(dialog).getByRole("button", { name: "Refund AED 50.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    expect(api.createRefund.mock.calls[0][1]).toEqual({ amount_fils: 5000, reason_code: "customer_cancellation", reason_text: "Cancelled two days ahead" });
  });

  it("says when the reasons couldn't be loaded and loads them again", async () => {
    api.fetchRefundReasons.mockReset().mockRejectedValueOnce(AdminApiError.network()).mockResolvedValue(REASONS);
    const { user } = openDialog();
    expect(await screen.findByText("The refund reasons couldn't be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("option", { name: "Complaint compensation" })).toBeInTheDocument();
    expect(screen.queryByText("The refund reasons couldn't be loaded")).not.toBeInTheDocument();
  });

  it("retries a lost answer with the same Idempotency-Key and the same request", async () => {
    api.createRefund.mockRejectedValueOnce(new AdminApiError(502, { code: "BAD_GATEWAY", message: "", details: {} })).mockResolvedValueOnce(refund());
    const { user, onClose } = openDialog();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    expect(await screen.findByText("We don't know yet whether the refund was sent")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(2));
    const [first, second] = api.createRefund.mock.calls;
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toEqual(first[1]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("keeps the key after an unknown outcome even when the amount changes, so the customer is never refunded twice", async () => {
    api.createRefund
      .mockRejectedValueOnce(AdminApiError.network())
      .mockRejectedValueOnce(new AdminApiError(422, { code: "IDEMPOTENCY_KEY_REUSED", message: "", details: {} }))
      .mockResolvedValueOnce(refund());
    const { user } = openDialog();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await screen.findByText("We don't know yet whether the refund was sent");

    // The accountant goes back and asks for less: the same key goes with it, and the API says the first one arrived.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await fillAndReview(user, "100");
    await user.click(screen.getByRole("button", { name: "Refund AED 100.00" }));
    expect(await screen.findByText("The first attempt was received")).toBeInTheDocument();
    const [first, second] = api.createRefund.mock.calls;
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toMatchObject({ amount_fils: 10000 });

    // Showing the earlier refund sends exactly the first request again.
    await user.click(screen.getByRole("button", { name: "Show the refund of AED 180.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(3));
    expect(api.createRefund.mock.calls[2][2]).toBe(first[2]);
    expect(api.createRefund.mock.calls[2][1]).toEqual({ amount_fils: 18000, reason_code: "complaint_compensation", reason_text: null });
  });

  it("takes the API's refundable amount when another refund got there first", async () => {
    api.createRefund.mockRejectedValue(new AdminApiError(422, { code: "REFUND_AMOUNT_INVALID", message: "", details: { refundable_fils: 6000 } }));
    const { user } = openDialog();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    expect(await screen.findByText("At most AED 60.00 can be refunded.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Refund this payment" })).toBeInTheDocument();
  });
});

describe("PaymentDetailScreen", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.fetchRefundReasons.mockResolvedValue(REASONS);
    window.sessionStorage.clear();
  });

  it("shows the amounts, the provider's refund status and the event log; Refund needs refunds.create", async () => {
    api.fetchPayment.mockResolvedValue(payment({ refunds: [refund()], refundable_fils: 6000, status: "partially_refunded" }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("fpay_0dc4e2ad");
    // Two decimals throughout, like the printed invoice (P2-35).
    expect(screen.getByText("Left to refund").nextSibling).toHaveTextContent("AED 60.00");
    expect(screen.getByText("Amount (VAT included)").nextSibling).toHaveTextContent("AED 240.00");
    expect(screen.getByText("VAT").nextSibling).toHaveTextContent("AED 11.43");
    expect(screen.getByText("Processing")).toBeInTheDocument();
    expect(screen.getByText("Expected within 5 to 10 business days")).toBeInTheDocument();
    expect(screen.getByText("call.capture")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refund" })).not.toBeInTheDocument();
  });

  it("names the booking by its reference in the header and the payer card, linked for bookings.view", async () => {
    api.fetchPayment.mockResolvedValue(payment());
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "bookings.view"] });
    const header = (await screen.findByRole("heading", { level: 1 })).closest("section")!;
    expect(within(header).getByRole("link", { name: "Booking TRB-7K2Q9M" })).toHaveAttribute("href", "/admin/bookings/9");
    expect(screen.getAllByRole("link", { name: "Booking TRB-7K2Q9M" })).toHaveLength(2);
  });

  it("falls back to the booking's id without a reference, and links nothing without bookings.view", async () => {
    api.fetchPayment.mockResolvedValue(payment({ payable: { type: "booking", id: 9, public_id: null, reference: null, subscription: null, parent: null } }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    const header = (await screen.findByRole("heading", { level: 1 })).closest("section")!;
    expect(header).toHaveTextContent("Booking #9");
    expect(within(header).queryByRole("link", { name: /Booking/ })).not.toBeInTheDocument();
  });

  it("shows the payment's own tax invoice and links to it and to the invoices list filtered to this payment", async () => {
    api.fetchPayment.mockResolvedValue(
      payment({
        invoice: {
          id: 318,
          number: "INV-2026-000318",
          status: "credited_partial",
          status_label: { ar: "مستردة جزئيًا", en: "Partially refunded" },
          issue_date: "2026-10-23",
          total_fils: 24000,
          credited_fils: 6000,
          currency: "AED",
        },
      }),
    );
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    const card = (await screen.findByRole("heading", { name: "Tax invoice" })).closest("section")!;
    expect(within(card).getByRole("link", { name: "INV-2026-000318" })).toHaveAttribute("href", "/admin/finance/invoices/318");
    expect(card).toHaveTextContent("Partially refunded");
    expect(card).toHaveTextContent("Total (VAT included)AED 240.00");
    expect(card).toHaveTextContent("Credited by credit notesAED 60.00");
    expect(within(card).getByRole("link", { name: "Show in the tax invoices list" })).toHaveAttribute("href", "/admin/finance/invoices?payment_id=9");
  });

  it("points to the refused documents when a taken payment has no invoice yet", async () => {
    api.fetchPayment.mockResolvedValue(payment({ invoice: null }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    const card = (await screen.findByRole("heading", { name: "Tax invoice" })).closest("section")!;
    expect(card).toHaveTextContent("No tax invoice has been issued for this payment yet.");
    expect(within(card).getByRole("link", { name: "See whether it was refused" })).toHaveAttribute("href", "/admin/finance/billing-refusals?payment_id=9");
  });

  it("says an invoice comes with the capture while nothing was taken", async () => {
    api.fetchPayment.mockResolvedValue(payment({ invoice: null, status: "authorized", captured_fils: 0, captured_at: null, refundable_fils: 0 }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    expect(await screen.findByText("An invoice is issued once the payment is taken.")).toBeInTheDocument();
  });

  it("names each refund's credit note by its number", async () => {
    const creditNote = { id: 41, number: "CN-2026-000041", issue_date: "2026-10-23", total_fils: 18000 };
    api.fetchPayment.mockResolvedValue(payment({ refunds: [refund({ status: "succeeded", credit_note_id: 41, credit_note: creditNote })] }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    const link = await screen.findByRole("link", { name: "CN-2026-000041" });
    expect(link).toHaveAttribute("href", "/admin/finance/credit-notes/41");
    expect(link.parentElement).toHaveTextContent("Credit note CN-2026-000041");
  });

  it("says why the payment needs review in the API's words, keeping the code as detail", async () => {
    api.fetchPayment.mockResolvedValue(
      payment({
        needs_review: true,
        review_reason: "success_reported_for_voided_payment",
        // Words the web's own table never built for this code (it said "…بعد أن أصبحت حالتها «{status}»."): only the
        // API's label can put them on the page.
        review_reason_label: {
          ar: "وصل من المزود إشعار نجاح لدفعة سبق إلغاؤها.",
          en: "The provider sent a success notice for a payment that was already cancelled.",
        },
      }),
    );
    renderWithProviders(<PaymentDetailScreen id="9" />, { locale: "ar", permissions: ["payments.view"] });
    const notice = (await screen.findByText("تحتاج هذه الدفعة إلى مراجعة شخص من الفريق")).parentElement!;
    expect(notice).toHaveTextContent("السبب: وصل من المزود إشعار نجاح لدفعة سبق إلغاؤها.");
    expect(within(notice).getByText("success_reported_for_voided_payment")).toHaveAttribute("dir", "ltr");
  });

  it("says why a held amount was released in the API's words, with the code", async () => {
    api.fetchPayment.mockResolvedValue(
      payment({
        status: "voided",
        captured_fils: 0,
        captured_at: null,
        refundable_fils: 0,
        invoice: null,
        voided_at: "2026-10-23T18:00:00+00:00",
        // A code the web's own table never labelled (it read "Released automatically."), in the API's words.
        void_reason: "booking_alternative_declined",
        void_reason_label: { ar: "رفض العميل الموعد البديل المقترح.", en: "The customer declined the alternative time offered." },
      }),
    );
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    const fact = (await screen.findByText("Cancelled")).parentElement!;
    expect(fact).toHaveTextContent("The customer declined the alternative time offered.");
    expect(fact).not.toHaveTextContent("Released automatically.");
    expect(within(fact).getByText("booking_alternative_declined")).toHaveAttribute("dir", "ltr");
  });

  it("says no reason was recorded when the review has no code", async () => {
    api.fetchPayment.mockResolvedValue(payment({ needs_review: true }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view"] });
    expect(await screen.findByText("Reason: No reason was recorded. Check the event log below.")).toBeInTheDocument();
  });

  it("keeps a refund's key when the dialog is closed after an unknown outcome and opened again", async () => {
    api.fetchPayment.mockResolvedValue(payment());
    api.createRefund.mockRejectedValueOnce(AdminApiError.network()).mockResolvedValueOnce(refund());
    const user = userEvent.setup();
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "refunds.create"] });
    await user.click(await screen.findByRole("button", { name: "Refund" }));
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await screen.findByText("We don't know yet whether the refund was sent");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Refund" }));
    await user.click(await screen.findByRole("button", { name: "Send the earlier refund of AED 180.00 again" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(2));
    const [first, second] = api.createRefund.mock.calls;
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toEqual(first[1]);
  });

  it("keeps the dialog and the refund's key when the payment refresh after a lost refund fails too", async () => {
    // The backend that lost the refund's answer is still unreachable when the page refreshes the payment.
    api.fetchPayment.mockResolvedValueOnce(payment()).mockRejectedValueOnce(AdminApiError.network()).mockResolvedValue(payment());
    api.createRefund.mockRejectedValueOnce(AdminApiError.network()).mockResolvedValueOnce(refund());
    const user = userEvent.setup();
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "refunds.create"] });
    await user.click(await screen.findByRole("button", { name: "Refund" }));
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await screen.findByText("We don't know yet whether the refund was sent");
    await waitFor(() => expect(api.fetchPayment).toHaveBeenCalledTimes(2));

    // The page says the refresh failed but stays, with the dialog and its unknown-outcome notice.
    expect(await screen.findByText("This payment couldn't be refreshed. What you see may be out of date.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Confirm the refund" })).toHaveTextContent("We don't know yet whether the refund was sent");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(2));
    const [first, second] = api.createRefund.mock.calls;
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toEqual(first[1]);
  });

  it("offers the same refund again after a reload when its answer never arrived", async () => {
    api.fetchPayment.mockResolvedValue(payment());
    api.createRefund.mockRejectedValueOnce(AdminApiError.network()).mockResolvedValueOnce(refund());
    const user = userEvent.setup();
    const first = renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "refunds.create"] });
    await user.click(await screen.findByRole("button", { name: "Refund" }));
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await screen.findByText("We don't know yet whether the refund was sent");
    first.unmount();

    // The accountant reloads the page (same tab) and opens the refund again.
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "refunds.create"] });
    await user.click(await screen.findByRole("button", { name: "Refund" }));
    await user.click(await screen.findByRole("button", { name: "Send the earlier refund of AED 180.00 again" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(2));
    const [before, after] = api.createRefund.mock.calls;
    expect(after[2]).toBe(before[2]);
    expect(after[1]).toEqual(before[1]);
  });

  it("offers Refund to refunds.create only while money is left", async () => {
    api.fetchPayment.mockResolvedValue(payment({ refundable_fils: 0, status: "refunded" }));
    renderWithProviders(<PaymentDetailScreen id="9" />, { permissions: ["payments.view", "refunds.create"] });
    expect(await screen.findByRole("button", { name: "Refund" })).toBeDisabled();
    expect(screen.getByText("Only a payment that has been taken, with money left to refund, can be refunded.")).toBeInTheDocument();
  });
});

describe("RefundDialog destination (Phase 5)", () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.fetchRefundReasons.mockResolvedValue(REASONS);
    walletApi.fetchWalletEnabled.mockReset();
    consoleError.mockClear();
  });
  afterEach(() => {
    expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/MISSING_MESSAGE/);
  });

  it("offers the card only, and sends no destination, while the customer balance is off", async () => {
    walletApi.fetchWalletEnabled.mockResolvedValue(false);
    api.createRefund.mockResolvedValue(refund());
    const { user } = openDialog();
    await fillAndReview(user, "180");
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    expect(api.createRefund.mock.calls[0][1]).toEqual({ amount_fils: 18000, reason_code: "complaint_compensation", reason_text: null });
  });

  it("offers the card or the balance once the balance is on, and names the destination in the confirmation", async () => {
    walletApi.fetchWalletEnabled.mockResolvedValue(true);
    api.createRefund.mockResolvedValue(refund({ destination: "wallet", gateway: "wallet" }));
    const { user } = openDialog();
    const card = await screen.findByRole("radio", { name: /To the customer's card/ });
    const balance = screen.getByRole("radio", { name: /Tarteeba balance/ });
    expect(card).toBeChecked();
    await user.click(balance);
    await fillAndReview(user, "180");
    const dialog = await screen.findByRole("dialog", { name: "Confirm the refund" });
    expect(dialog).toHaveTextContent("Where the money goesTo the customer's Tarteeba balance");
    expect(dialog).toHaveTextContent("the balance is credited at once");
    await user.click(within(dialog).getByRole("button", { name: "Refund AED 180.00 to the balance" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    expect(api.createRefund.mock.calls[0][1]).toEqual({ amount_fils: 18000, reason_code: "complaint_compensation", reason_text: null, destination: "wallet" });
  });

  it("sends destination card when the card is chosen with the balance on", async () => {
    walletApi.fetchWalletEnabled.mockResolvedValue(true);
    api.createRefund.mockResolvedValue(refund());
    const { user } = openDialog();
    await screen.findByRole("radio", { name: /To the customer's card/ });
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    expect(api.createRefund.mock.calls[0][1].destination).toBe("card");
  });

  it("sends a payment the customer paid from the balance back to the balance, without a choice", async () => {
    walletApi.fetchWalletEnabled.mockResolvedValue(true);
    api.createRefund.mockResolvedValue(refund({ destination: "wallet", gateway: "wallet" }));
    const { user } = openDialog(payment({ method: "wallet", card: null }));
    expect(await screen.findByText("The customer paid this from their Tarteeba balance, so the refund goes back to the balance.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await fillAndReview(user, "180");
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00 to the balance" }));
    await waitFor(() => expect(api.createRefund).toHaveBeenCalledTimes(1));
    expect(api.createRefund.mock.calls[0][1].destination).toBe("wallet");
  });

  it("says in words when the balance is off or the account is closing", async () => {
    walletApi.fetchWalletEnabled.mockResolvedValue(true);
    const { user } = openDialog();
    await screen.findByRole("radio", { name: /To the customer's card/ });
    await user.click(screen.getByRole("radio", { name: /Tarteeba balance/ }));
    await fillAndReview(user, "180");
    api.createRefund.mockRejectedValueOnce(new AdminApiError(409, { code: "WALLET_DISABLED", message: "x", details: {} }));
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00 to the balance" }));
    expect(await screen.findByText("The customer balance is switched off, so nothing can be credited to it.")).toBeInTheDocument();
    api.createRefund.mockRejectedValueOnce(new AdminApiError(409, { code: "ACCOUNT_CLOSING", message: "x", details: {} }));
    await user.click(screen.getByRole("button", { name: "Refund AED 180.00 to the balance" }));
    expect(await screen.findByText("This customer's account is being closed, so nothing can be credited to the balance.")).toBeInTheDocument();
  });
});
