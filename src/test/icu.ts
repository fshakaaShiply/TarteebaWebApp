import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";

/*
 * ICU message helpers for the message tests (P6-U07, P6-U05): what a message asks its caller to pass, by name and
 * kind. A name used in several ways (`{n}` and `{n, plural, ...}`) holds all its kinds.
 */

export type ArgKind = "argument" | "number" | "date" | "time" | "select" | "plural" | "ordinal" | "tag";

export type ArgMap = Map<string, Set<ArgKind>>;

function collect(elements: MessageFormatElement[], into: ArgMap) {
  const add = (name: string, kind: ArgKind) => into.set(name, (into.get(name) ?? new Set<ArgKind>()).add(kind));
  for (const el of elements) {
    switch (el.type) {
      case TYPE.argument:
        add(el.value, "argument");
        break;
      case TYPE.number:
        add(el.value, "number");
        break;
      case TYPE.date:
        add(el.value, "date");
        break;
      case TYPE.time:
        add(el.value, "time");
        break;
      case TYPE.select:
        add(el.value, "select");
        Object.values(el.options).forEach((o) => collect(o.value, into));
        break;
      case TYPE.plural:
        add(el.value, el.pluralType === "ordinal" ? "ordinal" : "plural");
        Object.values(el.options).forEach((o) => collect(o.value, into));
        break;
      case TYPE.tag:
        add(el.value, "tag");
        collect(el.children, into);
        break;
      default:
        break;
    }
  }
}

/** Parses a message (throws a SyntaxError for broken ICU, a missing `other`, an unclosed tag) and lists its arguments. */
export function icuArguments(message: string): ArgMap {
  const out: ArgMap = new Map();
  collect(parse(message), out);
  return out;
}

/**
 * What a caller has to pass, for comparing two messages: "name:class". A plain value, a number, a plural and a select
 * are all "value" (Arabic often words a count with a plural where English prints the number: that is grammar, the
 * caller passes the same thing); a date, a time and a tag (rich text) need another kind of value and stay apart.
 */
export const describeArguments = (args: ArgMap): string[] => {
  const classOf = (kind: ArgKind) => (kind === "date" || kind === "time" || kind === "tag" ? kind : "value");
  return [...args.entries()].flatMap(([name, kinds]) => [...new Set([...kinds].map(classOf))].map((c) => `${name}:${c}`)).sort();
};

/** The names only (what a call has to hold as properties). */
export const argumentNames = (args: ArgMap): string[] => [...args.keys()].sort();

/** Every message of a messages tree as [dotted key, text]; a non-string leaf is returned with its JSON text. */
export function flattenMessages(tree: unknown, prefix = ""): [string, string][] {
  if (tree && typeof tree === "object" && !Array.isArray(tree)) {
    return Object.entries(tree).flatMap(([k, v]) => flattenMessages(v, prefix ? `${prefix}.${k}` : k));
  }
  return [[prefix, typeof tree === "string" ? tree : JSON.stringify(tree)]];
}

/** The node at a dotted path (an object, a string, or undefined). */
export function messageAt(tree: unknown, path: string): unknown {
  if (path === "") return tree;
  return path.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Record<string, unknown>)[p] : undefined), tree);
}
