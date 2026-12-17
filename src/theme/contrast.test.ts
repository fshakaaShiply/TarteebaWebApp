import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, MINIMUM_RATIO, type ColorToken } from "./contrastPairs";
import { colors } from "./tokens";

// P6-U09: every colour pair the web declares reaches its WCAG ratio, computed from the generated tokens, and the class
// strings of the source hold no text colour on a background colour that is not declared.

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio of two #RRGGBB colours. */
function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const ratio = (fg: ColorToken, bg: ColorToken) => contrastRatio(colors[fg], colors[bg]);

describe("the contrast function", () => {
  it("matches the ratios measured in the design (ux.md §3.4)", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
    expect(ratio("surface", "petrol-700")).toBeCloseTo(9.29, 1);
    expect(ratio("ink-600", "ivory-50")).toBeCloseTo(5.68, 1);
    expect(ratio("apricot-400", "surface")).toBeCloseTo(1.93, 1);
    expect(ratio("petrol-50", "petrol-700")).toBeCloseTo(8.0, 1);
    expect(ratio("sage-300", "petrol-800")).toBeCloseTo(5.78, 1);
  });

  it("finds the two failures the design lists: sage-300 on petrol-700 (4.36) and the old line-strong (2.93)", () => {
    expect(ratio("sage-300", "petrol-700")).toBeLessThan(MINIMUM_RATIO.text);
    expect(contrastRatio("#8C9A93", colors.surface)).toBeLessThan(MINIMUM_RATIO.ui);
  });
});

describe("tokens version 2 (P6-U10)", () => {
  it("has the line-strong that reaches 3:1 on the surface and on the page", () => {
    expect(colors["line-strong"]).toBe("#7E8E86");
    expect(ratio("line-strong", "surface")).toBeGreaterThanOrEqual(3);
    expect(ratio("line-strong", "ivory-50")).toBeGreaterThanOrEqual(3);
  });

  it("keeps the dark-surface focus ring in the stylesheet (P6-U11)", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\[data-surface="dark"\] :focus-visible[^}]*outline-color:\s*var\(--color-petrol-50\)/);
    expect(ratio("petrol-50", "petrol-700")).toBeGreaterThanOrEqual(MINIMUM_RATIO.ui);
  });
});

