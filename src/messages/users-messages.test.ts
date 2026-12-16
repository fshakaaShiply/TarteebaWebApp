import { describe, expect, it } from "vitest";
import type { Schemas } from "@/lib/admin/schemaTypes";
import ar from "@/messages/ar.json";
import en from "@/messages/en.json";

/** Walks a messages tree: [path, text] for every string. */
function strings(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

/** The part of a permission's name before the first dot, as the API groups them (`group` of GET /admin/permissions). */
type GroupOf<Name extends string> = Name extends `${infer Group}.${string}` ? Group : never;
type PermissionGroup = GroupOf<Schemas["SyncStaffUserPermissionsRequest"]["permissions"][number]>;
/** Every group of the schema's permission names: a new one does not typecheck until it is listed here, and then needs its words. */
const PERMISSION_GROUPS: Record<PermissionGroup, true> = {
  bookings: true,
  assignments: true,
  capacity: true,
  schedule: true,
  waitlist: true,
  workers: true,
  leave: true,
  attendance: true,
  incentives: true,
  fleet: true,
  trips: true,
  customers: true,
  subscriptions: true,
  payments: true,
  refunds: true,
  invoices: true,
  reconciliation: true,
  complaints: true,
  compensation: true,
  catalog: true,
  settings: true,
  reports: true,
  users: true,
  audit: true,
};

describe("A13 users and roles messages", () => {
  const users = (messages: typeof ar) => strings(messages.admin.users, "admin.users");

  it("have the same keys in Arabic and English", () => {
    expect(users(ar).map(([k]) => k).sort()).toEqual(users(en).map(([k]) => k).sort());
  });

  it("write digits 0-9 in Arabic too (D-13): no Arabic-Indic digit anywhere", () => {
    expect(users(ar).filter(([, text]) => /[٠-٩۰-۹]/.test(text))).toEqual([]);
  });

  it("word the empty recent-activity card with the number 30 in both languages", () => {
    expect(ar.admin.users.recent.empty).toBe("لا نشاط في آخر 30 يومًا");
    expect(en.admin.users.recent.empty).toBe("No activity in the last 30 days");
  });

  it("name every permission group in both languages, and no group the API does not have", () => {
    const groups = Object.keys(PERMISSION_GROUPS).sort();
    expect(Object.keys(ar.admin.users.permissionGroups).sort()).toEqual(groups);
    expect(Object.keys(en.admin.users.permissionGroups).sort()).toEqual(groups);
  });

  it("have a sentence for each re-entry answer", () => {
    for (const key of ["invalidPassword", "twoFactorRequired", "twoFactorInvalid", "accountLocked"] as const) {
      expect(ar.admin.errors[key].length).toBeGreaterThan(3);
      expect(en.admin.errors[key].length).toBeGreaterThan(3);
    }
  });
});
