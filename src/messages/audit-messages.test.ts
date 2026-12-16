import { describe, expect, it } from "vitest";
import { AUDIT_ERROR_CODES } from "@/lib/admin/audit/errors";
import ar from "./ar.json";
import en from "./en.json";

function get(messages: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Record<string, unknown>)[p] : undefined), messages);
}

describe("audit log messages (A13, A6)", () => {
  it.each([["ar", ar], ["en", en]] as const)("word every change kind, export format, own error and sign-in reason (%s)", (_locale, messages) => {
    for (const kind of ["added", "removed", "changed", "unchanged"]) expect(get(messages, `admin.audit.drawer.kind.${kind}`), kind).toEqual(expect.any(String));
    for (const format of ["xlsx", "csv"]) expect(get(messages, `admin.audit.export.formats.${format}`), format).toEqual(expect.any(String));
    for (const code of AUDIT_ERROR_CODES) {
      expect(get(messages, `admin.audit.errors.${code}`), code).toEqual(expect.any(String));
      expect(get(messages, `admin.audit.errors.${code}_plain`), code).toEqual(expect.any(String));
    }
    expect(get(messages, "admin.login.sessionRevoked")).toEqual(expect.any(String));
  });

  it("holds Arabic in the Arabic file, and the same placeholders in both", () => {
    const flat = (o: unknown, prefix = ""): Record<string, string> =>
      Object.entries((o ?? {}) as Record<string, unknown>).reduce<Record<string, string>>((acc, [k, v]) => {
        if (typeof v === "string") acc[`${prefix}${k}`] = v;
        else Object.assign(acc, flat(v, `${prefix}${k}.`));
        return acc;
      }, {});
    const a = flat(get(ar, "admin.audit"));
    const e = flat(get(en, "admin.audit"));
    expect(Object.keys(a).sort()).toEqual(Object.keys(e).sort());
    const names = (s: string) => [...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(e)) {
      expect(names(a[key]), key).toEqual(names(e[key]));
      if (!/^(export\.formats\.)/.test(key)) expect(a[key], key).toMatch(/[؀-ۿ]/);
    }
  });
});
