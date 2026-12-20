import eslintComments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

/*
 * Rules of words, direction, numbers and accessibility (Phase 6, design ux.md §3.3, P6-U08). They are errors. A disable
 * comment names its rule and says why (`-- reason`); a blanket disable is an error too (L8).
 * src/test/lintRules.test.ts proves each rule with a small wrong example, against this file.
 *
 * ESLint replaces the options of a rule instead of merging them, so `no-restricted-syntax` has exactly one
 * configuration per group of files: the lists below are put together at the bottom.
 */

// Two or more letters, Latin or Arabic: a word. A lone symbol, a digit, a separator and punctuation are not.
const WORD = "[A-Za-z؀-ۿ]{2,}";

// The strings an expression in braces can show: the string itself, a branch of `a ? "…" : "…"`, `a && "…"`, `a ?? "…"` or
// `"…" + a` (three deep), and the words of a template. The arguments of a call (`t("…")`) and a comparison are none.
const CHOICE = " > :matches(ConditionalExpression, LogicalExpression, BinaryExpression[operator='+'])";
const wordsIn = (container) =>
  [0, 1, 2, 3]
    .map((depth) => container + CHOICE.repeat(depth))
    .flatMap((parent) => [`${parent} > Literal[value=/${WORD}/]`, `${parent} > TemplateLiteral > TemplateElement[value.raw=/${WORD}/]`])
    .join(", ");

const L1 = [
  {
    selector: `JSXText[value=/${WORD}/]`,
    message: 'L1: text that people read comes from the message files (t("…")), not from the JSX. A brand name needs a disable comment with its reason.',
  },
  {
    selector: wordsIn(":matches(JSXElement, JSXFragment) > JSXExpressionContainer"),
    message: 'L1: text that people read comes from the message files (t("…")), not from a string in the JSX.',
  },
];

// What a screen reader says, and the props through which our components take the words they show (Button, TextField,
// Notice, EmptyState, Dialog …). A new component with another text prop adds its name here.
const NAMING_ATTRIBUTES =
  "/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|title|alt|placeholder|label|hint|description|subtitle|helper|error|[A-Za-z]+Label|(?!enterKeyHint$)[A-Za-z]+Hint)$/";
const L2 = [
  {
    selector: `JSXAttribute[name.name=${NAMING_ATTRIBUTES}] > Literal[value=/${WORD}/]`,
    message: "L2: the name, hint, placeholder, title or label of a control comes from the message files, not from a literal. A format example that is not a word needs a disable comment with its reason.",
  },
  {
    selector: wordsIn(`JSXAttribute[name.name=${NAMING_ATTRIBUTES}] > JSXExpressionContainer`),
    message: "L2: the name, hint, placeholder, title or label of a control comes from the message files, not from a literal.",
  },
];

// A utility that names a side instead of a direction: ml-2, -mr-1, pl-3, left-0, inset-l-0, border-r, rounded-tl-lg,
// text-left, float-right, scroll-mr-2, behind any variant prefix (md:, rtl:, [&>svg]:). The logical ones are ms-, me-, ps-,
// pe-, start-, end-, inset-s-, border-s, rounded-s, rounded-ss, text-start, float-start.
const PHYSICAL =
  "(^|\\s)(\\S+:)*(-?m[lr]-|-?p[lr]-|left-|right-|inset-[lr]-|border-[lr](-|\\s|$)|rounded-[lr](-|\\s|$)|rounded-[tb][lr](-|\\s|$)|text-(left|right)(\\s|$)|float-(left|right)(\\s|$)|clear-(left|right)(\\s|$)|scroll-[mp][lr]-)";
const CLASS_CALLERS = "/^(clsx|cn|cva|twMerge|classNames)$/";
const L3_MESSAGE = "L3: no physical direction in a class: use ms-/me-/ps-/pe-/start-/end-/border-s/border-e/rounded-s/rounded-e/text-start/text-end (a right-to-left page mirrors them).";
const L3 = [
  { selector: `JSXAttribute[name.name="className"] Literal[value=/${PHYSICAL}/]`, message: L3_MESSAGE },
  { selector: `JSXAttribute[name.name="className"] TemplateElement[value.raw=/${PHYSICAL}/]`, message: L3_MESSAGE },
  { selector: `CallExpression[callee.name=${CLASS_CALLERS}] Literal[value=/${PHYSICAL}/]`, message: L3_MESSAGE },
  { selector: `CallExpression[callee.name=${CLASS_CALLERS}] TemplateElement[value.raw=/${PHYSICAL}/]`, message: L3_MESSAGE },
];

