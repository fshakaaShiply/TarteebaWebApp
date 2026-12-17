import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import type { AdminCreditNoteDetail, AdminInvoice, AdminPayment, AdminRefundRow, BillingRefusal, FinanceSummary, RefundReason } from "@/lib/admin/types";
import { AdminZoneProvider } from "@/lib/admin/zone";
import { renderWithProviders } from "@/test/render";
import { BillingRefusalsScreen } from "./billing-refusals/BillingRefusalsScreen";
import { CreditNotesScreen } from "./credit-notes/CreditNotesScreen";
import { CreditNoteDetailScreen } from "./credit-notes/[id]/CreditNoteDetailScreen";
import { FinanceSummaryScreen } from "./FinanceSummaryScreen";
import { InvoicesScreen } from "./invoices/InvoicesScreen";
import { PaymentsScreen } from "./payments/PaymentsScreen";
import { RefundsScreen } from "./refunds/RefundsScreen";

// The page URL: useSearchParams follows history.replaceState like Next's own integration does.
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
    usePathname: () => "/admin/finance/payments",
    useSearchParams: () => useSyncExternalStore(url.subscribe, url.get, url.get),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  };
});

const api = {
  fetchPayments: vi.fn(),
  fetchRefunds: vi.fn(),
  fetchInvoices: vi.fn(),
  fetchCreditNotes: vi.fn(),
  fetchCreditNote: vi.fn(),
  fetchCreditNotePdf: vi.fn(),
  fetchBillingRefusals: vi.fn(),
  retryBillingRefusal: vi.fn(),
  fetchRefundReasons: vi.fn(),
  fetchFinanceSummary: vi.fn(),
  emailCreditNote: vi.fn(),
};
vi.mock("@/lib/admin/finance/endpoints", () => ({ emailCreditNote: (...a: unknown[]) => api.emailCreditNote(...a) }));
vi.mock("@/lib/admin/endpoints", () => ({
  fetchRefundReasons: (...a: unknown[]) => api.fetchRefundReasons(...a),
  fetchFinanceSummary: (...a: unknown[]) => api.fetchFinanceSummary(...a),
  fetchPayments: (...a: unknown[]) => api.fetchPayments(...a),
  fetchRefunds: (...a: unknown[]) => api.fetchRefunds(...a),
  fetchInvoices: (...a: unknown[]) => api.fetchInvoices(...a),
  fetchCreditNotes: (...a: unknown[]) => api.fetchCreditNotes(...a),
  fetchCreditNote: (...a: unknown[]) => api.fetchCreditNote(...a),
  fetchCreditNotePdf: (...a: unknown[]) => api.fetchCreditNotePdf(...a),
  fetchBillingRefusals: (...a: unknown[]) => api.fetchBillingRefusals(...a),
  retryBillingRefusal: (...a: unknown[]) => api.retryBillingRefusal(...a),
}));

const page = <T,>(rows: T[]) => ({ data: rows, meta: { current_page: 1, per_page: 25, total: rows.length, last_page: 1 } });

// Shapes from the local API (GET /admin/payments, /admin/refunds, /admin/invoices, /admin/credit-notes).
const paymentRow: AdminPayment = {
  id: 9,
  ulid: "01m5mxexxwvwpdgwypmp1b0f25",
  customer: { id: 2, ulid: "01C2", name: "Omar Khalid", phone: "+971500000002" },
  payable: { type: "booking", id: 9, public_id: "01B9", reference: "TRB-EBABPY", subscription: null, parent: null },
  gateway: "fake",
  gateway_payment_ref: "fpay_0dc4e2ad",
  method: "card",
  card: null,
  intent: "authorize",
  status: "partially_refunded",
  status_label: { ar: "مسترد جزئيًا", en: "Partially refunded" },
  currency: "AED",
  amount_fils: 12000,
  vat_fils: 571,
  discount_fils: 0,
  net_fils: 11429,
  captured_fils: 12000,
  refunded_fils: 3000,
  fee_fils: null,
  net_settled_fils: null,
  invoice: {
    id: 5,
    number: "INV-2026-000005",
    status: "credited_partial",
    status_label: { ar: "مستردة جزئيًا", en: "Partially refunded (invoice)" },
    issue_date: "2026-10-23",
    total_fils: 12000,
    credited_fils: 3000,
    currency: "AED",
  },
  needs_review: true,
  attempts: 1,
  failure_code: null,
  created_at: "2026-10-23T17:38:11+00:00",
  authorized_at: null,
  captured_at: null,
  voided_at: null,
};

const refundRow: AdminRefundRow = {
  id: 3,
  ulid: "01R3",
  amount_fils: 3000,
  currency: "AED",
  status: "processing",
  status_label: { ar: "قيد المعالجة", en: "Processing" },
  reason_code: "goodwill",
  reason_label: { ar: "بادرة حسن نية", en: "Goodwill gesture" },
  reason_text: null,
  requested_by: { type: "staff", id: 4, name: "Test Accountant" },
  gateway: "fake",
  gateway_refund_ref: "fref_1",
  failure_code: null,
  failure_message: null,
  credit_note_id: 3,
  credit_note: { id: 3, number: "CN-2026-000003", issue_date: "2026-10-23", total_fils: 3000 },
  estimated_arrival_text: { ar: "خلال 5 إلى 10 أيام عمل", en: "within 5 to 10 business days" },
  needs_review: false,
  destination: "card",
  context: null,
  review: { reason: null, reason_label: null, cleared_at: null, cleared_by: null, note: null },
  version: 1,
  created_at: "2026-10-23T18:00:00+00:00",
  submitted_at: "2026-10-23T18:00:00+00:00",
  succeeded_at: null,
  failed_at: null,
  last_checked_at: null,
  payment: { id: 9, ulid: "01m5mxexxwvwpdgwypmp1b0f25", status: "partially_refunded", gateway_payment_ref: "fpay_0dc4e2ad", payable_type: "booking", payable_id: 9 },
  customer: { id: 2, ulid: "01C2", name: "Omar Khalid", phone: "+971500000002" },
};

