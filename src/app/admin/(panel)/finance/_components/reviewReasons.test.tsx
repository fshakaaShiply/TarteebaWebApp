import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import { useFinanceText } from "./financeText";

function Reasons({ payment, refund, apiLabel }: { payment: string; refund: string; apiLabel?: { ar: string; en: string } }) {
  const text = useFinanceText();
  return (
    <>
      <p data-testid="payment">{text.paymentReview(payment, apiLabel ?? null)}</p>
      <p data-testid="refund">{text.refundReview(refund, apiLabel ?? null)}</p>
    </>
  );
}

describe("review reasons (R-47, P5-F157)", () => {
  it("names refund_exceeds_capture in English, for a payment and for a refund", () => {
    renderWithProviders(<Reasons payment="refund_exceeds_capture" refund="refund_exceeds_capture" />);
    expect(screen.getByTestId("payment")).toHaveTextContent("A refund the provider paid after it had failed was booked, and it is more than this payment could still give back.");
    expect(screen.getByTestId("refund")).toHaveTextContent("The refund is more than the payment can still give back.");
  });

  it("names refund_exceeds_capture in Arabic, never as a raw code", () => {
    renderWithProviders(<Reasons payment="refund_exceeds_capture" refund="refund_exceeds_capture" />, { locale: "ar" });
    expect(screen.getByTestId("payment")).toHaveTextContent("سُجّل استرداد دفعه المزود بعد تعذّره");
    expect(screen.getByTestId("refund")).toHaveTextContent("الاسترداد أكبر مما يمكن ردّه من الدفعة.");
    expect(screen.getByTestId("payment")).not.toHaveTextContent("refund_exceeds_capture");
  });

  it("prefers the API's own label and reads a status-named or unknown code as a general sentence", () => {
    const { unmount } = renderWithProviders(<Reasons payment="chargeback_reported" refund="still_open" apiLabel={{ ar: "اعتراض", en: "Chargeback from the API" }} />);
    expect(screen.getByTestId("payment")).toHaveTextContent("Chargeback from the API");
    unmount();
    renderWithProviders(<Reasons payment="success_reported_for_failed_payment" refund="a_code_added_later" />);
    expect(screen.getByTestId("payment")).toHaveTextContent("The provider reported a success after this payment had changed status.");
    expect(screen.getByTestId("refund")).toHaveTextContent("Check the payment's event log for what happened.");
  });
});
