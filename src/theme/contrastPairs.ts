import type { colors } from "./tokens";

// The colour pairs the web draws, and what each must reach (WCAG 2.2, P6-U09, design ux.md §3.4). contrast.test.ts computes
// every ratio from the generated tokens (tokens.ts, from docs/design/tokens.json) and scans the class strings of the source
// for a text colour and a background colour used together that is not declared here. Add the pair here when a screen
// needs a new one. The mobile app has the same list (its src/theme/contrastPairs.ts).

export type ColorToken = keyof typeof colors;

/**
 * text: 4.5:1 (1.4.3). large: 24 px, or 18.66 px bold, 3:1. ui: borders of inputs and controls, icons that carry meaning,
 * focus rings, 3:1 (1.4.11). decorative: hairlines and shapes that carry no meaning alone, no minimum.
 * A text-<colour> class on a bg-<colour> needs a `text` pair: a colour declared for borders or icons only is no text colour.
 */
export type ContrastUse = "text" | "large" | "ui" | "decorative";

export type ContrastPair = { fg: ColorToken; bg: ColorToken; use: ContrastUse; note?: string };

export const MINIMUM_RATIO: Record<ContrastUse, number> = { text: 4.5, large: 3, ui: 3, decorative: 0 };

const text = (fg: ColorToken, bg: ColorToken, note?: string): ContrastPair => ({ fg, bg, use: "text", note });
const ui = (fg: ColorToken, bg: ColorToken, note?: string): ContrastPair => ({ fg, bg, use: "ui", note });
const decorative = (fg: ColorToken, bg: ColorToken, note: string): ContrastPair => ({ fg, bg, use: "decorative", note });

export const CONTRAST_PAIRS: ContrastPair[] = [
  // Buttons (components/admin/Button.tsx): primary and danger carry white text, secondary and ghost carry petrol or ink text.
  text("surface", "petrol-700", "primary button, selected tab, the side bar's active item, the inverted wordmark"),
  text("surface", "petrol-800", "primary button on hover"),
  text("surface", "danger-700", "danger button"),
  text("petrol-700", "surface", "links, outline buttons"),
  text("petrol-700", "ivory-50", "links on the page"),
  text("petrol-700", "petrol-50", "selected rows, chips"),
  text("petrol-700", "sage-100", "tiles"),
  text("petrol-700", "neutral-100", "tab bars, hover"),
  text("danger-700", "surface", "field errors, danger text"),
  text("danger-700", "danger-50", "error notices and chips"),
  text("danger-700", "ivory-50", "errors on the page"),

  // Body text on every surface the screens use.
  text("ink-900", "ivory-50", "page"),
  text("ink-900", "surface", "cards, inputs, tables"),
  text("ink-900", "neutral-100", "tab bars, code blocks, hover rows"),
  text("ink-900", "petrol-50", "selected options"),
  text("ink-900", "apricot-100", "highlighted rows"),
  text("ink-900", "sage-100", "tiles"),
  text("ink-600", "ivory-50", "secondary text on the page"),
  text("ink-600", "surface", "secondary text on cards"),
  text("ink-600", "neutral-100", "neutral chips, hints on tinted rows"),
  text("ink-600", "petrol-50", "secondary text on selected options"),

  // Tones (components/admin/StatusBadge, Notice, Chip).
  text("success-700", "sage-100", "success badge and notice"),
  text("success-700", "surface", "success text on cards"),
  text("warning-700", "apricot-100", "warning badge and notice"),
  text("warning-700", "surface", "warning text on cards"),
  text("info-700", "info-50", "info badge and notice"),
  text("info-700", "surface", "info text on cards"),

  // The dark surfaces: the admin side bar and drawer, the sign-in panel, the customer pages' inverted wordmark (U11).
  text("petrol-50", "petrol-700", "side bar text, sign-in panel secondary text (was sage-300, 4.36:1)"),
  text("sage-300", "petrol-800", "the 'later' pill on the side bar; the footer of the customer pages"),
  text("petrol-50", "petrol-800", "the side bar's hover and the drawer's close button"),
  text("petrol-800", "petrol-50", "outline and ghost buttons on hover"),
  // The customer pages' footer and app banner (ink-900): the inverted wordmark's Latin name, the tagline and the small print.
  text("surface", "ink-900", "app store badges"),
  text("petrol-50", "ink-900", "footer links"),
  text("sage-300", "ink-900", "footer tagline and small print, the inverted wordmark, 'soon' on the app badge"),
  ui("petrol-50", "petrol-700", "focus ring on a dark surface ([data-surface=dark], globals.css)"),

  // Borders, rings and icons that carry meaning (1.4.11). line-strong is the border of every input and selectable card (U10).
  ui("line-strong", "surface", "input and card borders"),
  ui("line-strong", "ivory-50", "borders on the page"),
  ui("petrol-700", "surface", "focus ring, selected border, icons"),
  ui("petrol-700", "ivory-50", "focus ring and selected border on the page"),
  ui("danger-700", "surface", "error border"),
  ui("danger-700", "ivory-50", "error border on the page"),

  // Decorative: no minimum.
  decorative("line", "surface", "hairlines"),
  decorative("line", "ivory-50", "hairlines on the page"),
  decorative("sage-300", "petrol-700", "the brand mark's own tints; nothing is read on them"),
  decorative("apricot-400", "petrol-700", "the brand mark's dot"),
  decorative("apricot-400", "surface", "stars and dots; the value is also written"),
  decorative("apricot-400", "ivory-50", "stars on the page; the value is also written"),
];
