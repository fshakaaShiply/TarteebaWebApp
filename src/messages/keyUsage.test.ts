import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { flattenMessages } from "@/test/icu";
import { scanKeyUsage } from "@/test/keyUsage";
import { checkKeyUsage } from "@/test/keyUsageCheck";
import ar from "./ar.json";
import { DYNAMIC_KEYS, TRANSLATOR_NAMESPACES } from "./dynamic-keys";
import en from "./en.json";

/*
 * P6-U05: every message key the code asks for exists in both languages, ICU arguments are passed, and every key the
 * type checker cannot list is registered in dynamic-keys.ts. The scan itself is src/test/keyUsage.ts.
 */

const scan = scanKeyUsage();
const outcome = checkKeyUsage(scan.uses, { locales: { ar, en }, dynamic: DYNAMIC_KEYS, translators: TRANSLATOR_NAMESPACES, schemaEnum: scan.schemaEnum });

describe("message keys used by the code", () => {
  it("finds the calls (a scan that sees nothing would pass everything)", () => {
    expect(scan.uses.length).toBeGreaterThan(5000);
    expect(scan.uses.some((u) => u.method === "rich")).toBe(true);
    expect(scan.uses.some((u) => u.method === "has")).toBe(true);
    // A server component's translator and a translator made by createTranslator are followed too.
    expect(scan.uses.some((u) => u.file.endsWith("PaymentResult.tsx") && u.namespaces?.includes("paymentResult"))).toBe(true);
    expect(scan.dynamicNamespaces).toEqual([]);
  });

  it("asks only for keys that exist in both languages, with their arguments, and every run-time key is registered", () => {
    expect(outcome.problems).toEqual([]);
  });

  it("keeps the registry free of entries no call uses", () => {
    expect(Object.keys(DYNAMIC_KEYS).filter((k) => !outcome.usedEntries.has(k))).toEqual([]);
    expect(Object.keys(TRANSLATOR_NAMESPACES).filter((k) => !outcome.usedTranslators.has(k))).toEqual([]);
    for (const [key, entry] of Object.entries({ ...DYNAMIC_KEYS, ...TRANSLATOR_NAMESPACES })) expect(entry.reason.length, key).toBeGreaterThan(15);
  });

  it("writes the keys no code asks for to test-results/unused-keys.txt (P6-U28: listed, never failing)", () => {
    const wildcard = [...outcome.usedKeys].filter((k) => k.endsWith(".*")).map((k) => k.slice(0, -1));
    const unused = flattenMessages(en)
      .map(([key]) => key)
      .filter((key) => !outcome.usedKeys.has(key) && !wildcard.some((w) => key.startsWith(w)))
      .sort();
    mkdirSync(join(process.cwd(), "test-results"), { recursive: true });
    writeFileSync(join(process.cwd(), "test-results", "unused-keys.txt"), `${unused.length} message keys that no code asks for by name\n${unused.join("\n")}\n`);
    expect(unused.length).toBeLessThan(flattenMessages(en).length);
  });
});
