import axe, { type AxeResults, type Result } from "axe-core";
import { expect } from "vitest";
import { AXE_WAIVERS, type AxeWaiver } from "./axeWaivers";

/*
 * axe-core on rendered markup, for component tests (P6-U07, ux.md §3.10): no violation of impact serious or critical.
 *
 *   renderWithProviders(<Thing />);
 *   await expectNoAxeViolations("Thing");
 *
 * jsdom has no layout and no rendered colours, so two families of rules cannot run here and are off: colour contrast (the
 * pair test in src/theme/contrast.test.ts and the browser tests of slice U3 cover it) and the checks of scrolling regions
 * and of whole-page things (`region`, `scrollable-region-focusable`, the document title, the page language, a main landmark, a skip link): a component test has no page. Everything else runs.
 * Moderate and minor findings are not failures; they are returned so a test can look at them.
 */

const JSDOM_CANNOT_JUDGE = ["color-contrast", "color-contrast-enhanced", "region", "scrollable-region-focusable", "landmark-one-main", "page-has-heading-one", "bypass", "document-title", "html-has-lang", "html-lang-valid"];
const BLOCKING = new Set(["serious", "critical"]);

export type AxeOptions = {
  /** What to check; the whole document by default (dialogs render in a portal outside the test's container). */
  root?: Element | Document;
  /** Waivers to use; the shared list by default (src/test/axeWaivers.ts). */
  waivers?: readonly AxeWaiver[];
};

function describeViolation(v: Result): string {
  const nodes = v.nodes.slice(0, 3).map((n) => `    ${n.html.slice(0, 160)}\n      ${n.failureSummary?.split("\n").slice(1).join(" ").trim() ?? ""}`);
  return `  ${v.id} (${v.impact}): ${v.help}\n${nodes.join("\n")}`;
}

/** The serious and critical violations of `results` that no waiver of `name` covers, and the waivers that cover none. */
export function blockingViolations(results: Pick<AxeResults, "violations">, name: string, waivers: readonly AxeWaiver[] = AXE_WAIVERS) {
  for (const waiver of waivers) {
    if (!waiver.reason.trim()) throw new Error(`axe waiver for ${waiver.rule} in "${waiver.name}" has no reason`);
  }
  const mine = waivers.filter((w) => w.name === name);
  const blocking = results.violations.filter((v) => v.impact && BLOCKING.has(v.impact));
  const open = blocking.filter((v) => !mine.some((w) => w.rule === v.id));
  const unused = mine.filter((w) => !blocking.some((v) => v.id === w.rule));
  return { open, unused };
}

/** Runs axe over the document (or `options.root`); returns everything it found, blocking or not. */
export async function runAxe(options: AxeOptions = {}): Promise<AxeResults> {
  const rules = Object.fromEntries(JSDOM_CANNOT_JUDGE.map((id) => [id, { enabled: false }]));
  return axe.run(options.root ?? document, { rules, resultTypes: ["violations"] });
}

/** Fails the test when the rendered markup has a serious or critical axe violation that no waiver covers. `name` names the test for the waivers. */
export async function expectNoAxeViolations(name: string, options: AxeOptions = {}): Promise<AxeResults> {
  const results = await runAxe(options);
  const { open, unused } = blockingViolations(results, name, options.waivers);
  expect(open.map(describeViolation).join("\n") || "no violation", `axe: ${name}`).toBe("no violation");
  expect(unused.map((w) => `${w.rule}: ${w.reason}`), `axe: waivers of "${name}" that no longer match a violation`).toEqual([]);
  return results;
}