const invoiceRow: AdminInvoice = {
  id: 5,
  ulid: "01I5",
  number: "INV-2026-000005",
  status: "credited_partial",
  status_label: "Partially refunded",
  issue_reason: "capture",
  issue_date: "2026-10-23",
  supply_date: "2026-10-25",
  supply_date_to: null,
  issued_at: "2026-10-23T18:00:00+00:00",
  customer: { id: 2, ulid: "01C2", name: "Omar Khalid", phone: "+971500000002" },
  booking: { id: 10, reference: "TRB-EBABPY" },
  subscription: null,
  payment: { id: 9, ulid: "01P9", status: "partially_refunded", gateway_payment_ref: "fpay_1", captured_fils: 12000, refunded_fils: 3000 },
  subtotal_fils: 11429,
  discount_fils: 0,
  net_fils: 11429,
  vat_rate_bp: 500,
  vat_rate: "5%",
  vat_fils: 571,
  total_fils: 12000,
  credited_fils: 3000,
  currency: "AED",
  total_text: "AED 120.00",
  pdf_ready: true,
  emailed_at: null,
};

const creditNote: AdminCreditNoteDetail = {
  id: 3,
  ulid: "01N3",
  number: "CN-2026-000003",
  title: "Tax Credit Note",
  issue_date: "2026-10-23",
  issued_at: "2026-10-23T18:00:01+00:00",
  invoice: { id: 5, number: "INV-2026-000005", status: "credited_partial" },
  refund_id: 3,
  payment_id: 9,
  customer: { id: 2, ulid: "01C2", name: "Omar Khalid" },
  booking_reference: "TRB-EBABPY",
  subscription: null,
  // A reason configured on the API (refund reasons are a config list): the page shows the API's label, both languages.
  reason_code: "loyalty_credit",
  reason_label: { ar: "رصيد ولاء", en: "Loyalty credit" },
  reason: "Long-standing customer",
  net_fils: 2857,
  vat_rate_bp: 500,
  vat_rate: "5%",
  vat_fils: 143,
  total_fils: 3000,
  currency: "AED",
  total_text: "AED 30.00",
  pdf_ready: true,
  emailed_at: null,
  supplier: { name: "Tarteeba", address: "To be confirmed", trn: "To be confirmed", address_is_placeholder: true, trn_is_placeholder: true },
  lines: [{ line: 0, type: "service", code: "STANDARD_VISIT", description: "Cleaning visit (price per worker)", net_fils: 2857, vat_rate_bp: 500, vat_rate: "5%", vat_fils: 143, total_fils: 3000 }],
};

const refusal: BillingRefusal = {
  id: 1,
  document: "invoice",
  payment_id: 12,
  refund_id: null,
  problems: ["captured_amount_mismatch"],
  details: { booking_total_fils: 24000, captured_fils: 12000, pricing_basis: "booking" },
  attempts: 2,
  reported: true,
  first_refused_at: "2026-10-23T10:00:00+00:00",
  last_refused_at: "2026-10-23T11:00:00+00:00",
  retry_after: "2026-10-23T17:00:00+00:00",
  flagged_at: "2026-10-23T10:00:01+00:00",
};

// GET /admin/refund-reasons: staff reasons, then the one only the system records.
const reasons: RefundReason[] = [
  { code: "goodwill", label: { ar: "بادرة حسن نية", en: "Goodwill gesture" }, selectable: true, requires_text: false },
  { code: "other", label: { ar: "سبب آخر", en: "Other" }, selectable: true, requires_text: true },
  { code: "price_difference", label: { ar: "فرق السعر بعد تعديل الحجز", en: "Price difference after a booking change" }, selectable: false, requires_text: false },
];

// GET /admin/finance/summary as the API contract shows it (month to date, every zone).
const summary: FinanceSummary = {
  period: { from: "2026-10-01", to: "2026-10-19", days: 19, timezone: "Asia/Dubai" },
  zone: null,
  currency: "AED",
  generated_at: "2026-10-19T08:00:00+00:00",
  cards: {
    collected: { label: { ar: "المحصل (شامل الضريبة)", en: "Collected (incl. VAT)" }, amount_fils: 4824000, payments: 201 },
    vat: {
      label: { ar: "ضريبة القيمة المضافة", en: "VAT" },
      amount_fils: 229714,
      invoices: 199,
      invoiced_fils: 4824000,
      credited_fils: 6286,
      credit_notes: 6,
      net_fils: 223428,
    },
    refunds: { label: { ar: "الاستردادات", en: "Refunds" }, amount_fils: 132000, refunds: 6 },
    reconciliation_differences: { label: { ar: "فروقات التسوية", en: "Reconciliation differences" }, count: 0, available: false, latest_run: null },
    balance: { label: { ar: "الرصيد", en: "Balance" }, paid_from_balance_fils: 0, credited_to_balance_fils: 0, outstanding_fils: 0, available: false },
  },
};

const consoleError = vi.spyOn(console, "error");
let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchPayments.mockResolvedValue(page([paymentRow]));
  api.fetchRefunds.mockResolvedValue(page([refundRow]));
  api.fetchInvoices.mockResolvedValue(page([invoiceRow]));
  api.fetchCreditNotes.mockResolvedValue(page([creditNote]));
  api.fetchCreditNote.mockResolvedValue(creditNote);
  api.fetchBillingRefusals.mockResolvedValue(page([refusal]));
  api.fetchRefundReasons.mockResolvedValue(reasons);
  api.fetchFinanceSummary.mockResolvedValue(summary);
  consoleError.mockClear();
  replaceState = vi.spyOn(window.history, "replaceState").mockImplementation((_data, _unused, next) => url.set(String(next)));
});
afterEach(() => {
  replaceState.mockRestore();
  url.set("/");
  expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/MISSING_MESSAGE/);
});

