import { describe, expect, it } from "vitest";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";
import { createTranslator } from "next-intl";
import { AdminApiError } from "../client";
import { describeUsersError } from "./errors";

const err = (status: number, code: string, details: Record<string, unknown> = {}, message = code) => new AdminApiError(status, { code, message, details });
const translator = (locale: "ar" | "en") => {
  const t = createTranslator({ locale, messages: locale === "ar" ? ar : en, namespace: "admin.users.errors" });
  return (key: string, values?: Record<string, string | number>) => t(key as never, values as never) as string;
};
const fallback = () => "fallback";

describe("A13 error sentences", () => {
  it("uses the API's own sentence for a code it words, ours when it sent none", () => {
    expect(describeUsersError(err(422, "CANNOT_TARGET_SELF", {}, "The API says no."), translator("en"), fallback)).toBe("The API says no.");
    expect(describeUsersError(err(422, "CANNOT_TARGET_SELF"), translator("en"), fallback)).toBe("This can't be done to your own account.");
    expect(describeUsersError(err(422, "CANNOT_TARGET_SELF"), translator("ar"), fallback)).toMatch(/حسابك/);
  });

  it("puts the numbers of ROLE_IN_USE into a sentence, with Latin digits in Arabic", () => {
    const details = { users_count: 12, settings: ["auth.two_factor_required_roles"] };
    expect(describeUsersError(err(409, "ROLE_IN_USE", details, "x"), translator("en"), fallback)).toMatch(/12 people hold this role, and a setting/);
    expect(describeUsersError(err(409, "ROLE_IN_USE", { users_count: 1, settings: [] }), translator("en"), fallback)).toMatch(/^1 person holds this role/);
    expect(describeUsersError(err(409, "ROLE_IN_USE", { users_count: 0, settings: ["auth.two_factor_required_roles"] }), translator("en"), fallback)).toMatch(/setting still names/);
    const text = describeUsersError(err(409, "ROLE_IN_USE", { users_count: 12, settings: [] }), translator("ar"), fallback);
    expect(text).toContain("12");
    expect(text).not.toMatch(/[٠-٩]/);
  });

  it("words the limit with its number and leaves every other code to the shared words", () => {
    expect(describeUsersError(err(422, "ROLES_LIMIT_REACHED", { max: 30 }), translator("en"), fallback)).toMatch(/30 custom roles/);
    expect(describeUsersError(err(422, "ROLES_LIMIT_REACHED", { max: 30 }), translator("ar"), fallback)).toContain("30");
    expect(describeUsersError(err(409, "STALE_VERSION"), translator("en"), fallback)).toBe("fallback");
  });
});
