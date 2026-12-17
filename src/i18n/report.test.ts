import { IntlError, IntlErrorCode } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock("@sentry/nextjs", () => sentry);

import { describeIntlError, reportIntlError, resetIntlReports } from "./report";

describe("reporting a message problem", () => {
  beforeEach(() => {
    sentry.captureMessage.mockClear();
    resetIntlReports();
  });

  it("sends a Sentry warning with the code and the key, once per problem", () => {
    const error = new IntlError(IntlErrorCode.MISSING_MESSAGE, "Could not resolve `admin.x.y` in messages for locale `ar`.");
    reportIntlError(error);
    reportIntlError(error);
    reportIntlError(new IntlError(IntlErrorCode.MISSING_MESSAGE, "Could not resolve `admin.x.z` in messages for locale `ar`."));
    expect(sentry.captureMessage).toHaveBeenCalledTimes(2);
    const [text, level] = sentry.captureMessage.mock.calls[0];
    expect(level).toBe("warning");
    expect(text).toContain("MISSING_MESSAGE");
    expect(text).toContain("admin.x.y");
  });

  it("is the same text the test recorder prints, cut at 300 characters", () => {
    expect(describeIntlError(new IntlError(IntlErrorCode.FORMATTING_ERROR, "a".repeat(500))).length).toBe(300);
  });
});
