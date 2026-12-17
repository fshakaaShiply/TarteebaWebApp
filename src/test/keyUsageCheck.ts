import { argumentNames, icuArguments, messageAt } from "@/test/icu";
import type { MessageUse } from "@/test/keyUsage";

/*
 * The checks of src/messages/keyUsage.test.ts (P6-U05), on a list of uses from the scanner: kept apart so a test can
 * feed them wrong examples. A "context" holds the two message trees and the registry of run-time keys.
 */

export interface DynamicKey {
  reason: string;
  keys?: readonly string[];
  byNamespace?: Readonly<Record<string, readonly string[]>>;
  group?: string;
  values?: readonly string[];
  schema?: string;
}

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
const isGroup = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);

export const entryKey = (u: MessageUse) => `${u.file}::${u.callee}(${u.keyText})`;
export const translatorKey = (u: MessageUse) => `${u.file}::${u.callee.replace(/\.(rich|markup|raw|has)$/, "")}`;


export function checkKeyUsage(uses: readonly MessageUse[], ctx: Context): Outcome {
  const LOCALES = ctx.locales;
  const DYNAMIC_KEYS = ctx.dynamic;
  const TRANSLATOR_NAMESPACES = ctx.translators;
  const scan = { uses, schemaEnum: ctx.schemaEnum };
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

  function expandDynamic(entry: DynamicKey, namespaces: readonly string[]): { paths: string[]; broken: string[] } {
    const paths: string[] = [];
    const broken: string[] = [];
    const check = (relative: string, raw = false) => {
      // Found under at least one of the call's namespaces (a helper may be handed several).
      const errors = namespaces.map((ns) => existsInBoth(join2(ns, relative), raw));
      const ok = namespaces.findIndex((_, i) => errors[i] === null);
      if (ok === -1) broken.push(`${relative}: ${errors[0]}`);
      else paths.push(join2(namespaces[ok], relative));
    };
    for (const key of entry.keys ?? []) check(key);
    for (const ns of namespaces) for (const key of entry.byNamespace?.[ns] ?? []) {
      const error = existsInBoth(join2(ns, key), false);
      if (error) broken.push(`${key}: ${error}`);
      else paths.push(join2(ns, key));
    }
    if (entry.group !== undefined) {
      const values = entry.values ?? (entry.schema ? scan.schemaEnum(entry.schema) : null);
      if (entry.schema && !values) broken.push(`schema ${entry.schema} is not an enum of strings`);
      if (values) for (const v of values) check(entry.group ? `${entry.group}.${v}` : v);
      else {
        const found = namespaces.filter((ns) => Object.values(LOCALES).every((m) => isGroup(messageAt(m, join2(ns, entry.group!))) && Object.keys(messageAt(m, join2(ns, entry.group!)) as object).length > 0));
        if (found.length === 0) broken.push(`group ${entry.group || "(namespace)"} is missing or empty in a language`);
        else for (const ns of found) paths.push(join2(ns, entry.group!) + ".*");
      }
    }
    return { paths, broken };
  }

  for (const use of scan.uses) {
    const where = `${use.file}:${use.line} ${use.callee}(${use.keyText})`;
    if (use.optional) continue;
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
    let paths: string[] = [];
    let args: string[][] | null = null;
    const entry = DYNAMIC_KEYS[entryKey(use)];
    // What the type says: the key, or every member of a union of literals, under every namespace.
    const typed: string[] = [];
    const typeProblems: string[] = [];
    for (const key of use.keys ?? []) {
      for (const ns of namespaces) {
        const path = join2(ns, key);
        const error = existsInBoth(path, use.method === "raw");
        if (error) typeProblems.push(`${where}: ${error}`);
        else typed.push(path);
      }
    }
    if (use.keys && !entry) {
      // A lookup guarded by t.has(key) shows its fallback for a key without words: the union may be wider than the words.
      if (!use.guarded) problems.push(...typeProblems);
      paths = typed;
      args = paths.map((p) => [...new Set(Object.values(LOCALES).flatMap((m) => (typeof messageAt(m, p) === "string" ? argumentNames(icuArguments(messageAt(m, p) as string)) : [])))]);
    } else if (!entry) {
      if (!use.guarded) problems.push(`${where}: a key built at run time; list ${JSON.stringify(entryKey(use))} in dynamic-keys.ts`);
    } else {
      usedEntries.add(entryKey(use));
      // An entry for a call the type already settles is stale: it would hide a real gap later.
      if (use.keys && typeProblems.length === 0) problems.push(`${where}: its keys are all known to the type checker; remove the entry from dynamic-keys.ts`);
      const expanded = expandDynamic(entry, namespaces);
      for (const b of expanded.broken) problems.push(`${where}: dynamic key ${b}`);
      paths = expanded.paths;
    }
    paths.forEach((p) => usedKeys.add(p));
    // The arguments the messages use must be passed (a call with a variable or spread as values is not checked).
    if (args && use.method !== "raw") {
      args.forEach((needed, i) => {
        if (needed.length === 0) return;
        if (use.noValues) problems.push(`${where}: ${paths[i]} needs ${needed.join(", ")} and the call passes nothing`);
        else if (use.passed) {
          const missing = needed.filter((n) => !use.passed!.includes(n));
          if (missing.length) problems.push(`${where}: ${paths[i]} needs ${missing.join(", ")}`);
        }
      });
    }
  }


  return { problems, usedEntries, usedTranslators, usedKeys };
}
