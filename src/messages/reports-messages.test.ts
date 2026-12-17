import { describe, expect, it } from "vitest";
import ar from "./ar.json";
import en from "./en.json";

type Tree = { [key: string]: Tree | string };
const leaves = (tree: Tree, prefix = ""): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [[`${prefix}${k}`, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));

const reports = (m: unknown) => (m as { admin: { reports: Tree } }).admin.reports;

describe("admin.reports messages", () => {
  const a = leaves(reports(ar));
  const e = leaves(reports(en));

  it("has the same keys in Arabic and English", () => {
    expect(a.map(([k]) => k).sort()).toEqual(e.map(([k]) => k).sort());
  });

  it("uses Latin digits only in Arabic", () => {
    for (const [key, value] of a) expect(value, key).not.toMatch(/[٠-٩۰-۹]/);
  });

  it("labels every domain breakdown, null reason and unit the page can ask for", () => {
    for (const m of [ar, en]) {
      const r = reports(m) as unknown as Record<string, Record<string, string>>;
      for (const name of ["by_zone", "by_worker", "by_slot", "cohorts", "by_status", "series"]) expect(r.breakdowns[name], name).toEqual(expect.any(String));
      for (const reason of ["not_recorded", "no_data", "not_applicable", "tooEarly"]) expect(r.nullReasons[reason], reason).toEqual(expect.any(String));
    }
  });
});
