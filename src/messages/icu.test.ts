import { describe, expect, it } from "vitest";
import { describeArguments, flattenMessages, icuArguments } from "@/test/icu";
import ar from "./ar.json";
import en from "./en.json";
import { ICU_EXCEPTIONS } from "./icu-exceptions";

// P6-U07: every message is ICU in both languages, both ask the caller for the same arguments, and neither file holds
// an Arabic-Indic digit (D-13: digits are 0-9 in both languages).

const arMessages = new Map(flattenMessages(ar));
const enMessages = new Map(flattenMessages(en));

describe("message ICU syntax and arguments", () => {
  it("parses every message in both languages (an unclosed brace, a plural without `other`, a broken tag fail here)", () => {
    const broken: string[] = [];
    for (const [language, messages] of [["ar", arMessages], ["en", enMessages]] as const) {
      for (const [key, text] of messages) {
        try {
          icuArguments(text);
        } catch (error) {
          broken.push(`${language} ${key}: ${error instanceof Error ? error.message : "?"}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("asks for the same arguments, as the same kind of value (value, date, time, tag), in both languages except for the reasoned exceptions", () => {
    const differ: string[] = [];
    for (const [key, enText] of enMessages) {
      const arText = arMessages.get(key);
      if (arText === undefined || key in ICU_EXCEPTIONS) continue;
      const a = describeArguments(icuArguments(arText));
      const e = describeArguments(icuArguments(enText));
      if (a.join() !== e.join()) differ.push(`${key}: ar [${a}] en [${e}]`);
    }
    expect(differ).toEqual([]);
  });

  it("keeps the exceptions honest: each names an existing key whose arguments still differ, with a reason", () => {
    for (const [key, reason] of Object.entries(ICU_EXCEPTIONS)) {
      expect(reason.length, key).toBeGreaterThan(20);
      expect(arMessages.has(key) && enMessages.has(key), `${key} exists`).toBe(true);
      const a = describeArguments(icuArguments(arMessages.get(key)!));
      const e = describeArguments(icuArguments(enMessages.get(key)!));
      expect(a.join(), `${key} no longer differs: remove it from icu-exceptions.ts`).not.toBe(e.join());
    }
  });

  it("has no Arabic-Indic digit in either file", () => {
    const found: string[] = [];
    for (const [language, messages] of [["ar", arMessages], ["en", enMessages]] as const) {
      for (const [key, text] of messages) if (/[٠-٩۰-۹]/.test(text)) found.push(`${language} ${key}`);
    }
    expect(found).toEqual([]);
  });

  it("recognises what it guards against (wrong examples)", () => {
    expect(() => icuArguments("{count, plural, one {# item}}")).toThrow();
    expect(() => icuArguments("Hello {name")).toThrow();
    expect(describeArguments(icuArguments("{n} <b>{x}</b> {k, select, a {A} other {B}}"))).toEqual(["b:tag", "k:value", "n:value", "x:value"]);
    // A count worded as a plural in one language and printed as a number in the other is the same argument.
    expect(describeArguments(icuArguments("{n, plural, one {# day} other {# days}}"))).toEqual(describeArguments(icuArguments("{n} days")));
    expect(describeArguments(icuArguments("{d, date, short}"))).not.toEqual(describeArguments(icuArguments("{d}")));
    expect(/[٠-٩۰-۹]/.test("٣")).toBe(true);
  });
});
