import { screen } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import { assertNoIntlProblems, intlChecksRun, recordIntlProblem, takeIntlProblems } from "./intlProblems";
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
  let checksBefore = 0;

  it("records a missing message and a missing argument from renderWithProviders, in English and in Arabic", () => {
    checksBefore = intlChecksRun();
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

  it("runs the check after every test (the setup file's afterEach is wired)", () => {
    // The three tests above each ended with a check; a setup file that lost its hook would leave this count where it was.
    expect(intlChecksRun()).toBeGreaterThan(checksBefore);
    expect(intlChecksRun()).toBeGreaterThanOrEqual(3);
  });
});
