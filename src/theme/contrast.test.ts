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

/** `fg` at `alpha` painted over `bg`, as the browser mixes it (sRGB, channel by channel). */
function blend(fg: string, bg: string, alpha: number): string {
  const at = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(alpha * at(fg, i) + (1 - alpha) * at(bg, i)).toString(16).padStart(2, "0")).join("")}`;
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
// What it sees: a text colour class (text-<token>, text-white) and a background class (bg-<token>, bg-white) in the same class
// string, or in the same className / clsx / cn / cva call (each branch of a condition on its own), under the same variant
// (hover:, disabled:, placeholder:, md: …; a variant without its own colour takes the plain one). The text's own opacity
// (text-ink-600/70) is blended over the background. Text faded without a background beside it, and an element faded as a
// whole (opacity-70), cannot be judged here: they are errors unless listed below with the reason. What it does not see: a
// background on a parent and the text colour on a child, what lies under a background with an opacity (it counts as the full
// colour), a class held in a variable the scan cannot read, and the colours an element inherits. The manual pass and axe in
// the browser (U3) cover those.

type Pair = { fg: ColorToken; bg: ColorToken; alpha: number };
type Faded = { faded: string };
type Found = { file: string; line: number } & (Pair | Faded);

const TOKEN_ALIASES: Record<string, ColorToken> = { white: "surface" };

/** A colour class's token and opacity: "ink-600/70", "ink-600/[.7]"; null for a size, an alignment, any other colour. */
function tokenOf(name: string): { token: ColorToken; alpha: number } | null {
  const parts = /^([^/]+?)(?:\/(?:(\d+(?:\.\d+)?)|\[([\d.]+)(%?)\]))?$/.exec(name);
  if (!parts) return null;
  const token = parts[1] in TOKEN_ALIASES ? TOKEN_ALIASES[parts[1]] : parts[1] in colors ? (parts[1] as ColorToken) : null;
  const alpha = parts[2] ? Number(parts[2]) / 100 : parts[3] ? Number(parts[3]) / (parts[4] ? 100 : 1) : 1;
  return token && { token, alpha };
}

/** The (text, background) pairs of a class list, by variant, and what is faded without a background to judge it on. */
function coloursOfClasses(classes: string): { pairs: Pair[]; faded: string[] } {
  const fg = new Map<string, { token: ColorToken; alpha: number }>();
  const bg = new Map<string, ColorToken>();
  const faded: string[] = [];
  for (const word of classes.split(/\s+/)) {
    const at = word.lastIndexOf(":");
    const variant = at < 0 ? "" : word.slice(0, at + 1);
    const utility = at < 0 ? word : word.slice(at + 1);
    const text = /^text-(.+)$/.exec(utility);
    const back = /^bg-(.+)$/.exec(utility);
    const textToken = text ? tokenOf(text[1]) : null;
    const backToken = back ? tokenOf(back[1]) : null;
    if (textToken) fg.set(variant, textToken);
    if (backToken) bg.set(variant, backToken.token);
    // 0 and 100 are a hidden and a plain element; a disabled control is exempt (1.4.3).
    if (/^opacity-(?!0$|100$)/.test(utility) && !/disabled/.test(variant)) faded.push(word);
  }
  const pairs: Pair[] = [];
  for (const variant of new Set([...fg.keys(), ...bg.keys()])) {
    const f = fg.get(variant) ?? fg.get("");
    const b = bg.get(variant) ?? bg.get("");
    // A variant that sets neither (only the other half of the pair comes from the plain classes) is the plain pair.
    if (f && b) pairs.push({ fg: f.token, bg: b, alpha: f.alpha });
    else if (f && f.alpha < 1) faded.push(`${variant}text-${f.token}/${Math.round(f.alpha * 100)}`);
  }
  return { pairs, faded };
}

const pairsOfClasses = (classes: string) => coloursOfClasses(classes).pairs;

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

function scanSource(file: string, content: string): Found[] {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Found[] = [];
  const add = (node: ts.Node, classes: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const { pairs, faded } = coloursOfClasses(classes);
    for (const pair of pairs) found.push({ file, line, ...pair });
    for (const word of faded) found.push({ file, line, faded: word });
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
    const key = `${f.line} ${"faded" in f ? f.faded : `${f.fg}/${f.alpha} ${f.bg}`}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

function sourceFiles(): string[] {
  return readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith(".d.ts") && !file.startsWith("test/") && !file.startsWith("theme/tokens") && !file.startsWith("lib/api/"))
    .map((file) => `src/${file}`);
}

// A text-* class draws text (or an icon in it), so only a `text` pair will do: one declared for borders and icons reaches 3:1.
const TEXT_PAIRS = new Set(CONTRAST_PAIRS.filter((pair) => pair.use === "text").map((pair) => `${pair.fg}/${pair.bg}`));

// Faded on purpose. "<file under src> <class>" -> why it may be.
const INACTIVE = "inactive: not built yet, locked or disabled (exempt, 1.4.3)";
const BUSY = "only while the same content is being read again; it is announced as busy and comes back within the request";
const FADED: Record<string, string> = {
  "app/admin/_components/SideNav.tsx text-petrol-50/60": INACTIVE,
  "components/admin/FileField.tsx opacity-70": INACTIVE,
  "components/admin/DataTable.tsx opacity-60": BUSY,
  "app/admin/(panel)/finance/FinanceSummaryScreen.tsx opacity-60": BUSY,
  "app/admin/(panel)/reports/ReportsScreen.tsx opacity-60": BUSY,
  "app/admin/(panel)/schedule/ScheduleGrid.tsx opacity-60": BUSY,
  "app/admin/(panel)/settings/notifications/[id]/TemplateEditorScreen.tsx opacity-60": BUSY,
  "app/admin/(panel)/trips/RoundPanel.tsx opacity-70": BUSY,
  "components/admin/Toast.tsx opacity-80": "the toast's close icon, at least 3:1 at 80 % on each tone",
};
const fadedKey = (file: string, word: string) => `${file.replace(/^src\//, "")} ${word}`;

