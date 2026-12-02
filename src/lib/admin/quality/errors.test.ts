import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import { AdminApiError } from "../client";
import { describeQualityError } from "./errors";

const error = (code: string, details: Record<string, unknown> = {}, status = 409) => new AdminApiError(status, { code, message: "api words", details });
const words = (locale: "en" | "ar", e: unknown) =>
  describeQualityError(
    e,
    createTranslator({ locale, messages: locale === "ar" ? ar : en, namespace: "admin.quality.errors" }) as never,
    (fils) => `AED ${(fils / 100).toFixed(2)}`,
    () => "fallback",
  );

describe("A10 error words", () => {
  it("put the API's figures into our sentence", () => {
    expect(words("en", error("COMPENSATION_AMOUNT_INVALID", { max_fils: 12000 }, 422))).toBe("The amount must be at least AED 0.01 and at most AED 120.00.");
    expect(words("en", error("COMPENSATION_AMOUNT_INVALID", {}, 422))).toBe("That amount is not allowed for this visit.");
    expect(words("en", error("WORKERS_OUT_OF_RANGE", { min_workers: 1, max_workers: 2 }, 422))).toBe("The team must have between 1 and 2 cleaners.");
    expect(words("en", error("TOO_MANY_PENDING_UPLOADS", { max: 10 }, 429))).toContain("(the limit is 10)");
    expect(words("en", error("COMPLAINT_ALREADY_OPEN", { reference: "TC-4XQ8NM" }))).toContain("Another open case");
  });

  it("say why a compensation or a complaint is refused, from the code in details", () => {
    expect(words("en", error("COMPENSATION_TYPE_UNAVAILABLE", { type: "credit", reason: "wallet_disabled" }, 422))).toBe("The customer balance is not switched on yet.");
    expect(words("en", error("COMPENSATION_TYPE_UNAVAILABLE", { type: "credit", reason: "something_new" }, 422))).toBe("That kind of compensation is not available for this case.");
    expect(words("en", error("COMPLAINT_NOT_ALLOWED", { reason: "window_closed" }, 422))).toContain("time allowed");
    expect(words("en", error("ATTACHMENT_INVALID", { reason: "internal_only" }, 422))).toContain("internal note");
  });

  // P5-Q134: every refusal the free visit's strip and its resolve answer for the booking's place, in words, in both languages.
  it("words every refusal of the free visit (the strip and the resolve) with no raw code, in English and Arabic", () => {
    const refusals: [string, Record<string, unknown>][] = [
      ["SERVICE_UNAVAILABLE", {}],
      ["ADDRESS_BLOCKED", {}],
      ["ADDRESS_OUT_OF_SERVICE_AREA", {}],
      ["SLOT_NOT_AVAILABLE_FOR_SERVICE", {}],
      ["WORKERS_OUT_OF_RANGE", { min_workers: 1, max_workers: 3 }],
      ["COMPENSATION_TYPE_UNAVAILABLE", { type: "free_visit", reason: "cap_reached" }],
      ["COMPENSATION_TYPE_UNAVAILABLE", { type: "free_visit", reason: "visit_not_eligible" }],
    ];
    const seen = new Set<string>();
    for (const [code, details] of refusals) {
      for (const locale of ["en", "ar"] as const) {
        const text = words(locale, error(code, details, 422));
        expect(text, `${code} ${locale}`).not.toBe("fallback");
        expect(text).not.toContain(code);
        expect(text.length).toBeGreaterThan(15);
        seen.add(`${locale}:${text}`);
      }
    }
    // Each refusal reads differently: no two share a sentence.
    expect(seen.size).toBe(refusals.length * 2);
    expect(words("en", error("WORKERS_OUT_OF_RANGE", { min_workers: 1, max_workers: 3 }, 422))).toBe("The team must have between 1 and 3 cleaners.");
    expect(words("en", error("COMPENSATION_TYPE_UNAVAILABLE", { type: "free_visit", reason: "cap_reached" }, 422))).toBe("The value of the visit has already been given or is waiting for approval.");
    expect(words("en", error("ADDRESS_OUT_OF_SERVICE_AREA", {}, 422))).toContain("no longer in a zone we serve");
  });

  it("speak Arabic with the same figures", () => {
    expect(words("ar", error("COMPENSATION_AMOUNT_INVALID", { max_fils: 12000 }, 422))).toContain("AED 120.00");
    expect(words("ar", error("COMPENSATION_NOT_FINAL"))).toContain("لم يصل التعويض");
  });

  it("leave other codes and other errors to the shared words", () => {
    expect(words("en", error("STALE_VERSION", { current_version: 6 }))).toBe("fallback");
    expect(words("en", new Error("boom"))).toBe("fallback");
  });
});
