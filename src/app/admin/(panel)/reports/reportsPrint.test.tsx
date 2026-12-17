import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/admin";
import en from "@/messages/en.json";

/*
 * jsdom neither lays out nor prints, so these hold the rules the paper depends on in place: what is wider than an A4 page is
 * cut off there without a trace. The pages themselves were looked at as PDFs (Staff and Sales, both languages).
 */
const css = readFileSync("src/app/admin/(panel)/reports/reports.print.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of every rule that has `selector` in its list. */
const rules = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selectors]) => selectors.split(",").some((s) => s.trim() === selector)).map(([, , body]) => body).join("\n");

describe("the printed report", () => {
  it("lets the cells and headings of a table wrap, and never keeps a table wider than the page", () => {
    for (const cell of ["[data-report-print] th", "[data-report-print] td"]) expect(rules(cell)).toMatch(/white-space: normal !important/);
    expect(rules("[data-report-print] table")).toMatch(/min-width: 0 !important/);
    expect(rules("[data-report-print] table")).toMatch(/width: 100% !important/);
  });

  it("scales a chart drawn for the screen to the page", () => {
    for (const part of ["[data-report-print] [data-chart-unit] .recharts-wrapper", "[data-report-print] [data-chart-unit] svg.recharts-surface"]) expect(rules(part)).toMatch(/width: 100% !important/);
  });

  it("hides the buttons, but not those that hold the words of a heading", () => {
    expect(rules("[data-report-print] button")).toMatch(/display: none !important/);
    for (const heading of ["[data-report-print] th button", "[data-report-print] button[data-section-toggle]"]) expect(rules(heading)).toMatch(/display: inline !important/);
  });

  it("leaves out a toast that is open while the page prints", () => {
    expect(rules("body:has([data-report-print]) [data-toast-region]")).toMatch(/display: none !important/);
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ToastProvider>{null}</ToastProvider>
      </NextIntlClientProvider>,
    );
    expect(container.querySelector("[data-toast-region]")).toContainElement(container.querySelector("[role=alert]"));
  });
});