/** Why a find is an error, or null. */
function faultOf(found: Found): string | null {
  const where = `${found.file}:${found.line}`;
  if ("faded" in found) return fadedKey(found.file, found.faded) in FADED ? null : `${where} ${found.faded}: faded, and nothing here says on what`;
  const name = `${found.fg} on ${found.bg}`;
  if (!TEXT_PAIRS.has(`${found.fg}/${found.bg}`)) return `${where} ${name}: not declared for text`;
  if (found.alpha === 1) return null;
  const reached = contrastRatio(blend(colors[found.fg], colors[found.bg], found.alpha), colors[found.bg]);
  return reached >= MINIMUM_RATIO.text ? null : `${where} ${name} at ${Math.round(found.alpha * 100)} %: ${reached.toFixed(2)}:1`;
}

const faultsOf = (file: string, content: string) => scanSource(file, content).map(faultOf).filter((fault) => fault !== null);

describe("the colour scan", () => {
  it("sees a text colour and a background in the same class string, and in the same call", () => {
    const code = `
      const a = <p className="bg-petrol-700 text-sage-300 hover:text-white">x</p>;
      const b = <p className={clsx("bg-surface", on ? "text-danger-700" : "text-ink-900", "p-2")}>x</p>;
      const c = <p className={cn("bg-neutral-100", on && "text-ink-600")}>x</p>;
      const d = <p className="text-ink-900 bg-ivory-50/90 text-sm text-start">x</p>;`;
    const pairs = scanSource("sample.tsx", code).map((p) => ("faded" in p ? p.faded : `${p.fg}/${p.bg}`));
    expect(pairs).toContain("sage-300/petrol-700");
    expect(pairs).toContain("surface/petrol-700"); // hover:text-white on the plain background
    expect(pairs).toContain("danger-700/surface");
    expect(pairs).toContain("ink-900/surface");
    expect(pairs).toContain("ink-600/neutral-100");
    expect(pairs).toContain("ink-900/ivory-50");
  });

  it("does not take a size, a line height or an alignment for a colour", () => {
    expect(coloursOfClasses("bg-surface text-sm text-start text-left text-xl text-sm/6 text-[15px] text-[26px]/[34px]")).toEqual({ pairs: [], faded: [] });
  });

  it("reads a placeholder's colour and the opacity of a colour", () => {
    expect(pairsOfClasses("bg-surface text-ink-900 placeholder:text-ink-600/70")).toEqual([
      { fg: "ink-900", bg: "surface", alpha: 1 },
      { fg: "ink-600", bg: "surface", alpha: 0.7 },
    ]);
    expect(pairsOfClasses("bg-surface text-ink-600/[.45]")).toEqual([{ fg: "ink-600", bg: "surface", alpha: 0.45 }]);
    expect(pairsOfClasses("bg-surface text-ink-600/[45%]")).toEqual([{ fg: "ink-600", bg: "surface", alpha: 0.45 }]);
    // 70 % of ink-600 on white is what the admin fields' placeholders were.
    expect(contrastRatio(blend(colors["ink-600"], colors.surface, 0.7), colors.surface)).toBeCloseTo(3.23, 1);
  });

  it.each([
    ["an undeclared pair", "bg-petrol-700 text-sage-300", "sage-300 on petrol-700: not declared for text"],
    ["a colour declared for borders and icons only", "bg-surface px-2 text-[11px] text-line-strong", "line-strong on surface: not declared for text"],
    ["a declared colour faded below its ratio", "bg-surface text-ink-600/40", "ink-600 on surface at 40 %: "],
    ["a faded placeholder", "bg-surface text-ink-900 placeholder:text-ink-600/70", "ink-600 on surface at 70 %: 3.2"],
    ["faded text with its background elsewhere", "text-sm text-ink-600/70", "text-ink-600/70: faded"],
    ["text faded with its element", "text-sm opacity-70", "opacity-70: faded"],
  ])("fails on %s (the wrong example)", (_name, classes, fault) => {
    const faults = faultsOf("src/wrong.tsx", `const x = <span className="${classes}">x</span>;`);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain(`src/wrong.tsx:1 ${fault}`);
  });

  it("lets a declared colour pass at an opacity that keeps its ratio, and a disabled control fade", () => {
    expect(faultsOf("src/right.tsx", `const x = <span className="bg-surface text-ink-900/80 disabled:opacity-60 hover:opacity-100">x</span>;`)).toEqual([]);
  });

  it("finds no text on a background in the source that is not declared for text or does not reach its ratio", () => {
    const found = sourceFiles().flatMap((file) => scanSource(file, readFileSync(file, "utf8")));
    expect(found.length).toBeGreaterThan(50);
    expect(found.map(faultOf).filter((fault) => fault !== null)).toEqual([]);
    // The placeholders of every admin field are among what it saw.
    expect(found).toContainEqual(expect.objectContaining({ file: "src/components/admin/Field.tsx", fg: "ink-600", bg: "surface", alpha: 1 }));
    // A reason nothing needs any more would hide a later fault.
    const faded = new Set(found.map((f) => ("faded" in f ? fadedKey(f.file, f.faded) : "")));
    expect(Object.keys(FADED).filter((key) => !faded.has(key))).toEqual([]);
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
