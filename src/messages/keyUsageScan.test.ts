import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkKeyUsage, entryKey, type Context } from "@/test/keyUsageCheck";
import { scanKeyUsage, type MessageUse } from "@/test/keyUsage";

/*
 * Proof for the scanner and its checks (P6-U05): a small made-up component under src/test/fixtures/keyscan holds one
 * of each kind of call; the scanner must see them, and the checks must fail on wrong messages.
 */

const scan = scanKeyUsage(join(process.cwd(), "src", "test", "fixtures", "keyscan"));
const by = (keyText: string) => scan.uses.filter((u) => u.keyText === keyText);
const one = (keyText: string): MessageUse => {
  const found = by(keyText);
  expect(found, keyText).toHaveLength(1);
  return found[0];
};

const messages = {
  sample: {
    plain: "Plain",
    withArgs: "Hello {name}",
    noArgsGiven: "Hello {name}",
    mode: { fast: "Fast", slow: "Slow" },
    dyn: { a: "A" },
    rich: "<b>bold</b> {n}",
    group: { x: "X" },
    fromHelper: "From helper",
  },
  top: { level: "Top" },
  made: { inMade: "Made" },
};
const context = (overrides: Partial<Context> = {}): Context => ({
  locales: { ar: messages, en: messages },
  dynamic: {},
  translators: {},
  schemaEnum: () => null,
  ...overrides,
});

describe("the key scanner", () => {
  it("finds each kind of call with its namespace", () => {
    expect(one('"plain"')).toMatchObject({ method: "call", namespaces: ["sample"], keys: ["plain"], guarded: false });
    expect(one('"withArgs"').passed).toEqual(["name"]);
    expect(one('"noArgsGiven"').noValues).toBe(true);
    expect(one("`mode.${mode}`").keys).toEqual(["mode.fast", "mode.slow"]);
    expect(one('"rich"')).toMatchObject({ method: "rich", passed: ["b", "n"] });
    expect(one('"group"').method).toBe("raw");
    expect(one('"top.level"').namespaces).toEqual([""]);
    expect(one('"inMade"').namespaces).toEqual(["made"]);
  });

  it("follows a translator handed to a function, and sees a guarded lookup", () => {
    expect(one('"fromHelper"').namespaces).toEqual(["sample"]);
    const dyn = by("`dyn.${code}`").filter((u) => u.method !== "has");
    expect(dyn.map((u) => [u.keys, u.guarded])).toEqual([[null, true], [null, false]]);
  });

  it("marks an `as never` key as optional", () => {
    expect(one('"optional" as never').optional).toBe(true);
  });
});

describe("the key checks, on wrong examples", () => {
  it("pass the right messages (the fixture's own words, with the one run-time key registered)", () => {
    const registered = `${one('"plain"').file}::t(\`dyn.\${code}\`)`;
    const ok = checkKeyUsage(scan.uses, context({ dynamic: { [registered]: { group: "dyn", reason: "the fixture's run-time key" } } }));
    // noArgsGiven needs {name} and is given none: the one genuine problem of the fixture.
    expect(ok.problems.map((p) => p.replace(/^.*?\d+ /, ""))).toEqual(['t("noArgsGiven"): sample.noArgsGiven needs name and the call passes nothing']);
  });

  it("fail on a key one language lacks, a group asked for as a message, a missing argument and an unregistered run-time key", () => {
    const missingAr = { ...messages, sample: { ...messages.sample, plain: undefined } };
    const result = checkKeyUsage(scan.uses, context({ locales: { ar: JSON.parse(JSON.stringify(missingAr)), en: { ...messages, sample: { ...messages.sample, plain: "Plain", mode: "not a group" } } } }));
    const text = result.problems.join("\n");
    expect(text).toContain("ar lacks sample.plain");
    expect(text).toContain("sample.mode.fast");
    expect(text).toContain('a key built at run time; list ');
    expect(text).toContain("sample.noArgsGiven needs name");
  });

  it("fail on a registry entry nothing uses (checked by the key test) and know the entry's key shape", () => {
    expect(entryKey(one('"plain"'))).toMatch(/sample\.tsx::t\("plain"\)$/);
  });

  it("fail on an argument a message needs when the call has other values", () => {
    const wrong = { ...messages, sample: { ...messages.sample, withArgs: "Hello {name} {other}" } };
    const result = checkKeyUsage(scan.uses, context({ locales: { ar: wrong, en: wrong } }));
    expect(result.problems.join("\n")).toContain("sample.withArgs needs other");
  });
});