describe("A09 payments list", () => {
  it("marks the data region ready once the first answer is shown, not before (PF7, performance §3.11)", async () => {
    const { container } = renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view"] });
    expect(container.querySelector("[data-ready=true]")).toBeNull();
    const shown = await screen.findByRole("link", { name: "fpay_0dc4e2ad" });
    expect(container.querySelector("[data-ready=true]")).toContainElement(shown);
  });

  it("reads its filters from the URL and lists each payment with the provider's status and amounts", async () => {
    url.set("/admin/finance/payments?status=partially_refunded&needs_review=1");
    renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view", "bookings.view"] });
    const link = await screen.findByRole("link", { name: "fpay_0dc4e2ad" });
    expect(link).toHaveAttribute("href", "/admin/finance/payments/9");
    expect(api.fetchPayments).toHaveBeenCalledWith({
      page: 1,
      perPage: 25,
      status: "partially_refunded",
      from: undefined,
      to: undefined,
      phone: undefined,
      payableType: undefined,
      needsReview: true,
      reference: undefined,
    });
    const row = link.closest("tr")!;
    expect(row).toHaveTextContent("Partially refunded");
    expect(row).toHaveTextContent("Needs review");
    expect(row).toHaveTextContent("AED 114.29");
    expect(row).toHaveTextContent("AED 5.71");
    // The booking by its reference, the invoice by its number and Billing's status label.
    expect(within(row).getByRole("link", { name: "Booking TRB-EBABPY" })).toHaveAttribute("href", "/admin/bookings/9");
    expect(within(row).getByRole("link", { name: "INV-2026-000005" })).toHaveAttribute("href", "/admin/finance/invoices/5");
    expect(row).toHaveTextContent("Partially refunded (invoice)");
  });

  it("links a subscription period payment to its subscription in A08 for the subscription permissions", async () => {
    const period = { type: "subscription_period", id: 77, public_id: null, reference: "TRS-7K2M9Q", subscription: { id: 31, reference: "TRS-7K2M9Q" } };
    api.fetchPayments.mockResolvedValue(page([{ ...paymentRow, invoice: null, payable: period }]));
    const { unmount } = renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view", "subscriptions.view"] });
    const row = (await screen.findByRole("link", { name: "fpay_0dc4e2ad" })).closest("tr")!;
    expect(within(row).getByRole("link", { name: "Subscription period TRS-7K2M9Q" })).toHaveAttribute("href", "/admin/subscriptions/31");
    unmount();
    // Without a subscription permission the reference is plain text.
    renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view", "bookings.view"] });
    const plain = (await screen.findByRole("link", { name: "fpay_0dc4e2ad" })).closest("tr")!;
    expect(plain).toHaveTextContent("Subscription period TRS-7K2M9Q");
    expect(within(plain).queryByRole("link", { name: /Subscription period/ })).not.toBeInTheDocument();
  });

  it("shows the subscription reference and supply period on a period invoice row, linked to the subscription itself", async () => {
    api.fetchInvoices.mockResolvedValue(
      page([
        {
          ...invoiceRow,
          supply_date: "2026-11-01",
          supply_date_to: "2026-11-28",
          booking: { id: null, reference: null },
          subscription: { id: 31, ulid: "01JBSUB", reference: "TRS-7K2M9Q", period: { start: "2026-11-01", end: "2026-11-28" } },
        },
      ]),
    );
    renderWithProviders(<InvoicesScreen />, { permissions: ["payments.view", "subscriptions.manage"] });
    const row = (await screen.findByRole("link", { name: "INV-2026-000005" })).closest("tr")!;
    expect(row).toHaveTextContent("Supply period: Sun, 1 Nov 2026 – Sat, 28 Nov 2026");
    // P4-248: the invoice names A08's numeric id, so the link opens the subscription, not a search of the list.
    expect(within(row).getByRole("link", { name: "TRS-7K2M9Q" })).toHaveAttribute("href", "/admin/subscriptions/31");
  });

  it("shows the booking's id without a reference, unlinked without bookings.view, and a dash before the invoice", async () => {
    api.fetchPayments.mockResolvedValue(
      page([
        { ...paymentRow, invoice: null, payable: { type: "booking", id: 9, public_id: null, reference: null } },
        { ...paymentRow, id: 10, gateway_payment_ref: "fpay_2", invoice: null, payable: { type: "wallet_topup", id: 4, public_id: null, reference: null } },
      ]),
    );
    renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view"] });
    const row = (await screen.findByRole("link", { name: "fpay_0dc4e2ad" })).closest("tr")!;
    expect(row).toHaveTextContent("Booking #9");
    expect(within(row).queryByRole("link", { name: /Booking/ })).not.toBeInTheDocument();
    expect(within(row).queryByRole("link", { name: /INV-/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "fpay_2" }).closest("tr")).toHaveTextContent("Wallet top-up #4");
  });

  it("writes a filter to the URL and waits for a phone search the API can use", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view"] });
    await screen.findByRole("link", { name: "fpay_0dc4e2ad" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Status" }), "refunded");
    expect(url.get().get("status")).toBe("refunded");
    await waitFor(() => expect(api.fetchPayments).toHaveBeenLastCalledWith(expect.objectContaining({ status: "refunded", page: 1 })));
    await user.type(screen.getByRole("searchbox", { name: "Customer phone" }), "05");
    expect(await screen.findByText(/Enter at least 4 digits/)).toBeInTheDocument();
    expect(api.fetchPayments).not.toHaveBeenCalledWith(expect.objectContaining({ phone: "05" }));
  });

  // P5-X67: the phone search takes the last four digits with their zeros and the national form; each screen says so.
  it("tells staff on payments, refunds and invoices that the last four digits and the national form both work, and sends 0001", async () => {
    const user = userEvent.setup();
    const payments = renderWithProviders(<PaymentsScreen />, { permissions: ["payments.view"] });
    await screen.findByRole("link", { name: "fpay_0dc4e2ad" });
    expect(screen.getByRole("searchbox", { name: "Customer phone" })).toHaveAccessibleDescription(/last 4 digits.*national form/);
    await user.type(screen.getByRole("searchbox", { name: "Customer phone" }), "0001");
    // Four digits as typed are a valid search: the API matches the number's last four digits, zeros included.
    await waitFor(() => expect(api.fetchPayments).toHaveBeenLastCalledWith(expect.objectContaining({ phone: "0001" })));
    expect(screen.queryByText(/Enter at least 4 digits/)).not.toBeInTheDocument();
    payments.unmount();
    const refunds = renderWithProviders(<RefundsScreen />, { permissions: ["refunds.create", "payments.view"] });
    expect(await screen.findByRole("searchbox", { name: "Customer phone" })).toHaveAccessibleDescription(/last 4 digits.*national form/);
    refunds.unmount();
    renderWithProviders(<InvoicesScreen />, { permissions: ["invoices.manage"] });
    expect(await screen.findByRole("searchbox", { name: "Search" })).toHaveAccessibleDescription(/last 4 digits.*national form/);
  });

  it("is for payments.view only", () => {
    renderWithProviders(<PaymentsScreen />, { permissions: ["invoices.manage"] });
    expect(screen.getByText("You don't have access to this page")).toBeInTheDocument();
    expect(api.fetchPayments).not.toHaveBeenCalled();
  });
});

describe("A09 refunds list", () => {
  it("shows the provider's status, the estimate while it is open, the reason and the credit note by its number", async () => {
    url.set("/admin/finance/refunds?payment_id=9");
    renderWithProviders(<RefundsScreen />, { permissions: ["refunds.create", "payments.view"] });
    const row = (await screen.findByRole("link", { name: "CN-2026-000003" })).closest("tr")!;
    expect(api.fetchRefunds).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 9, page: 1 }));
    expect(row).toHaveTextContent("Goodwill gesture");
    expect(screen.getByText("Showing payment #9 only.")).toBeInTheDocument();
    expect(row).toHaveTextContent("Processing");
    expect(row).toHaveTextContent("Expected within 5 to 10 business days");
    expect(row).toHaveTextContent("Test Accountant");
    expect(within(row).getByRole("link", { name: "CN-2026-000003" })).toHaveAttribute("href", "/admin/finance/credit-notes/3");
    expect(within(row).getByRole("link", { name: "fpay_0dc4e2ad" })).toHaveAttribute("href", "/admin/finance/payments/9");
  });

  it("shows the credit note's number unlinked to refunds.create alone", async () => {
    renderWithProviders(<RefundsScreen />, { permissions: ["refunds.create"] });
    const row = (await screen.findByText("CN-2026-000003")).closest("tr")!;
    expect(within(row).queryByRole("link", { name: "CN-2026-000003" })).not.toBeInTheDocument();
  });

  it("filters by every reason the API lists, the system-only ones too", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RefundsScreen />, { permissions: ["refunds.create", "payments.view"] });
    const select = screen.getByRole("combobox", { name: "Reason" });
    await screen.findByRole("option", { name: "Price difference after a booking change" });
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "All reasons",
      "Goodwill gesture",
      "Other",
      "Price difference after a booking change",
    ]);
    await user.selectOptions(select, "price_difference");
    expect(url.get().get("reason_code")).toBe("price_difference");
    await waitFor(() => expect(api.fetchRefunds).toHaveBeenLastCalledWith(expect.objectContaining({ reasonCode: "price_difference", page: 1 })));
  });

  it("says when the reasons can't be loaded and loads them again on request, while the list still shows", async () => {
    api.fetchRefundReasons.mockRejectedValueOnce(new AdminApiError(500, { code: "SERVER_ERROR", message: "", details: {} }));
    const user = userEvent.setup();
    renderWithProviders(<RefundsScreen />, { permissions: ["refunds.create", "payments.view"] });
    expect(await screen.findByText("The refund reasons couldn't be loaded")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "CN-2026-000003" })).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "Reason" });
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["All reasons"]);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await within(select).findByRole("option", { name: "Goodwill gesture" })).toBeInTheDocument();
    expect(screen.queryByText("The refund reasons couldn't be loaded")).not.toBeInTheDocument();
    expect(api.fetchRefundReasons).toHaveBeenCalledTimes(2);
  });

  it("holds the reason filter while the reasons load", async () => {
    let answer!: (value: RefundReason[]) => void;
    api.fetchRefundReasons.mockReturnValueOnce(new Promise<RefundReason[]>((resolve) => (answer = resolve)));
    renderWithProviders(<RefundsScreen />, { permissions: ["payments.view"] });
    const select = await screen.findByRole("combobox", { name: "Reason" });
    expect(select).toBeDisabled();
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Loading the reasons…"]);
    answer(reasons);
    expect(await within(select).findByRole("option", { name: "Goodwill gesture" })).toBeInTheDocument();
    expect(select).toBeEnabled();
    expect(within(select).getAllByRole("option")[0]).toHaveTextContent("All reasons");
  });

  it("keeps a reason from the URL that the API's list does not name", async () => {
    url.set("/admin/finance/refunds?reason_code=loyalty_credit");
    renderWithProviders(<RefundsScreen />, { permissions: ["payments.view"] });
    await screen.findByRole("option", { name: "Goodwill gesture" });
    expect(screen.getByRole("combobox", { name: "Reason" })).toHaveValue("loyalty_credit");
    expect(api.fetchRefunds).toHaveBeenCalledWith(expect.objectContaining({ reasonCode: "loyalty_credit" }));
  });
});

