import type { AuditValueData } from "./types";

/**
 * The API's own words for the items of a list value, by stored item. `added` and `removed` of a list change arrive as
 * stored codes, while the value they belong to carries the same items labelled in its `text`, joined with the language's
 * list separator. The two are matched only when the text splits into exactly as many parts as there are items, which
 * fails as soon as a label holds the separator itself: the caller then shows the codes.
 */
export function listItemLabels(value: AuditValueData | null, separator: string): ReadonlyMap<string, string> {
  if (value === null || value.format !== "list" || value.text === null || !Array.isArray(value.raw)) return new Map();
  const parts = value.text.split(separator);
  return parts.length === value.raw.length ? new Map(value.raw.map((item, i) => [String(item), parts[i]])) : new Map();
}

/** A formatted amount around its negative number ("-50.00 د.إ"), or null when it has none: the sign must stay before it. */
export function negativeAmount(text: string): { before: string; number: string; after: string } | null {
  const match = /-\d[\d,.]*/.exec(text);
  return match ? { before: text.slice(0, match.index), number: match[0], after: text.slice(match.index + match[0].length) } : null;
}
