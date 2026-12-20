// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/server/csp";

/*
 * What recharts does to the page, against the ENFORCED policy of slice S4 (P6 W1 item 4). jsdom does not enforce a CSP, so
 * this checks the two halves that can be checked in code: the policy allows what the library does (inline style attributes),
 * and the library does none of what the policy forbids (eval, new Function, a <style> element, inline script, remote loads).
 * What only a real browser can prove: that ResponsiveContainer's ResizeObserver and the SVG measuring run under the live
 * header, and that no violation report reaches /csp-report. That is on the browser checklist in the hand-over (W1.md).
 */

const policy = buildCsp({ nonce: "bm9uY2U=", mode: "enforce", imgOrigins: [], dev: false });
const directive = (name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("the enforced policy and recharts", () => {
  it("allows inline style attributes (recharts positions with style=) and no nonce disables that", () => {
    const style = directive("style-src");
    expect(style).toContain("'unsafe-inline'");
    expect(style).not.toContain("nonce-");
    expect(style).not.toContain("sha256-");
  });

  it("forbids eval, so the library must not need it", () => {
    expect(directive("script-src")).not.toContain("'unsafe-eval'");
    expect(directive("script-src")).not.toContain("'unsafe-inline'");
    expect(directive("connect-src")).toBe("connect-src 'self'");
  });

  it("recharts' own code does not use eval, new Function, a style element, a script element or a remote load", () => {
    const require = createRequire(import.meta.url);
    const root = dirname(require.resolve("recharts/package.json"));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".js")) files.push(path);
      }
    };
    walk(join(root, "es6"));
    expect(files.length).toBeGreaterThan(50);
    const found: string[] = [];
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      if (/\beval\s*\(/.test(code)) found.push(`${file}: eval`);
      if (/new\s+Function\s*\(/.test(code)) found.push(`${file}: new Function`);
      if (/createElement\(\s*['"](style|script|link)['"]/.test(code)) found.push(`${file}: createElement style/script/link`);
      if (/insertRule|adoptedStyleSheets|document\.write/.test(code)) found.push(`${file}: stylesheet or document.write`);
      if (/\bfetch\(|XMLHttpRequest|sendBeacon/.test(code)) found.push(`${file}: network call`);
    }
    expect(found).toEqual([]);
  });
});