describe("A09 invoices and credit notes", () => {
  it("lists invoices with their status, totals and booking", async () => {
    renderWithProviders(<InvoicesScreen />, { permissions: ["invoices.manage"] });
    const link = await screen.findByRole("link", { name: "INV-2026-000005" });
    expect(link).toHaveAttribute("href", "/admin/finance/invoices/5");
    const row = link.closest("tr")!;
    expect(row).toHaveTextContent("Partially refunded");
    expect(row).toHaveTextContent("AED 120");
    expect(row).toHaveTextContent("AED 30");
    // Without bookings.view the reference is shown, not linked.
    expect(within(row).queryByRole("link", { name: "TRB-EBABPY" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Documents not issued" })).toHaveAttribute("href", "/admin/finance/billing-refusals");
  });


  // P5-C156: invoice and credit-note rows carry `customer.ulid`, so the customer opens her A07 profile from them.
  const CUSTOMER_ULID = "01JC0000000000000000000002";
  it("links the customer of an invoice row and of a credit note row to A07 by ULID, for customers.view", async () => {
    api.fetchInvoices.mockResolvedValue(page([{ ...invoiceRow, customer: { ...invoiceRow.customer, ulid: CUSTOMER_ULID } }]));
    api.fetchCreditNotes.mockResolvedValue(page([{ ...creditNote, customer: { ...creditNote.customer, ulid: CUSTOMER_ULID } }]));
    const first = renderWithProviders(<InvoicesScreen />, { permissions: ["invoices.manage", "customers.view"] });
    const invoiceRowEl = (await screen.findByRole("link", { name: "INV-2026-000005" })).closest("tr")!;
    expect(within(invoiceRowEl).getByRole("link", { name: "Omar Khalid" })).toHaveAttribute("href", `/admin/customers/${CUSTOMER_ULID}`);
    first.unmount();
    renderWithProviders(<CreditNotesScreen />, { permissions: ["payments.view", "customers.view"] });
    const noteRowEl = (await screen.findByRole("link", { name: "CN-2026-000003" })).closest("tr")!;
    expect(within(noteRowEl).getByRole("link", { name: "Omar Khalid" })).toHaveAttribute("href", `/admin/customers/${CUSTOMER_ULID}`);
  });

  it("shows the customer of an invoice or credit note as plain text without customers.view, or without a usable ULID", async () => {
    api.fetchInvoices.mockResolvedValue(page([{ ...invoiceRow, customer: { ...invoiceRow.customer, ulid: CUSTOMER_ULID } }]));
    const first = renderWithProviders(<InvoicesScreen />, { permissions: ["invoices.manage"] });
    const row = (await screen.findByRole("link", { name: "INV-2026-000005" })).closest("tr")!;
    expect(row).toHaveTextContent("Omar Khalid");
    expect(within(row).queryByRole("link", { name: "Omar Khalid" })).not.toBeInTheDocument();
    first.unmount();
    api.fetchCreditNotes.mockResolvedValue(page([{ ...creditNote, customer: { ...creditNote.customer, ulid: "not-a-ulid" } }]));
    renderWithProviders(<CreditNotesScreen />, { permissions: ["payments.view", "customers.view"] });
    const noteRow = (await screen.findByRole("link", { name: "CN-2026-000003" })).closest("tr")!;
    expect(within(noteRow).queryByRole("link", { name: "Omar Khalid" })).not.toBeInTheDocument();
  });

  it("lists one payment's invoices from a payment page link, until the filter is cleared", async () => {
    const user = userEvent.setup();
    url.set("/admin/finance/invoices?payment_id=9");
    renderWithProviders(<InvoicesScreen />, { permissions: ["payments.view"] });
    await screen.findByRole("link", { name: "INV-2026-000005" });
    expect(api.fetchInvoices).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 9, page: 1 }));
    expect(screen.getByText("Showing the invoices of payment #9 only.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all invoices" }));
    expect(url.get().get("payment_id")).toBeNull();
    await waitFor(() => expect(api.fetchInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ paymentId: undefined })));
  });

  it("lists credit notes against their invoice, with the refund's reason", async () => {
    renderWithProviders(<CreditNotesScreen />, { permissions: ["payments.view"] });
    const link = await screen.findByRole("link", { name: "CN-2026-000003" });
    const row = link.closest("tr")!;
    expect(within(row).getByRole("link", { name: "INV-2026-000005" })).toHaveAttribute("href", "/admin/finance/invoices/5");
    // The API's reason_label, never the code.
    expect(row).toHaveTextContent("Loyalty credit");
    expect(row).not.toHaveTextContent("loyalty_credit");
    expect(row).toHaveTextContent("AED 30");
  });

  it("shows the API's reason label on the credit notes list in Arabic too", async () => {
    renderWithProviders(<CreditNotesScreen />, { permissions: ["payments.view"], locale: "ar" });
    const row = (await screen.findByRole("link", { name: "CN-2026-000003" })).closest("tr")!;
    expect(row).toHaveTextContent("رصيد ولاء");
  });

  it("names a subscription period's credit note by its subscription (linked to A08) and supply period, and searches by TRS-", async () => {
    const periodNote: AdminCreditNoteDetail = {
      ...creditNote,
      booking_reference: null,
      subscription: { id: 31, ulid: "01JBSUB", reference: "TRS-7K2M9Q", period: { start: "2026-11-29", end: "2026-12-26" } },
    };
    api.fetchCreditNotes.mockResolvedValue(page([periodNote]));
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<CreditNotesScreen />, { permissions: ["payments.view", "subscriptions.view"] });
    expect(screen.getByRole("columnheader", { name: "Booking or subscription" })).toBeInTheDocument();
    const row = (await screen.findByRole("link", { name: "CN-2026-000003" })).closest("tr")!;
    expect(within(row).getByRole("link", { name: "TRS-7K2M9Q" })).toHaveAttribute("href", "/admin/subscriptions/31");
    expect(row).toHaveTextContent("Supply period: Sun, 29 Nov 2026 – Sat, 26 Dec 2026");
    // The search takes a subscription reference (the API matches TRS-/TRL- since P4-254).
    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(search).toHaveAttribute("placeholder", "Credit note or invoice number, or booking or subscription reference");
    await user.type(search, "TRS-7K2M9Q");
    await waitFor(() => expect(api.fetchCreditNotes).toHaveBeenLastCalledWith(expect.objectContaining({ search: "TRS-7K2M9Q" })));
    unmount();

    // The page: the subscription and its supply period instead of a booking; plain text without an A08 permission.
    api.fetchCreditNote.mockResolvedValue(periodNote);
    renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["payments.view"] });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("CN-2026-000003");
    expect(screen.getByText("Subscription").nextSibling).toHaveTextContent("TRS-7K2M9Q");
    expect(screen.queryByRole("link", { name: "TRS-7K2M9Q" })).not.toBeInTheDocument();
    expect(screen.getByText("Supply period").nextSibling).toHaveTextContent("Sun, 29 Nov 2026 – Sat, 26 Dec 2026");
    expect(screen.queryByText("Booking")).not.toBeInTheDocument();
  });

  it("shows a credit note's lines, totals, supplier block and PDF download", async () => {
    renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["payments.view"] });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("CN-2026-000003");
    // The reason as the API labels it, with the refund's own note.
    const reason = screen.getByText("Loyalty credit").parentElement!;
    expect(reason).toHaveTextContent("Loyalty credit“Long-standing customer”");
    expect(screen.getByRole("table", { name: "Lines of credit note CN-2026-000003" })).toHaveTextContent("Cleaning visit (price per worker)");
    expect(screen.getByText("Total credited (AED)").nextSibling).toHaveTextContent("AED 30");
    expect(screen.getAllByText("To be confirmed")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Open the payment" })).toHaveAttribute("href", "/admin/finance/payments/9");
    expect(screen.getByRole("button", { name: "Download PDF of CN-2026-000003" })).toBeInTheDocument();
  });
});

