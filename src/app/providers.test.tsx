import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The production half of P6-U06: the two places that hand the reporter to next-intl. What the reporter sends is tested in
// src/i18n/report.test.ts; here only that a missing message reaches Sentry from the browser and from the server.
const sentry = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock("@sentry/nextjs", () => sentry);
vi.mock("next/headers", () => ({ cookies: async () => new Map([["NEXT_LOCALE", { value: "ar" }]]), headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getRequestConfig: (config: unknown) => config }));

import { reportIntlError, resetIntlReports } from "@/i18n/report";
import requestConfig from "@/i18n/request";
import { Providers } from "./providers";

function Asks() {
  const t = useTranslations("admin.nothingHere");
  return <p>{t("word")}</p>;
}

describe("a missing message in production", () => {
  beforeEach(() => {
    sentry.captureMessage.mockClear();
    resetIntlReports();
  });

  it("is sent to Sentry as a warning from the browser, and the fallback text stays", () => {
    render(
      // The root layout's own provider, which cannot hold a function.
      <NextIntlClientProvider locale="en" messages={{}} timeZone="Asia/Dubai" onError={() => undefined}>
        <Providers>
          <Asks />
        </Providers>
      </NextIntlClientProvider>,
    );
    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(sentry.captureMessage).toHaveBeenCalledWith(expect.stringMatching(/MISSING_MESSAGE.*admin\.nothingHere/), "warning");
    expect(screen.getByText("admin.nothingHere.word")).toBeInTheDocument();
  });

  it("is reported from the server's translations too", async () => {
    const config = await (requestConfig as unknown as (params: { locale?: string }) => Promise<{ locale: string; onError?: unknown }>)({});
    expect(config.locale).toBe("ar");
    expect(config.onError).toBe(reportIntlError);
  });
});