describe("declared colour pairs", () => {
  it.each(CONTRAST_PAIRS.map((pair) => [`${pair.fg} on ${pair.bg} (${pair.use})`, pair] as const))("%s reaches its minimum", (_name, pair) => {
    expect(ratio(pair.fg, pair.bg)).toBeGreaterThanOrEqual(MINIMUM_RATIO[pair.use]);
  });

  it("name tokens that exist and are declared once", () => {
    const seen = new Set<string>();
    for (const pair of CONTRAST_PAIRS) {
      expect(colors[pair.fg]).toBeDefined();
      expect(colors[pair.bg]).toBeDefined();
      const key = `${pair.fg}/${pair.bg}/${pair.use}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
});

// --- The scan --------------------------------------------------------------------------------------------------------------
//
// What it sees: a text colour class (text-<token>, text-white) and a background class (bg-<token>, bg-white, with or without
// an opacity) in the same class string, or in the same className / clsx / cn / cva call (each branch of a condition on its
// own), under the same variant (hover:, disabled:, md: …; a variant without its own colour takes the plain one). What it does
// not see: a background on a parent and the text colour on a child, a class held in a variable the scan cannot read, and
// the colours an element inherits. The manual pass and axe in the browser (U3) cover those.

type Found = { file: string; line: number; fg: ColorToken; bg: ColorToken };

const TOKEN_ALIASES: Record<string, ColorToken> = { white: "surface" };

function tokenOf(name: string): ColorToken | null {
  const bare = name.replace(/\/\d+$/, "").replace(/^\[.*\]$/, "");
  if (bare in TOKEN_ALIASES) return TOKEN_ALIASES[bare];
  return bare in colors ? (bare as ColorToken) : null;
}

/** The (text, background) pairs of a class list, by variant. */
export function pairsOfClasses(classes: string): { fg: ColorToken; bg: ColorToken }[] {
  const fg = new Map<string, ColorToken>();
  const bg = new Map<string, ColorToken>();
  for (const word of classes.split(/\s+/)) {
    const at = word.lastIndexOf(":");
    const variant = at < 0 ? "" : word.slice(0, at + 1);
    const utility = at < 0 ? word : word.slice(at + 1);
    if (variant.includes("placeholder:") || variant.includes("file:")) continue;
    const text = /^text-(.+)$/.exec(utility);
    const back = /^bg-(.+)$/.exec(utility);
    const textToken = text ? tokenOf(text[1]) : null;
    const backToken = back ? tokenOf(back[1]) : null;
    if (textToken) fg.set(variant, textToken);
    if (backToken) bg.set(variant, backToken);
  }
  const out: { fg: ColorToken; bg: ColorToken }[] = [];
  for (const variant of new Set([...fg.keys(), ...bg.keys()])) {
    const f = fg.get(variant) ?? fg.get("");
    const b = bg.get(variant) ?? bg.get("");
    // A variant that sets neither (only the other half of the pair comes from the plain classes) is the plain pair.
    if (f && b && (fg.has(variant) || bg.has(variant))) out.push({ fg: f, bg: b });
  }
  return out;
}

const CLASS_CALLERS = new Set(["clsx", "cn", "cva", "twMerge", "classNames"]);
const MAX_COMBINATIONS = 256;

/** Each way a class expression can come out: a branch of a condition, with or without the part after `&&`. */
function alternatives(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [[node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ")];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return alternatives(node.expression);
  if (ts.isJsxExpression(node)) return node.expression ? alternatives(node.expression) : [""];
  if (ts.isConditionalExpression(node)) return [...alternatives(node.whenTrue), ...alternatives(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return ["", ...alternatives(node.right)];
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return [...alternatives(node.left), ...alternatives(node.right)];
    if (op === ts.SyntaxKind.PlusToken) return product([alternatives(node.left), alternatives(node.right)]);
    return [""];
  }
  if (ts.isArrayLiteralExpression(node)) return product(node.elements.map(alternatives));
  if (ts.isObjectLiteralExpression(node)) {
    // clsx({ "bg-x": condition }): each key is on or off.
    return product(node.properties.map((p) => (ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.name) ? ["", p.name.text] : [""])));
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CLASS_CALLERS.has(node.expression.text)) return product(node.arguments.map(alternatives));
  return [""];
}

function product(lists: string[][]): string[] {
  let out = [""];
  for (const list of lists) {
    if (out.length * list.length > MAX_COMBINATIONS) return [...out, ...list];
    out = out.flatMap((a) => list.map((b) => `${a} ${b}`));
  }
  return out;
}

export function scanSource(file: string, content: string): Found[] {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Found[] = [];
  const add = (node: ts.Node, classes: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    for (const pair of pairsOfClasses(classes)) found.push({ file, line, ...pair });
  };
  const visit = (node: ts.Node) => {
    // Every string on its own (a table of tone classes held in a constant) …
    if (ts.isStringLiteralLike(node)) add(node, node.text);
    if (ts.isTemplateExpression(node)) add(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" "));
    // … and a className or class call as a whole.
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "className" && node.initializer) for (const classes of alternatives(node.initializer)) add(node, classes);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CLASS_CALLERS.has(node.expression.text)) for (const classes of alternatives(node)) add(node, classes);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const seen = new Set<string>();
  return found.filter((f) => {
    const key = `${f.line} ${f.fg} ${f.bg}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

function sourceFiles(): string[] {
  return readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith(".d.ts") && !file.startsWith("test/") && !file.startsWith("theme/tokens") && !file.startsWith("lib/api/"))
    .map((file) => `src/${file}`);
}

const DECLARED = new Set(CONTRAST_PAIRS.filter((pair) => pair.use !== "decorative").map((pair) => `${pair.fg}/${pair.bg}`));

describe("the colour scan", () => {
  it("sees a text colour and a background in the same class string, and in the same call", () => {
    const code = `
      const a = <p className="bg-petrol-700 text-sage-300 hover:text-white">x</p>;
      const b = <p className={clsx("bg-surface", on ? "text-danger-700" : "text-ink-900", "p-2")}>x</p>;
      const c = <p className={cn("bg-neutral-100", on && "text-ink-600")}>x</p>;
      const d = <p className="text-ink-900 bg-ivory-50/90 text-sm text-start">x</p>;`;
    const pairs = scanSource("sample.tsx", code).map((p) => `${p.fg}/${p.bg}`);
    expect(pairs).toContain("sage-300/petrol-700");
    expect(pairs).toContain("surface/petrol-700"); // hover:text-white on the plain background
    expect(pairs).toContain("danger-700/surface");
    expect(pairs).toContain("ink-900/surface");
    expect(pairs).toContain("ink-600/neutral-100");
    expect(pairs).toContain("ink-900/ivory-50");
  });

  it("does not take a size or an alignment for a colour, and lets a placeholder colour alone", () => {
    expect(pairsOfClasses("bg-surface text-sm text-start text-left text-xl")).toEqual([]);
    expect(pairsOfClasses("bg-surface placeholder:text-ink-600")).toEqual([]);
  });

  it("fails on an undeclared pair (the wrong example)", () => {
    const wrong = scanSource("wrong.tsx", `const x = <span className="bg-petrol-700 text-sage-300">x</span>;`);
    expect(wrong.filter((p) => !DECLARED.has(`${p.fg}/${p.bg}`) || ratio(p.fg, p.bg) < MINIMUM_RATIO.text)).toEqual([
      { file: "wrong.tsx", line: 1, fg: "sage-300", bg: "petrol-700" },
    ]);
  });

  it("finds no text on a background in the source that is not declared with a ratio it reaches", () => {
    const undeclared: string[] = [];
    let seen = 0;
    for (const file of sourceFiles()) {
      for (const pair of scanSource(file, readFileSync(file, "utf8"))) {
        seen += 1;
        if (!DECLARED.has(`${pair.fg}/${pair.bg}`)) undeclared.push(`${pair.file}:${pair.line} ${pair.fg} on ${pair.bg}`);
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect([...new Set(undeclared)]).toEqual([]);
  });

});

describe("dark surfaces (P6-U11)", () => {
  // The global focus ring is petrol-700: on a petrol-700 or ink-900 surface it is invisible, so each wide dark surface that
  // holds links or buttons says data-surface="dark" (globals.css turns the ring petrol-50 inside it).
  const SURFACES: [file: string, background: string][] = [
    ["src/app/admin/_components/AdminPanel.tsx", "w-[248px] shrink-0 overflow-y-auto bg-petrol-700"],
    ["src/app/admin/_components/AdminPanel.tsx", "w-[280px] max-w-[85vw] overflow-y-auto bg-petrol-700"],
    ["src/app/admin/(auth)/layout.tsx", "bg-petrol-700 p-8 text-white"],
    ["src/app/(customer)/_components/SiteFooter.tsx", "bg-ink-900 py-12"],
    ["src/app/(customer)/_components/Areas.tsx", "rounded-xl bg-petrol-700"],
  ];
  it.each(SURFACES)("%s: the element with %s is data-surface=dark", (file, background) => {
    const code = readFileSync(file, "utf8");
    const at = code.indexOf(background);
    expect(at).toBeGreaterThan(0);
    const open = code.lastIndexOf("<", at);
    const tag = code.slice(open, code.indexOf(">", at));
    expect(tag).toContain('data-surface="dark"');
  });

  it("the side bar and the sign-in panel keep no sage-300 text on petrol-700", () => {
    for (const file of ["src/app/admin/_components/SideNav.tsx", "src/app/admin/(auth)/layout.tsx"]) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (/text-sage-300/.test(line)) expect(line, file).toContain("bg-petrol-800");
      }
    }
  });
});