describe("A09 documents not issued", () => {
  it("explains why and what was compared, and retries with invoices.manage", async () => {
    api.retryBillingRefusal
      .mockRejectedValueOnce(new AdminApiError(422, { code: "BILLING_DOCUMENT_REFUSED", message: "", details: { problems: ["captured_amount_mismatch"] } }))
      .mockResolvedValueOnce({ status: "issued", document: "invoice", id: 6, number: "INV-2026-000006" });
    const user = userEvent.setup();
    renderWithProviders(<BillingRefusalsScreen />, { permissions: ["invoices.manage"] });
    const row = (await screen.findByText("The amount taken differs from the booking total")).closest("tr")!;
    expect(row).toHaveTextContent("Booking total:AED 240");
    expect(row).toHaveTextContent("Amount taken:AED 120");
    expect(row).toHaveTextContent("Flagged for review");
    expect(row).toHaveTextContent("2 attempts");

    const retry = within(row).getByRole("button", { name: "Retry now: Tax invoice for payment #12" });
    await user.click(retry);
    expect(await within(row).findByText("Still can't be issued: The amount taken differs from the booking total.")).toBeInTheDocument();
    await user.click(retry);
    expect(await screen.findByText("Tax invoice INV-2026-000006 issued.")).toBeInTheDocument();
  });

  it("is read-only without invoices.manage", async () => {
    renderWithProviders(<BillingRefusalsScreen />, { permissions: ["payments.view"] });
    await screen.findByText("The amount taken differs from the booking total");
    expect(screen.queryByRole("button", { name: /Retry now/ })).not.toBeInTheDocument();
  });

  it("explains a subscription period payment that cannot be invoiced, in both languages, never by its codes", async () => {
    // IssueInvoiceForPayment::refusePeriod(): one problem, the period's id and the amount taken.
    const period = (problem: string, id: number) => ({ ...refusal, id, payment_id: 20 + id, problems: [problem], details: { payable_id: 7, captured_fils: 91201 } });
    api.fetchBillingRefusals.mockResolvedValue(page([period("no_period_basis", 2), period("period_not_paid", 3)]));
    api.retryBillingRefusal.mockRejectedValue(new AdminApiError(422, { code: "BILLING_DOCUMENT_REFUSED", message: "", details: { problems: ["period_not_paid"] } }));
    const raw = /no_period_basis|period_not_paid|payable_id/;
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<BillingRefusalsScreen />, { permissions: ["invoices.manage"] });
    const row = (await screen.findByText("The subscription period is still not marked as paid")).closest("tr")!;
    expect(row).toHaveTextContent("Subscription period:7");
    expect(row).toHaveTextContent("Amount taken:AED 912.01");
    expect(screen.getByText("This payment isn't the subscription period's own payment")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: /Retry now/ }));
    expect(await within(row).findByText("Still can't be issued: The subscription period is still not marked as paid.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(raw);
    unmount();

    renderWithProviders(<BillingRefusalsScreen />, { permissions: ["invoices.manage"], locale: "ar" });
    expect(await screen.findByText("لم تُسجَّل فترة الاشتراك مدفوعة بعد")).toBeInTheDocument();
    expect(screen.getByText("هذه الدفعة ليست الدفعة المعتمدة لفترة الاشتراك")).toBeInTheDocument();
    expect(screen.getAllByText("فترة الاشتراك:")).toHaveLength(2);
    expect(document.body).not.toHaveTextContent(raw);
  });
});

