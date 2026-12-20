import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRole,
  deleteRole,
  fetchStaffUsers,
  forceStaffPasswordReset,
  inviteStaffUser,
  resendStaffInvitation,
  resetStaffTwoFactor,
  setRolePermissions,
  setStaffUserPermissions,
  setStaffUserRoles,
  signOutStaffUser,
  suspendStaffUser,
  updateStaffUser,
} from "./endpoints";

// What each A13 call hands the typed client: where the re-entry goes (the body only) and what it never touches.
const calls = vi.hoisted(() => ({ list: [] as { method: string; path: string; options: Record<string, unknown> }[] }));
vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  const record = (method: string) =>
    vi.fn(async (path: string, options: Record<string, unknown> = {}) => {
      calls.list.push({ method, path, options });
      return { data: { data: { id: 1 }, meta: { two_factor_now_required: true, current_page: 1, per_page: 25, total: 0, last_page: 1 } }, response: new Response(null, { status: 200 }) };
    });
  return { ...actual, adminApi: { GET: record("GET"), POST: record("POST"), PUT: record("PUT"), PATCH: record("PATCH"), DELETE: record("DELETE") } };
});

const last = () => calls.list[calls.list.length - 1];
const RE = { current_password: "secret-pw", two_factor_code: "123456" };

beforeEach(() => {
  calls.list = [];
});

describe("A13 calls", () => {
  it("send the re-entry in the body of each save that can need it, and the version as If-Match", async () => {
    await setStaffUserRoles(7, ["hr"], 3, RE);
    expect(last()).toMatchObject({ method: "PUT", path: "/v1/admin/staff-users/{staffUser}/roles", options: { body: { roles: ["hr"], version: 3, ...RE }, headers: { "If-Match": "3" } } });
    await setStaffUserPermissions(7, ["refunds.create"], 3, RE);
    expect(last()).toMatchObject({ path: "/v1/admin/staff-users/{staffUser}/permissions", options: { body: { permissions: ["refunds.create"], version: 3, ...RE } } });
    await setRolePermissions("custom_x", ["bookings.view"], 4, RE);
    expect(last()).toMatchObject({ method: "PUT", path: "/v1/admin/roles/{name}/permissions", options: { body: { permissions: ["bookings.view"], version: 4, ...RE }, headers: { "If-Match": "4" } } });
    await updateStaffUser(7, { email: "a@b.test" }, 3, RE);
    expect(last()).toMatchObject({ method: "PATCH", options: { body: { email: "a@b.test", version: 3, ...RE } } });
    await inviteStaffUser({ name: "Layla", email: "l@b.test", locale: "ar", roles: ["accountant"] }, RE);
    expect(last()).toMatchObject({ method: "POST", path: "/v1/admin/staff-users", options: { body: { roles: ["accountant"], ...RE } } });
    await forceStaffPasswordReset(7, "Leaked", RE);
    expect(last()).toMatchObject({ path: "/v1/admin/staff-users/{staffUser}/password-reset", options: { body: { reason: "Leaked", ...RE } } });
    await resetStaffTwoFactor(7, "Lost phone", RE);
    expect(last()).toMatchObject({ path: "/v1/admin/staff-users/{staffUser}/two-factor/reset", options: { body: { reason: "Lost phone", ...RE } } });
  });

  it("send no re-entry field at all when there is none, and never one in the URL, the params or a header", async () => {
    await setStaffUserRoles(7, ["hr"], 3);
    expect(last().options.body).toEqual({ roles: ["hr"], version: 3 });
    for (const call of [
      () => setStaffUserRoles(7, ["hr"], 3, RE),
      () => setStaffUserPermissions(7, [], 3, RE),
      () => setRolePermissions("custom_x", [], 4, RE),
      () => updateStaffUser(7, { email: "a@b.test" }, 3, RE),
      () => inviteStaffUser({ name: "Layla", email: "l@b.test", locale: "ar", roles: ["accountant"] }, RE),
      () => forceStaffPasswordReset(7, "r", RE),
      () => resetStaffTwoFactor(7, "r", RE),
    ]) {
      await call();
      const rest = { ...last().options };
      delete rest.body;
      expect(JSON.stringify([last().path, rest])).not.toMatch(/secret-pw|123456/);
    }
  });

  it("read meta.two_factor_now_required of the saves that answer it", async () => {
    expect((await setStaffUserPermissions(7, [], 3)).twoFactorNowRequired).toBe(true);
    expect((await setRolePermissions("custom_x", [], 4)).twoFactorNowRequired).toBe(true);
    expect((await createRole({ labels: { ar: "مناوبة", en: "Shift" } })).twoFactorNowRequired).toBe(true);
    expect((await inviteStaffUser({ name: "L", email: "l@b.test", locale: "ar", roles: ["hr"] })).twoFactorNowRequired).toBe(true);
  });

  it("filter the list by the new statuses and the two-factor state", async () => {
    await fetchStaffUsers({ status: "invited", twoFactor: "setup_required", page: 2, perPage: 25 });
    expect(last()).toMatchObject({ method: "GET", path: "/v1/admin/staff-users", options: { params: { query: { status: "invited", two_factor: "setup_required", page: 2, per_page: 25 } } } });
  });

  it("send the other security actions and the role delete with their own shapes", async () => {
    await resendStaffInvitation(7);
    expect(last()).toMatchObject({ method: "POST", path: "/v1/admin/staff-users/{staffUser}/invitation" });
    await signOutStaffUser(7);
    expect(last()).toMatchObject({ path: "/v1/admin/staff-users/{staffUser}/sign-out", options: { body: { reason: null } } });
    await suspendStaffUser(7, "Left", 3);
    expect(last()).toMatchObject({ path: "/v1/admin/staff-users/{staffUser}/suspend", options: { body: { reason: "Left", version: 3 } } });
    await deleteRole("custom_x", 4);
    expect(last()).toMatchObject({ method: "DELETE", path: "/v1/admin/roles/{name}", options: { headers: { "If-Match": "4" } } });
  });
});