// An icon that points somewhere must mirror in a right-to-left page: rtl:-scale-x-100, rtl:rotate-180 or ltr:rotate-180.
const DIRECTIONAL_ICONS = "/^(ChevronLeft|ChevronRight|ChevronsLeft|ChevronsRight|ArrowLeft|ArrowRight|Undo2|Redo2|LogIn|LogOut|CornerDownLeft|CornerDownRight)$/";
const MIRRORED = "/(^|\\s)(rtl:-scale-x-100|rtl:rotate-180|ltr:rotate-180)(\\s|$)/";
const L4 = [
  {
    selector: `JSXOpeningElement[name.name=${DIRECTIONAL_ICONS}]:not(:has(JSXAttribute[name.name="className"] :matches(Literal[value=${MIRRORED}], TemplateElement[value.raw=${MIRRORED}])))`,
    message: "L4: an icon that points somewhere (chevron, arrow, undo, log in / out) must mirror in RTL: add rtl:-scale-x-100 (or rtl:rotate-180 / ltr:rotate-180) to its className.",
  },
];

const L5_MESSAGE = "L5: numbers and dates only through src/lib/admin/format.ts and src/lib/money.ts (Latin digits in both languages, D-13).";
const L5 = [
  { selector: "CallExpression[callee.property.name=/^(toLocaleString|toLocaleDateString|toLocaleTimeString)$/]", message: L5_MESSAGE },
  { selector: "NewExpression[callee.object.name='Intl'][callee.property.name=/^(NumberFormat|DateTimeFormat)$/]", message: L5_MESSAGE },
  { selector: "CallExpression[callee.object.name='Intl'][callee.property.name=/^(NumberFormat|DateTimeFormat)$/]", message: L5_MESSAGE },
];

const APP_SOURCE = ["src/**/*.{ts,tsx}"];
const NOT_APP_SOURCE = ["**/*.test.{ts,tsx}", "src/test/**"];
// The helpers every number and date goes through.
const FORMAT_HELPERS = ["src/lib/admin/format.ts", "src/lib/money.ts"];

const restrict = (...lists) => ["error", ...lists.flat()];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  eslintComments.recommended,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "test-results/**",
    // Made-up sources the key scanner's own test reads (src/messages/keyUsageScan.test.ts).
    "src/test/fixtures/**",
  ]),
  {
    // L8: no disable without its rule and its reason; an unused one is an error.
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@eslint-community/eslint-comments/require-description": "error",
      "@eslint-community/eslint-comments/no-unlimited-disable": "error",
      "@eslint-community/eslint-comments/disable-enable-pair": "error",
    },
  },
  {
    // L7: jsx-a11y's recommended set as errors (the plugin is registered by eslint-config-next already).
    files: ["**/*.{ts,tsx}"],
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // A label that wraps its control and names it in nested spans (title and hint) is deeper than the default 2.
      "jsx-a11y/label-has-associated-control": ["error", { assert: "either", depth: 5 }],
      // A tab panel is focusable when it holds nothing focusable (the tabs pattern); nothing else is.
      "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: [], roles: ["tabpanel"], allowExpressionValues: true }],
    },
  },
  {
    // The sign-in pages ask for one thing each: the field gets the focus.
    files: ["src/app/admin/(auth)/**/*.tsx"],
    rules: { "jsx-a11y/no-autofocus": "off" },
  },
  {
    files: APP_SOURCE,
    ignores: NOT_APP_SOURCE,
    rules: { "no-restricted-syntax": restrict(L1, L2, L3, L4, L5) },
  },
  {
    files: FORMAT_HELPERS,
    ignores: NOT_APP_SOURCE,
    rules: { "no-restricted-syntax": restrict(L1, L2, L3, L4) },
  },
]);

export default eslintConfig;
