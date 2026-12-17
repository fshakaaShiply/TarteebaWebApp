import { argumentNames, icuArguments, messageAt } from "@/test/icu";
import type { MessageUse } from "@/test/keyUsage";

/*
 * The checks of src/messages/keyUsage.test.ts (P6-U05), on a list of uses from the scanner: kept apart so a test can
 * feed them wrong examples. A "context" holds the two message trees and the registry of run-time keys.
 */

/** The keys a call can ask for, every one of them: `values`, or `schema` (an enum of the generated API types), under `group`. */
export type KeyList = {
  /** "" for the call's namespace itself. */
  group: string;
  /** Values a branch before the call words itself, with the figures they need: another call of the file must do so. */
  handledBefore?: readonly string[];
} & ({ values: readonly string[] } | { schema: string });

/** A registry entry: its keys, or the keys of each namespace when one line of text stands for calls under two. */
export type DynamicKey = { reason: string } & (KeyList | { byNamespace: Readonly<Record<string, KeyList>> });

export interface Context {
  locales: Record<string, unknown>;
  dynamic: Record<string, DynamicKey>;
  translators: Record<string, { namespaces: readonly string[]; reason: string }>;
  schemaEnum: (name: string) => string[] | null;
}

export interface Outcome {
  problems: string[];
  usedEntries: Set<string>;
  usedTranslators: Set<string>;
  usedKeys: Set<string>;
}

const join2 = (ns: string, key: string) => (ns && key ? `${ns}.${key}` : ns || key);
const isMessage = (v: unknown) => typeof v === "string";

export const entryKey = (u: MessageUse) => `${u.file}::${u.callee}(${u.keyText})`;
export const translatorKey = (u: MessageUse) => `${u.file}::${u.callee.replace(/\.(rich|markup|raw|has)$/, "")}`;

