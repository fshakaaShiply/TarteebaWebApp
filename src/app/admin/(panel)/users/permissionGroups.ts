import type { Permission } from "@/lib/admin/types";

/** The permissions in the API's order, grouped by their `group` (the first appearance of a group fixes its place). */
export function groupPermissions(permissions: readonly Permission[]): [string, Permission[]][] {
  const map = new Map<string, Permission[]>();
  for (const p of permissions) {
    const list = map.get(p.group) ?? [];
    list.push(p);
    map.set(p.group, list);
  }
  return [...map.entries()];
}

/** What a list of names gains and loses: `after` against `before`, each A to Z. */
export function diffNames(before: readonly string[], after: readonly string[]): { added: string[]; removed: string[] } {
  return {
    added: after.filter((n) => !before.includes(n)).sort(),
    removed: before.filter((n) => !after.includes(n)).sort(),
  };
}
