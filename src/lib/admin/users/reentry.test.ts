import { describe, expect, it } from "vitest";
import { AdminApiError } from "../client";
import { asksForReentry, cleanCode, reentryBody, reentryFieldCode } from "./reentry";

const err = (code: string) => new AdminApiError(422, { code, message: code, details: {} });

describe("the re-entry of A13", () => {
  it("builds the body fields: the password always, the code only when there is one, nothing without a re-entry", () => {
    expect(reentryBody(null)).toEqual({});
    expect(reentryBody(undefined)).toEqual({});
    expect(reentryBody({ current_password: "pw" })).toEqual({ current_password: "pw" });
    expect(reentryBody({ current_password: "pw", two_factor_code: " 123456 " })).toEqual({ current_password: "pw", two_factor_code: "123456" });
    expect(reentryBody({ current_password: "pw", two_factor_code: "" })).toEqual({ current_password: "pw" });
  });

  it("knows the four answers that belong to the dialog's own fields", () => {
    for (const code of ["INVALID_PASSWORD", "TWO_FACTOR_REQUIRED", "TWO_FACTOR_INVALID", "ACCOUNT_LOCKED"]) expect(reentryFieldCode(err(code))).toBe(code);
    expect(reentryFieldCode(err("STALE_VERSION"))).toBeNull();
    expect(reentryFieldCode(new Error("INVALID_PASSWORD"))).toBeNull();
  });

  it("asks again only for a missing re-entry, not for a wrong code or a lock", () => {
    expect(asksForReentry(err("INVALID_PASSWORD"))).toBe(true);
    expect(asksForReentry(err("TWO_FACTOR_REQUIRED"))).toBe(true);
    expect(asksForReentry(err("TWO_FACTOR_INVALID"))).toBe(false);
    expect(asksForReentry(err("ACCOUNT_LOCKED"))).toBe(false);
  });

  it("cleans a typed code to six Latin digits, whatever digits the keyboard gave", () => {
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode("١٢٣٤٥٦")).toBe("123456");
    expect(cleanCode("۱۲۳۴۵۶")).toBe("123456");
    expect(cleanCode("12345678")).toBe("123456");
    expect(cleanCode("ab12")).toBe("12");
  });
});