export function checkKeyUsage(uses: readonly MessageUse[], ctx: Context): Outcome {
  const LOCALES = ctx.locales;
  const DYNAMIC_KEYS = ctx.dynamic;
  const TRANSLATOR_NAMESPACES = ctx.translators;
  const usedTranslators = new Set<string>();
  const usedEntries = new Set<string>();
  const usedKeys = new Set<string>();
  const problems: string[] = [];
  const namespacesOf = (use: MessageUse): readonly string[] | null => use.namespaces ?? TRANSLATOR_NAMESPACES[translatorKey(use)]?.namespaces ?? null;

  /** True when `path` holds a message (or, with `raw`, a group) in both languages. */
  function existsInBoth(path: string, raw: boolean): string | null {
    for (const [language, messages] of Object.entries(LOCALES)) {
      const node = messageAt(messages, path);
      if (node === undefined) return `${language} lacks ${path}`;
      if (!raw && !isMessage(node)) return `${path} is a group in ${language}, not a message`;
    }
    return null;
  }

  /** The figures and tags the words at `path` need, in either language. */
  const argumentsOf = (path: string) =>
    [...new Set(Object.values(LOCALES).flatMap((m) => (typeof messageAt(m, path) === "string" ? argumentNames(icuArguments(messageAt(m, path) as string)) : [])))];

  /** What `use` lacks of the arguments the words at `path` need (a variable or a spread as values is not checked). */
  function missingArguments(use: MessageUse, path: string): string | null {
    const needed = use.method === "raw" ? [] : argumentsOf(path);
    if (needed.length === 0) return null;
    if (use.noValues) return `${path} needs ${needed.join(", ")} and the call passes nothing`;
    const missing = use.passed ? needed.filter((n) => !use.passed!.includes(n)) : [];
    return missing.length > 0 ? `${path} needs ${missing.join(", ")}` : null;
  }

  /** The keys an entry lists for a call: each in both languages, with what the call passes. */
  function checkListed(use: MessageUse, where: string, list: KeyList, namespaces: readonly string[]): void {
    const values = "schema" in list ? ctx.schemaEnum(list.schema) : list.values;
    if (!values?.length) problems.push(`${where}: ${"schema" in list ? `schema ${list.schema} is not an enum of strings` : `group ${list.group || "(namespace)"} lists no values`}`);
    const before = new Set(list.handledBefore);
    for (const value of values ?? []) {
      // Found under at least one of the call's namespaces (a helper may be handed several).
      const at = namespaces.map((ns) => join2(ns, join2(list.group, value)));
      const errors = at.map((path) => existsInBoth(path, false));
      const path = at[errors.indexOf(null)];
      if (path === undefined) {
        problems.push(`${where}: dynamic key ${errors[0]}`);
        before.delete(value);
        continue;
      }
      usedKeys.add(path);
      const missing = missingArguments(use, path);
      if (!before.delete(value)) {
        if (missing) problems.push(`${where}: ${missing}`);
        continue;
      }
      // The exception holds while another call of the file gives these words what they need, and this one could not.
      const worded = uses.some((other) => other.file === use.file && other.passed && other.keys?.some((key) => namespacesOf(other)?.some((ns) => join2(ns, key) === path)));
      if (!worded) problems.push(`${where}: handledBefore lists ${value}, and no other call of the file words it`);
      if (!missing) problems.push(`${where}: handledBefore lists ${value}, whose words need nothing this call does not pass`);
    }
    for (const value of before) problems.push(`${where}: handledBefore lists ${value}, which is not one of the values`);
  }

  for (const use of uses) {
    const where = `${use.file}:${use.line} ${use.callee}(${use.keyText})`;
    const namespaces = namespacesOf(use);
    if (use.namespaces === null && namespaces) usedTranslators.add(translatorKey(use));
    if (!namespaces) {
      // A probe through a function we cannot follow asks nothing of the messages.
      if (use.method !== "has") problems.push(`${where}: translator of unknown origin (register ${translatorKey(use)} in TRANSLATOR_NAMESPACES)`);
      continue;
    }
    if (use.method === "has") {
      // t.has(key) is a probe: a missing key is its answer. Only its namespace must exist.
      for (const ns of namespaces) if (ns && Object.values(LOCALES).some((m) => messageAt(m, ns) === undefined)) problems.push(`${where}: namespace ${ns} is missing`);
      continue;
    }
    const entry = DYNAMIC_KEYS[entryKey(use)];
    if (entry) usedEntries.add(entryKey(use));
    if (use.keys) {
      // The type says which: the key, or every member of a union of literals, under every namespace. An entry on top would
      // hide a real gap: where the union is wider than what the screen can show, the type is what to correct.
      if (entry) problems.push(`${where}: its keys are known to the type checker; remove the entry from dynamic-keys.ts and narrow the type if it is too wide`);
      for (const path of use.keys.flatMap((key) => namespaces.map((ns) => join2(ns, key)))) {
        const error = existsInBoth(path, use.method === "raw");
        if (error) {
          // A lookup guarded by t.has(key) shows its fallback for a key without words: the union may be wider than the words.
          if (!use.guarded) problems.push(`${where}: ${error}`);
          continue;
        }
        usedKeys.add(path);
        const missing = missingArguments(use, path);
        if (missing) problems.push(`${where}: ${missing}`);
      }
    } else if (entry && "byNamespace" in entry) {
      for (const ns of namespaces) {
        if (entry.byNamespace[ns]) checkListed(use, where, entry.byNamespace[ns], [ns]);
        else problems.push(`${where}: the entry lists no values for ${ns}`);
      }
    } else if (entry) {
      checkListed(use, where, entry, namespaces);
    } else if (!use.guarded) {
      problems.push(`${where}: a key built at run time; list ${JSON.stringify(entryKey(use))} in dynamic-keys.ts`);
    }
  }

  return { problems, usedEntries, usedTranslators, usedKeys };
}