describe("A09 finance summary", () => {
  const card = (label: string) => screen.getByText(label).parentElement!;

  it("opens on month to date for every zone, with the API's labels and two decimals", async () => {
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    expect(await screen.findByText("Collected (incl. VAT)")).toBeInTheDocument();
    // Nothing chosen: the API's own default period (month to date) and every zone.
    expect(api.fetchFinanceSummary).toHaveBeenCalledWith({ from: undefined, to: undefined, zoneId: null });
    // The date fields show the period the API counted (it answered 1–19 October), not this browser's guess.
    expect(screen.getByLabelText("From")).toHaveValue("2026-10-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-10-19");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Payments & invoices");
    expect(screen.getByText(/· 19 days · All zones$/)).toBeInTheDocument();

    expect(card("Collected (incl. VAT)")).toHaveTextContent("AED 48,240.00");
    expect(card("Collected (incl. VAT)")).toHaveTextContent("201 payments taken");
    expect(card("VAT")).toHaveTextContent("AED 2,297.14");
    expect(card("VAT")).toHaveTextContent("Net of credit notes: AED 2,234.28");
    expect(card("VAT")).toHaveTextContent("Credited: AED 62.86 (6 credit notes)");
    expect(card("VAT")).toHaveTextContent("Invoiced: AED 48,240.00 (199 invoices)");
    expect(card("Refunds")).toHaveTextContent("AED 1,320.00");
    expect(card("Refunds")).toHaveTextContent("6 refunds completed by the provider");
    // No reconciliation yet: a dash and why, never a zero.
    expect(card("Reconciliation differences")).toHaveTextContent("—");
    expect(card("Reconciliation differences")).toHaveTextContent("Shown once reconciliation with the provider's settlement reports is set up.");
  });

  it("shows the labels in Arabic", async () => {
    renderWithProviders(<FinanceSummaryScreen />, { locale: "ar", permissions: ["invoices.manage"] });
    expect(await screen.findByText("المحصل (شامل الضريبة)")).toBeInTheDocument();
    expect(screen.getByText("فروقات التسوية")).toBeInTheDocument();
  });

  it("asks for the chosen period and keeps it in the URL", async () => {
    url.set("/admin/finance?from=2026-09-01&to=2026-09-30");
    const user = userEvent.setup();
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    expect(api.fetchFinanceSummary).toHaveBeenCalledWith({ from: "2026-09-01", to: "2026-09-30", zoneId: null });
    await user.click(screen.getByRole("button", { name: "This month to date" }));
    expect(url.get().toString()).toBe("");
    await waitFor(() => expect(api.fetchFinanceSummary).toHaveBeenLastCalledWith({ from: undefined, to: undefined, zoneId: null }));
  });

  it("shows this browser's month to date in the fields until the API says which period it counted", async () => {
    let answer!: (value: FinanceSummary) => void;
    api.fetchFinanceSummary.mockReturnValueOnce(new Promise<FinanceSummary>((resolve) => (answer = resolve)));
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    // Today is 23 October in the tests.
    expect(await screen.findByLabelText("From")).toHaveValue("2026-10-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-10-23");
    answer(summary);
    expect(await screen.findByText("Collected (incl. VAT)")).toBeInTheDocument();
    expect(screen.getByLabelText("To")).toHaveValue("2026-10-19");
  });

  it("follows the API's period in the fields left to the default when a refetch crosses Dubai midnight", async () => {
    // Opened on 31 October at 23:55 in Dubai: the browser and the API agree on October.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-31T19:55:00Z"));
    api.fetchFinanceSummary.mockResolvedValueOnce({ ...summary, period: { ...summary.period, to: "2026-10-31", days: 31 } });
    const user = userEvent.setup();
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    expect(await screen.findByText(/· 31 days · All zones$/)).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-10-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-10-31");

    // Ten minutes later it is 1 November in Dubai: the API counts the new month, and the fields say so.
    vi.setSystemTime(new Date("2026-10-31T20:05:00Z"));
    api.fetchFinanceSummary.mockResolvedValueOnce({ ...summary, period: { ...summary.period, from: "2026-11-01", to: "2026-11-01", days: 1 } });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText(/· 1 day · All zones$/)).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-11-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-11-01");
    expect(api.fetchFinanceSummary).toHaveBeenLastCalledWith({ from: undefined, to: undefined, zoneId: null });
  });

  it("asks for a period once the date fields stop changing, not for each digit of a typed year", async () => {
    // The API refuses a span over 366 days.
    api.fetchFinanceSummary.mockImplementation(async ({ from }: { from?: string }) => {
      if (from && from < "2025-10-23") {
        throw new AdminApiError(422, { code: "VALIDATION_FAILED", message: "", details: { fields: { to: ["Choose a period of at most 366 days."] } } });
      }
      return summary;
    });
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    const field = screen.getByLabelText("From");
    // Typing "2026" into the year of a native date field: a whole date per digit.
    for (const value of ["0002-10-01", "0020-10-01", "0202-10-01", "2026-10-01"]) fireEvent.change(field, { target: { value } });
    expect(url.get().get("from")).toBe("2026-10-01");
    expect(field).toHaveValue("2026-10-01");
    await waitFor(() => expect(api.fetchFinanceSummary).toHaveBeenLastCalledWith({ from: "2026-10-01", to: undefined, zoneId: null }));
    expect(api.fetchFinanceSummary.mock.calls.map(([query]) => query.from)).toEqual([undefined, "2026-10-01"]);
    expect(await screen.findByText(/· 19 days · All zones$/)).toBeInTheDocument();
    expect(screen.queryByText("These figures can't be shown")).not.toBeInTheDocument();
  });

  it("shows the API's own message when the period is refused", async () => {
    url.set("/admin/finance?from=2025-01-01&to=2026-10-19");
    api.fetchFinanceSummary.mockRejectedValue(
      new AdminApiError(422, { code: "VALIDATION_FAILED", message: "", details: { fields: { to: ["Choose a period of at most 366 days."] } } }),
    );
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    expect(await screen.findByText("Choose a period of at most 366 days.")).toBeInTheDocument();
    expect(screen.getByLabelText("To")).toHaveAccessibleDescription(/Choose a period of at most 366 days\./);
    expect(screen.getByText("These figures can't be shown")).toBeInTheDocument();
    expect(screen.getByText("Change the dates above.")).toBeInTheDocument();
    expect(screen.queryByText("Collected (incl. VAT)")).not.toBeInTheDocument();
  });

  it("follows the top bar's zone for those who see the zone picker", async () => {
    api.fetchFinanceSummary.mockResolvedValue({ ...summary, zone: { id: 3, code: "DXB", name: { ar: "دبي", en: "Dubai" } } });
    renderWithProviders(
      <AdminZoneProvider initialZoneId={3}>
        <FinanceSummaryScreen />
      </AdminZoneProvider>,
      { permissions: ["payments.view", "bookings.view"] },
    );
    expect(await screen.findByText(/· 19 days · Dubai$/)).toBeInTheDocument();
    expect(api.fetchFinanceSummary).toHaveBeenCalledWith({ from: undefined, to: undefined, zoneId: 3 });
  });

  it("counts every zone for those without the zone picker, whatever zone this browser remembers", async () => {
    renderWithProviders(
      <AdminZoneProvider initialZoneId={3}>
        <FinanceSummaryScreen />
      </AdminZoneProvider>,
      { permissions: ["payments.view"] },
    );
    await screen.findByText("Collected (incl. VAT)");
    expect(api.fetchFinanceSummary).toHaveBeenCalledWith({ from: undefined, to: undefined, zoneId: null });
  });

  it("shows the reconciliation count once it exists", async () => {
    api.fetchFinanceSummary.mockResolvedValue({
      ...summary,
      cards: { ...summary.cards, reconciliation_differences: { ...summary.cards.reconciliation_differences, count: 2, available: true } },
    });
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    const recon = card("Reconciliation differences");
    // The count is a link to the runs that still need action, in the danger colour.
    expect(within(recon).getByRole("link", { name: /2/ })).toHaveAttribute("href", "/admin/finance/reconciliation?unresolved=1");
    expect(recon.querySelector("span.text-danger-700")).not.toBeNull();
    expect(recon).toHaveTextContent("Settlement items that don't match and aren't resolved yet.");
  });

  it("shows the latest run's five counts with a way to review the differences (the design's side card)", async () => {
    api.fetchFinanceSummary.mockResolvedValue({
      ...summary,
      cards: {
        ...summary.cards,
        reconciliation_differences: {
          ...summary.cards.reconciliation_differences,
          count: 2,
          available: true,
          latest_run: {
            id: 41,
            gateway: "fake",
            report_date: "2026-10-18",
            status: "completed",
            counts: { matched: 41, amount_mismatch: 1, missing_in_system: 1, missing_in_gateway: 0, status_mismatch: 0 },
            unresolved_count: 2,
          },
        },
      },
    });
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    const heading = await screen.findByRole("heading", { name: /Reconciliation/ });
    const side = heading.closest("section")!;
    expect(side).toHaveTextContent("Matched 41");
    expect(side).toHaveTextContent("Amount differs 1");
    expect(side).toHaveTextContent("Not in our records 1");
    expect(within(side).getByRole("link", { name: "Review 2 differences" })).toHaveAttribute("href", "/admin/finance/reconciliation/41");
  });

  it("shows the balance card only when the customer balance exists, with the API's figures", async () => {
    api.fetchFinanceSummary.mockResolvedValue({
      ...summary,
      cards: { ...summary.cards, balance: { label: { ar: "الرصيد", en: "Customer balance" }, paid_from_balance_fils: 24000, credited_to_balance_fils: 50000, outstanding_fils: 26000, available: true } },
    });
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    const balance = card("Customer balance");
    expect(balance).toHaveTextContent("AED 260.00");
    expect(balance).toHaveTextContent("Paid from the balance: AED 240.00");
    expect(balance).toHaveTextContent("Credited to the balance: AED 500.00");
    // Collected and refunds say they count what the provider handled.
    expect(card("Collected (incl. VAT)")).toHaveTextContent("At the payment provider");
    expect(card("Refunds")).toHaveTextContent("At the payment provider");
  });

  it("hides the balance card while no balance exists", async () => {
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    expect(screen.queryByText("Balance")).not.toBeInTheDocument();
  });

  it("offers the VAT summary export for the period the API counted, only with reports.export", async () => {
    const { unmount } = renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await screen.findByText("Collected (incl. VAT)");
    expect(screen.queryByRole("button", { name: /Export VAT summary/ })).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view", "reports.export"] });
    await screen.findByText("Collected (incl. VAT)");
    expect(screen.getByRole("button", { name: /Export VAT summary/ })).toBeInTheDocument();
  });

  it("offers a retry when the figures can't be loaded", async () => {
    api.fetchFinanceSummary.mockRejectedValueOnce(AdminApiError.network()).mockResolvedValue(summary);
    const user = userEvent.setup();
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["payments.view"] });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Collected (incl. VAT)")).toBeInTheDocument();
  });

  it("is for payments.view or invoices.manage", () => {
    renderWithProviders(<FinanceSummaryScreen />, { permissions: ["refunds.create"] });
    expect(screen.getByText("You don't have access to this page")).toBeInTheDocument();
    expect(api.fetchFinanceSummary).not.toHaveBeenCalled();
  });
});

