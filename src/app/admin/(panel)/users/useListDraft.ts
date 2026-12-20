import { useState } from "react";
import { diffNames } from "./permissionGroups";

/** Whether two lists hold the same names, in whatever order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
  const { added, removed } = diffNames(a, b);
  return added.length === 0 && removed.length === 0;
}

/**
 * A list of names ticked in one of several forms that edit one record under one version: a person's roles and extra
 * permissions, a role's permissions. Every save of any of them raises that version, so a form must not start over each
 * time it moves (the ticks of the others would be gone without a word). What a newer record does to this form:
 * - its own list is the same: the form takes the new version and keeps its ticks;
 * - its own list changed and nothing is ticked differently: the form shows the new list;
 * - its own list changed under a draft (someone else saved it): the draft and the version it was made on stay, so the save
 *   is refused (409) and the reload says that the draft is dropped. Nobody's change is overwritten silently.
 * The two react-hook-form forms (DetailsForm, NamesForm) follow the same three rules.
 */
export function useListDraft<T extends { version: number }>(record: T, listOf: (record: T) => readonly string[]) {
  const [base, setBase] = useState(record);
  const [draft, setDraft] = useState<readonly string[] | null>(null);

  const before = listOf(base);
  const selected = draft ?? before;
  const { added, removed } = diffNames(before, selected);
  const changed = added.length > 0 || removed.length > 0;

  if (base !== record && (!changed || sameNames(before, listOf(record)))) {
    setBase(record);
    if (!changed) setDraft(null);
  }

  return {
    selected,
    added,
    removed,
    changed,
    /** The version to send: the one this form's own list was read with, or a newer one that left the list as it was. */
    version: base.version,
    toggle: (name: string, on: boolean) =>
      setDraft((current) => {
        const list = current ?? before;
        return on ? [...list.filter((n) => n !== name), name] : list.filter((n) => n !== name);
      }),
    /** Drops the ticks: after a save, and after a reload that says so. */
    clear: () => setDraft(null),
  };
}
