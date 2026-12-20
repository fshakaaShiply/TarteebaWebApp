import { screen } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import { assertNoIntlProblems, recordIntlProblem, takeIntlProblems } from "./intlProblems";
import { render } from "@testing-library/react";
import { renderWithProviders } from "./render";

// P6-U06: a message that is missing, short of an argument or not valid ICU fails the test that rendered it. The
// setup file's afterEach does the failing; these tests prove what it reads and that it runs.

function Words() {
  const t = useTranslations("admin.settings");
  const nothing = useTranslations("admin.nothingHere");
  return (
    <p>
      {t("saved")} {nothing("either")}
    </p>
  );
}

describe("the message recorder", () => {
  it("records a missing message and a missing argument from renderWithProviders, in English and in Arabic", () => {
    renderWithProviders(<Words />);
    renderWithProviders(<Words />, { locale: "ar" });
    const problems = takeIntlProblems();
    expect(problems.some((p) => p.startsWith("MISSING_MESSAGE") && p.includes("admin.nothingHere"))).toBe(true);
    expect(problems.some((p) => p.startsWith("FORMATTING_ERROR"))).toBe(true);
    expect(problems.length).toBeGreaterThanOrEqual(2);
  });

  it("records a message that is not valid ICU", () => {
    function Broken() {
      return <p>{useTranslations()("x")}</p>;
    }
    render(
      <NextIntlClientProvider locale="en" messages={{ x: "Hello {name" }} onError={recordIntlProblem}>
        <Broken />
      </NextIntlClientProvider>,
    );
    expect(takeIntlProblems().some((p) => p.startsWith("INVALID_MESSAGE"))).toBe(true);
  });

  it("fails the test with the recorded problems, and a clean render passes", () => {
    renderWithProviders(<Words />);
    expect(() => assertNoIntlProblems()).toThrow(/Message problems while rendering[\s\S]*admin\.nothingHere/);
    function Fine() {
      return <p>{useTranslations("admin.shell")("openMenu")}</p>;
    }
    renderWithProviders(<Fine />);
    expect(screen.getByText("Open the menu")).toBeInTheDocument();
    expect(() => assertNoIntlProblems()).not.toThrow();
  });

});

describe("the setup file's afterEach", () => {
  // `fails` turns the result round. The body passes: only the check vitest.setup.ts runs after it can fail the test, so a
  // setup file that lost that call (every missing message would then pass unseen) turns these red.
  it.fails("fails a test that rendered a missing message and said nothing", () => {
    renderWithProviders(<Words />);
    expect(screen.getByRole("paragraph")).toBeInTheDocument();
  });

  it.fails("does so in Arabic too", () => {
    renderWithProviders(<Words />, { locale: "ar" });
    expect(screen.getByRole("paragraph")).toBeInTheDocument();
  });

  it("leaves nothing on record for the next test", () => {
    expect(takeIntlProblems()).toEqual([]);
  });
});
