import { describe, expect, it } from "vitest";
import ar from "./ar.json";
import en from "./en.json";

// AC7 groundwork: every string exists in Arabic and English (spec §0.1 rule 7, §24.2).
function keys(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("translations", () => {
  it("have the same keys in ar and en", () => {
    expect(keys(en).sort()).toEqual(keys(ar).sort());
  });

  it("have no empty strings", () => {
    for (const messages of [ar, en]) {
      const empty = keys(messages).filter((k) =>
        k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], messages) === "",
      );
      expect(empty).toEqual([]);
    }
  });

  // An example written in digit groups ("050 123 4567") in an Arabic sentence is laid out right to left group by group
  // ("4567 123 050") unless it is its own left-to-right run: a left-to-right isolate (U+2066 … U+2069) or a mark (U+200E).
  it("keep a number written in groups in its order in Arabic", () => {
    const value = (k: string) => k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], ar);
    const unsafe = keys(ar).filter((k) => {
      const text = String(value(k)).replace(/[⁦⁧⁨][^⁩]*⁩/g, "");
      return [...text.matchAll(/\d+(?: \d+)+/g)].some((m) => !text.slice(Math.max(0, (m.index ?? 0) - 2), m.index).includes("‎"));
    });
    expect(unsafe).toEqual([]);
    expect(ar.admin.finance.filters.phoneHint).toContain("⁦050 123 4567⁩");
  });
});
