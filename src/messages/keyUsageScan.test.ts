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
    optional: "Optional",
    chosen: "Chosen",
    chosenInPlace: "Chosen in place",
    otherName: "Other name",
    direct: "Direct",
    half: "Half",
    LIMIT: "{max} at most",
    BUSY: "Busy",
  },
  second: { chosen: "Chosen", chosenInPlace: "Chosen in place" },
  top: { level: "Top" },
  made: { inMade: "Made" },
};
type Messages = typeof messages;
/** The messages with `sample` changed; undefined takes a key out, as a deleted message would be. */
const withSample = (sample: Record<string, unknown>): Messages => JSON.parse(JSON.stringify({ ...messages, sample: { ...messages.sample, ...sample } })) as Messages;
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

  it("reads an `as never` key as any other", () => {
    expect(one('"optional" as never').keys).toEqual(["optional"]);
  });

  it("follows a translator chosen by a condition, under another name or called where it is made", () => {
    expect(one('"chosen"').namespaces).toEqual(["sample", "second"]);
    expect(one('"chosenInPlace"').namespaces).toEqual(["sample", "second"]);
    expect(one('"otherName"').namespaces).toEqual(["sample"]);
    expect(one('"direct"')).toMatchObject({ method: "call", namespaces: ["sample"] });
  });

  it("reports what it cannot follow instead of leaving it out", () => {
    expect(one('"held"')).toMatchObject({ callee: "words.t", namespaces: null });
    expect(scan.unresolved).toEqual([{ file: "sample.tsx", line: expect.any(Number), text: "(key) => key" }]);
  });
});

const DYN = "sample.tsx::t(`dyn.${code}`)";
const CODE = "sample.tsx::t(code)";
const HELD = "sample.tsx::words.t";
/** Everything the fixture needs to pass. */
const registered = (entries: Context["dynamic"] = {}): Partial<Context> => ({
  dynamic: {
    [DYN]: { group: "dyn", values: ["a"], reason: "the fixture's run-time key" },
    [CODE]: { group: "", values: ["LIMIT", "BUSY"], handledBefore: ["LIMIT"], reason: "the fixture's error codes" },
    ...entries,
  },
  translators: { [HELD]: { namespaces: ["top"], reason: "the fixture's translator in an object" } },
});
/** The problems beside the fixture's one genuine gap: noArgsGiven needs {name} and is given none. */
const problemsWith = (overrides: Partial<Context>) => {
  const problems = checkKeyUsage(scan.uses, context({ ...registered(), ...overrides })).problems.map((p) => p.replace(/^.*?\d+ /, ""));
  expect(problems).toContain('t("noArgsGiven"): sample.noArgsGiven needs name and the call passes nothing');
  return problems.filter((p) => !p.startsWith('t("noArgsGiven")'));
};
const both = (wrong: Messages) => ({ locales: { ar: wrong, en: wrong } });

describe("the key checks, on wrong examples", () => {
  it("pass the right messages (the fixture's own words, with its run-time keys registered)", () => {
    const top = { ...messages, top: { ...messages.top, held: "Held" } };
    expect(problemsWith(both(top))).toEqual([]);
  });

  it("fail on a message deleted from either namespace of a chosen translator, and from one called where it is made", () => {
    const top = { ...messages, top: { ...messages.top, held: "Held" } };
    expect(problemsWith(both({ ...top, second: { chosenInPlace: "x" } } as unknown as Messages))).toEqual(['t("chosen"): ar lacks second.chosen']);
    expect(problemsWith(both({ ...withSample({ direct: undefined }), top: top.top } as Messages))).toEqual(['useTranslations("sample")("direct"): ar lacks sample.direct']);
  });

  it("fail on a translator they cannot place, unless its namespaces are registered", () => {
    expect(problemsWith({ translators: {} })).toEqual([`words.t("held"): translator of unknown origin (register ${HELD} in TRANSLATOR_NAMESPACES)`]);
    expect(problemsWith({})).toEqual(['words.t("held"): ar lacks top.held']);
  });

  it("fail on an `as never` key without words that no t.has guards", () => {
    expect(problemsWith(both(withSample({ optional: undefined })))).toContain('t("optional" as never): ar lacks sample.optional');
  });

  it("fail on a deleted message of a registered key, and on an entry that lists no values", () => {
    expect(problemsWith({ locales: { ar: withSample({ BUSY: undefined }), en: messages } })).toContain("t(code): dynamic key ar lacks sample.BUSY");
    expect(problemsWith(registered({ [DYN]: { group: "dyn", values: [], reason: "nothing listed" } }))).toContain("t(`dyn.${code}`): group dyn lists no values");
    expect(problemsWith(registered({ [DYN]: { group: "dyn", schema: "Gone", reason: "no such enum" } }))).toContain("t(`dyn.${code}`): schema Gone is not an enum of strings");
    expect(problemsWith({ ...registered({ [DYN]: { group: "dyn", schema: "Dyn", reason: "an enum with one value more" } }), schemaEnum: () => ["a", "b"] })).toContain("t(`dyn.${code}`): dynamic key ar lacks sample.dyn.b");
  });

  it("fail on a figure the words of a registered key need and the call does not pass", () => {
    expect(problemsWith(both(withSample({ dyn: { a: "{n} left" } })))).toContain("t(`dyn.${code}`): sample.dyn.a needs n and the call passes nothing");
    expect(problemsWith(registered({ [CODE]: { group: "", values: ["LIMIT", "BUSY"], reason: "the case before is not named" } }))).toContain("t(code): sample.LIMIT needs max and the call passes nothing");
  });

  it("fail on a `handledBefore` that is not so", () => {
    const listed = (handledBefore: string[], values = ["LIMIT", "BUSY"]) => problemsWith(registered({ [CODE]: { group: "", values, handledBefore, reason: "wrong on purpose" } }));
    expect(listed(["LIMIT", "BUSY"])).toEqual(expect.arrayContaining([expect.stringContaining("lists BUSY, and no other call"), expect.stringContaining("lists BUSY, whose words need nothing")]));
    expect(listed(["LIMIT"], ["BUSY"])).toContain("t(code): handledBefore lists LIMIT, which is not one of the values");
  });

  it("fail on an entry for a call whose keys the type names", () => {
    const entry = registered({ "sample.tsx::t(`mode.${mode}`)": { group: "mode", values: ["fast"], reason: "hides the other one" } });
    expect(problemsWith(entry)).toEqual(expect.arrayContaining([expect.stringContaining("t(`mode.${mode}`): its keys are known to the type checker")]));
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

  it("know the key of a registry entry", () => {
    expect(entryKey(one('"plain"'))).toMatch(/sample\.tsx::t\("plain"\)$/);
  });

  it("fail on an argument a message needs when the call has other values", () => {
    const wrong = { ...messages, sample: { ...messages.sample, withArgs: "Hello {name} {other}" } };
    const result = checkKeyUsage(scan.uses, context({ locales: { ar: wrong, en: wrong } }));
    expect(result.problems.join("\n")).toContain("sample.withArgs needs other");
  });
});