describe("A09 credit note e-mail (Phase 5)", () => {
  it("sends the credit note by e-mail with invoices.manage and says it is on its way", async () => {
    api.fetchCreditNote.mockResolvedValue({ ...creditNote, emailed_at: null });
    api.emailCreditNote.mockResolvedValue({ status: "queued", email: "omar@example.test", message: "queued" });
    const user = userEvent.setup();
    renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["invoices.manage", "payments.view"] });
    expect(await screen.findByText("Not sent yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send by e-mail: credit note CN-2026-000003" }));
    await waitFor(() => expect(api.emailCreditNote).toHaveBeenCalledWith(3));
    expect(await screen.findByText("Credit note CN-2026-000003 is on its way to the customer's e-mail address.")).toBeInTheDocument();
    // The address is not shown on the page: the customer's profile holds it.
    expect(document.body).not.toHaveTextContent("omar@example.test");
  });

  it("shows when it was e-mailed, and offers the button only to invoices.manage", async () => {
    api.fetchCreditNote.mockResolvedValue({ ...creditNote, emailed_at: "2026-10-24T08:00:00+00:00" });
    const { unmount } = renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["payments.view"] });
    const fact = (await screen.findByText("E-mailed to the customer")).parentElement!;
    expect(fact).not.toHaveTextContent("Not sent yet");
    expect(fact).toHaveTextContent("2026");
    expect(screen.queryByRole("button", { name: /Send by e-mail/ })).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["invoices.manage"] });
    expect(await screen.findByRole("button", { name: /Send by e-mail/ })).toBeInTheDocument();
  });

  it("says in words when the customer has no e-mail address, and when the hourly limit is reached", async () => {
    api.fetchCreditNote.mockResolvedValue(creditNote);
    const user = userEvent.setup();
    renderWithProviders(<CreditNoteDetailScreen id="3" />, { permissions: ["invoices.manage"] });
    const send = await screen.findByRole("button", { name: /Send by e-mail/ });
    api.emailCreditNote.mockRejectedValueOnce(new AdminApiError(422, { code: "EMAIL_MISSING", message: "x", details: {} }));
    await user.click(send);
    expect(await screen.findByText("This customer has no e-mail address on their profile, so the credit note can't be e-mailed.")).toBeInTheDocument();
    api.emailCreditNote.mockRejectedValueOnce(new AdminApiError(429, { code: "RATE_LIMITED", message: "x", details: { retry_after_seconds: 1800 } }));
    await user.click(send);
    expect(await screen.findByText(/Too many requests/)).toBeInTheDocument();
  });
});
