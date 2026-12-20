import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import type { Role } from "@/lib/admin/types";
import { customRole, permissions, role, roles } from "@/test/usersFixtures";
import { renderWithProviders } from "@/test/render";
import { RolesPanel } from "./RolesPanel";

const api = vi.hoisted(() => ({
  fetchRoles: vi.fn(),
  fetchPermissions: vi.fn(),
  createRole: vi.fn(),
  updateRole: vi.fn(),
  deleteRole: vi.fn(),
  setRolePermissions: vi.fn(),
}));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

const MANAGER = ["users.manage"];
const PASSWORD = "Correct-horse-9";
const apiError = (status: number, code: string, details: Record<string, unknown> = {}) => new AdminApiError(status, { code, message: code, details });
/** The roles as the API answers them once `saved` was stored. */
const rolesWith = (saved: Role) => (roles.some((r) => r.name === saved.name) ? roles.map((r) => (r.name === saved.name ? saved : r)) : [...roles, saved]);
/** The answer of a save of "Night shift", which every later read of the roles repeats (the API raises the version). */
function nightShiftBecomes(overrides: Partial<Role>): Role {
  const saved = { ...customRole, version: 5, ...overrides };
  api.fetchRoles.mockResolvedValue(rolesWith(saved));
  return saved;
}
const confirmPermissions = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "Save permissions" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save permissions" }));
};
const reenter = async (user: ReturnType<typeof userEvent.setup>) => {
  const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to change the role Night shift/ });
  await user.type(within(dialog).getByLabelText(/Your current password/), PASSWORD);
  await user.type(within(dialog).getByLabelText(/Verification code/), "246810");
  await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
};
const NOW_REQUIRED = "People with the role Night shift will be asked to turn on two-step verification at their next action.";
const openRole = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchRoles.mockResolvedValue(roles);
  api.fetchPermissions.mockResolvedValue(permissions);
});

describe("the roles tab", () => {
  it("shows the matrix with the API's labels and one edit button per role", async () => {
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    expect(await screen.findByRole("columnheader", { name: /Night shift/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /System administrator/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit the role Night shift" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View the role System administrator" })).toBeInTheDocument();
  });

  it("reads right to left in Arabic with Latin digits in the counts", async () => {
    api.fetchRoles.mockResolvedValue([role({ users_count: 12, active_users_count: 11 })]);
    renderWithProviders(<RolesPanel />, { permissions: MANAGER, locale: "ar" });
    expect(await screen.findByText("12 مستخدمًا")).toBeInTheDocument();
  });

  it("shows an error with a retry, and the denied state when the API refuses the roles", async () => {
    api.fetchRoles.mockRejectedValueOnce(apiError(500, "SERVER_ERROR"));
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "New role" })).toBeInTheDocument();
    unmount();
    api.fetchRoles.mockRejectedValue(apiError(403, "FORBIDDEN"));
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New role" })).toBeNull();
  });

  it("names the group of every permission in Arabic, never its code", async () => {
    const group = (name: string, label: string) => ({ name, group: name.split(".")[0], label, reserved_for: [], sensitive: false });
    api.fetchPermissions.mockResolvedValue([group("waitlist.manage", "إدارة قائمة الانتظار"), group("attendance.manage", "تسجيل الحضور")]);
    renderWithProviders(<RolesPanel />, { permissions: MANAGER, locale: "ar" });
    expect(await screen.findByRole("rowheader", { name: /تسجيل الحضور/ })).toBeInTheDocument();
    expect(screen.getByText("قائمة الانتظار")).toBeInTheDocument();
    expect(screen.getByText("الحضور")).toBeInTheDocument();
    expect(screen.queryByText("waitlist")).toBeNull();
    expect(screen.queryByText("attendance")).toBeNull();
  });

  it.each([
    [0, 0, "لا يحمله أحد"],
    [1, 1, "شخص واحد (نشط)"],
    [1, 0, "شخص واحد (غير نشط)"],
    [2, 1, "شخصان، النشط منهما: 1"],
    [3, 2, "3 أشخاص، النشط منهم: 2"],
    [12, 11, "12 شخصًا، النشط منهم: 11"],
  ])("says in correct Arabic that %i people hold a role, %i of them active", async (users_count, active_users_count, text) => {
    const user = userEvent.setup();
    api.fetchRoles.mockResolvedValue([{ ...customRole, label: "المناوبة الليلية", users_count, active_users_count }]);
    renderWithProviders(<RolesPanel />, { permissions: MANAGER, locale: "ar" });
    await openRole(user, "تعديل الدور المناوبة الليلية");
    expect(within(await screen.findByRole("dialog")).getByText(text)).toBeInTheDocument();
  });
});

describe("the role editor", () => {
  it("locks reserved permissions with the reason and leaves an immutable role read-only", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "View the role System administrator");
    expect(await screen.findByText("This role is fixed. Its permissions can't be changed.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Create refunds/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save permissions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete this role" })).toBeNull();
  });

  it("shows a reserved permission locked with the role it is reserved for, on a role that can be edited", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Human resources");
    const reserved = await screen.findByRole("checkbox", { name: /Manage users/ });
    expect(reserved).toBeDisabled();
    expect(screen.getAllByText("Only for System administrator").length).toBeGreaterThan(0);
    expect(screen.getByRole("checkbox", { name: /View bookings/ })).toBeEnabled();
    // A built-in role keeps its name and cannot be deleted.
    expect(screen.queryByRole("button", { name: "Delete this role" })).toBeNull();
    expect(screen.queryByLabelText("Name in English")).toBeNull();
  });

  it("confirms with what is added and removed and how many people it touches, then saves", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockResolvedValue({ role: { ...customRole, permissions: ["workers.view"], version: 5 }, twoFactorNowRequired: false });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View cleaners/ }));
    await user.click(screen.getByRole("checkbox", { name: /View bookings/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Add: View cleaners")).toBeInTheDocument();
    expect(within(dialog).getByText("Remove: View bookings")).toBeInTheDocument();
    expect(within(dialog).getByText(/This touches 3 people/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenCalledWith("custom_night_shift", ["workers.view"], 4, null));
  });

  it("warns, without blocking, when a role other than the administrator's gains a sensitive permission", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Sensitive permission")).toBeInTheDocument();
    expect(within(dialog).getByText(/This role gains Create refunds/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save permissions" })).toBeEnabled();
  });

  it("asks for the password before it sends a sensitive permission, and keeps the notice of P6-X34 until it is dismissed", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await confirmPermissions(user);
    await screen.findByRole("alertdialog", { name: /Confirm it is you to change the role Night shift/ });
    expect(api.setRolePermissions).not.toHaveBeenCalled();
    const saved = nightShiftBecomes({ permissions: ["bookings.view", "refunds.create"], requires_two_factor: true });
    api.setRolePermissions.mockResolvedValue({ role: saved, twoFactorNowRequired: true });
    await reenter(user);
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenCalledTimes(1));
    expect(api.setRolePermissions).toHaveBeenCalledWith("custom_night_shift", ["bookings.view", "refunds.create"], 4, { current_password: PASSWORD, two_factor_code: "246810" });
    // The roles are read again, with the new version: the notice outlives that, and the editor being closed.
    await waitFor(() => expect(api.fetchRoles).toHaveBeenCalledTimes(2));
    const editor = await screen.findByRole("dialog", { name: "Night shift" });
    await waitFor(() => expect(within(editor).getByText("Requires two-factor")).toBeInTheDocument());
    expect(within(editor).getByText(NOW_REQUIRED)).toBeInTheDocument();
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(NOW_REQUIRED)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(NOW_REQUIRED)).toBeNull();
  });

  it("takes the notice away when a later save means that the role no longer needs two-factor", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await confirmPermissions(user);
    const needs = nightShiftBecomes({ permissions: ["bookings.view", "refunds.create"], requires_two_factor: true });
    api.setRolePermissions.mockResolvedValueOnce({ role: needs, twoFactorNowRequired: true });
    await reenter(user);
    await screen.findByText(NOW_REQUIRED);
    await user.click(screen.getByRole("checkbox", { name: /Create refunds/ }));
    const freed = nightShiftBecomes({ version: 6 });
    api.setRolePermissions.mockResolvedValueOnce({ role: freed, twoFactorNowRequired: false });
    await confirmPermissions(user);
    // Taking a permission away never asks for the password, and goes out with the version of the save before.
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenLastCalledWith("custom_night_shift", ["bookings.view"], 5, null));
    await waitFor(() => expect(screen.queryByText(NOW_REQUIRED)).toBeNull());
  });

  it("gives focus back to Save permissions when the password dialog after the confirm is cancelled", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await confirmPermissions(user);
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you/ });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save permissions" })).toHaveFocus());
    expect(screen.getByRole("checkbox", { name: /Create refunds/ })).toBeChecked();
  });

  it("keeps ticked permissions when the names are saved, and typed names when the permissions are", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View cleaners/ }));
    const english = screen.getByLabelText(/Name in English/);
    await user.clear(english);
    await user.type(english, "Late shift");
    const renamed = nightShiftBecomes({ label: "Late shift", labels: { ar: "المناوبة الليلية", en: "Late shift" } });
    api.updateRole.mockResolvedValue(renamed);
    await user.click(screen.getByRole("button", { name: "Save names" }));
    expect(await screen.findByText("Names saved.")).toBeInTheDocument();
    await screen.findByRole("dialog", { name: "Late shift" });
    expect(screen.getByRole("checkbox", { name: /View cleaners/ })).toBeChecked();

    // The other way round: a description typed before the permissions go out is still there after it.
    await user.type(screen.getByLabelText(/Description in Arabic/), "بعد الثامنة مساءً");
    const widened = nightShiftBecomes({ ...renamed, permissions: ["bookings.view", "workers.view"], version: 6 });
    api.setRolePermissions.mockResolvedValue({ role: widened, twoFactorNowRequired: false });
    await confirmPermissions(user);
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenCalledWith("custom_night_shift", ["bookings.view", "workers.view"], 5, null));
    expect(await screen.findByText("Permissions saved.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save permissions" })).toBeDisabled());
    expect(screen.getByLabelText(/Description in Arabic/)).toHaveValue("بعد الثامنة مساءً");
    expect(screen.getByLabelText(/Name in English/)).toHaveValue("Late shift");
    api.updateRole.mockClear();
    await user.click(screen.getByRole("button", { name: "Save names" }));
    await waitFor(() =>
      expect(api.updateRole).toHaveBeenCalledWith("custom_night_shift", expect.objectContaining({ description: { ar: "بعد الثامنة مساءً", en: "Answers the phone after 20:00" } }), 6),
    );
  });

  it("asks for the re-entry when the API answers TWO_FACTOR_REQUIRED, and sends the same permissions again with it", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockRejectedValueOnce(apiError(422, "TWO_FACTOR_REQUIRED"));
    api.setRolePermissions.mockResolvedValueOnce({ role: { ...customRole, permissions: ["bookings.view", "payments.view"], version: 5 }, twoFactorNowRequired: false });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View payments/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save permissions" }));
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to change the role Night shift/ });
    await user.type(within(dialog).getByLabelText(/Your current password/), PASSWORD);
    await user.type(within(dialog).getByLabelText(/Verification code/), "246810");
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenCalledTimes(2));
    expect(api.setRolePermissions.mock.calls[1]).toEqual(["custom_night_shift", ["bookings.view", "payments.view"], 4, { current_password: PASSWORD, two_factor_code: "246810" }]);
  });

  it("on a stale version says nothing was saved, and the reload shows the current role and says the draft was dropped", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View cleaners/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("This role was changed")).toBeInTheDocument();
    expect(screen.getByText(/nothing was saved/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /View cleaners/ })).toBeChecked();
    api.fetchRoles.mockResolvedValue(roles.map((r) => (r.name === customRole.name ? { ...r, permissions: ["bookings.view", "payments.view"], version: 5 } : r)));
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("The latest version is loaded. Your unsaved change was dropped.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /View payments/ })).toBeChecked());
    expect(screen.getByRole("checkbox", { name: /View cleaners/ })).not.toBeChecked();
  });

  it("keeps the draft and says why when the reload after a stale version fails", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View cleaners/ }));
    await confirmPermissions(user);
    await screen.findByText("This role was changed");
    api.fetchRoles.mockRejectedValue(AdminApiError.network());
    const editor = screen.getByRole("dialog", { name: "Night shift" });
    await user.click(within(editor).getByRole("button", { name: "Reload" }));
    expect(await within(editor).findByText(/couldn't reach the server/)).toBeInTheDocument();
    expect(screen.queryByText(/The latest version is loaded/)).toBeNull();
    expect(within(editor).getByText("This role was changed")).toBeInTheDocument();
    expect(within(editor).getByRole("checkbox", { name: /View cleaners/ })).toBeChecked();
    expect(within(editor).getByRole("button", { name: "Save permissions" })).toBeEnabled();
    // Back online, the same button loads it.
    nightShiftBecomes({ permissions: ["bookings.view", "payments.view"] });
    await user.click(within(editor).getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("The latest version is loaded. Your unsaved change was dropped.")).toBeInTheDocument();
    await waitFor(() => expect(within(editor).getByRole("checkbox", { name: /View payments/ })).toBeChecked());
  });

  it("stays open with what was saved when only the re-read of the roles fails, and offers it again on the tab", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockResolvedValue({ role: { ...customRole, permissions: ["bookings.view", "workers.view"], version: 5 }, twoFactorNowRequired: false });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /View cleaners/ }));
    api.fetchRoles.mockRejectedValue(AdminApiError.network());
    await confirmPermissions(user);
    await waitFor(() => expect(api.fetchRoles).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("The roles couldn't be refreshed. What you see may be out of date.")).toBeInTheDocument();
    const editor = screen.getByRole("dialog", { name: "Night shift" });
    expect(within(editor).getByRole("checkbox", { name: /View cleaners/ })).toBeChecked();
    expect(within(editor).getByRole("button", { name: "Save permissions" })).toBeDisabled();
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    nightShiftBecomes({ permissions: ["bookings.view", "workers.view"] });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/couldn't be refreshed/)).toBeNull());
  });

  it("renames a custom role with the loaded version", async () => {
    const user = userEvent.setup();
    api.updateRole.mockResolvedValue({ ...customRole, version: 5 });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    const en = await screen.findByLabelText(/Name in English/);
    await user.clear(en);
    await user.type(en, "Late shift");
    await user.click(screen.getByRole("button", { name: "Save names" }));
    await waitFor(() =>
      expect(api.updateRole).toHaveBeenCalledWith(
        "custom_night_shift",
        { labels: { ar: "المناوبة الليلية", en: "Late shift" }, description: { ar: null, en: "Answers the phone after 20:00" } },
        4,
      ),
    );
  });

  it("deletes a custom role, and puts the 409 details of a role in use into a sentence", async () => {
    const user = userEvent.setup();
    api.deleteRole.mockRejectedValueOnce(apiError(409, "ROLE_IN_USE", { users_count: 3, settings: ["auth.two_factor_required_roles"] }));
    api.deleteRole.mockResolvedValueOnce(undefined);
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("button", { name: "Delete this role" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/3 people hold this role/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete the role" }));
    expect(await within(dialog).findByText(/3 people hold this role, and a setting still names it/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete the role" }));
    await waitFor(() => expect(api.deleteRole).toHaveBeenCalledTimes(2));
    expect(api.deleteRole).toHaveBeenLastCalledWith("custom_night_shift", 4);
  });

  it("deletes the version it read again after a stale 409, without speaking of a draft", async () => {
    const user = userEvent.setup();
    api.deleteRole.mockRejectedValueOnce(apiError(409, "STALE_VERSION", { current_version: 5 }));
    api.deleteRole.mockResolvedValueOnce(undefined);
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("button", { name: "Delete this role" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete the role" }));
    expect(await within(dialog).findByText("This role was changed")).toBeInTheDocument();
    expect(within(dialog).getByText(/it was not deleted/)).toBeInTheDocument();
    nightShiftBecomes({ users_count: 0, active_users_count: 0 });
    await user.click(within(dialog).getByRole("button", { name: "Reload" }));
    expect(await within(dialog).findByText("The latest version is loaded. Check it, then confirm again.")).toBeInTheDocument();
    expect(within(dialog).queryByText("This role was changed")).toBeNull();
    expect(screen.queryByText(/Your unsaved change was dropped/)).toBeNull();
    api.fetchRoles.mockResolvedValue(roles.filter((r) => r.name !== customRole.name));
    await user.click(within(dialog).getByRole("button", { name: "Delete the role" }));
    await waitFor(() => expect(api.deleteRole).toHaveBeenLastCalledWith("custom_night_shift", 5));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: /Night shift/ })).toBeNull());
  });

  it("says custom roles get no staff alerts", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    expect(await screen.findByText("This role does not receive staff alerts.")).toBeInTheDocument();
  });
});

describe("a new role", () => {
  const weekend = { ...customRole, name: "custom_weekend", label: "Weekend", users_count: 0, active_users_count: 0, version: 1 };

  it("offers to copy only roles the API can copy: not one that holds a reserved permission", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    const options = within(await screen.findByLabelText(/Start from a role/)).getAllByRole("option");
    expect(options.map((o) => (o as HTMLOptionElement).value)).toEqual(["", "hr", "accountant", "custom_night_shift"]);
  });

  it("says that the people with a new role need two-factor when the API says so", async () => {
    const user = userEvent.setup();
    const created = { ...weekend, permissions: ["refunds.create", "payments.view"], requires_two_factor: true };
    api.createRole.mockResolvedValue({ role: created, twoFactorNowRequired: true });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    await user.type(await screen.findByLabelText(/Name in Arabic/), "المناوبة الأسبوعية");
    await user.type(screen.getByLabelText(/Name in English/), "Weekend");
    await user.selectOptions(screen.getByLabelText(/Start from a role/), "accountant");
    api.fetchRoles.mockResolvedValue(rolesWith(created));
    await user.click(screen.getByRole("button", { name: "Create the role" }));
    const editor = await screen.findByRole("dialog", { name: "Weekend" });
    expect(within(editor).getByText("People with the role Weekend will be asked to turn on two-step verification at their next action.")).toBeInTheDocument();
  });

  it("creates a role from both names and a role to copy, then opens its editor", async () => {
    const user = userEvent.setup();
    api.createRole.mockResolvedValue({ role: weekend, twoFactorNowRequired: false });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    await user.type(await screen.findByLabelText(/Name in Arabic/), "المناوبة الأسبوعية");
    await user.type(screen.getByLabelText(/Name in English/), "Weekend");
    await user.selectOptions(screen.getByLabelText(/Start from a role/), "hr");
    api.fetchRoles.mockResolvedValue(rolesWith(weekend));
    await user.click(screen.getByRole("button", { name: "Create the role" }));
    await waitFor(() =>
      expect(api.createRole).toHaveBeenCalledWith({ labels: { ar: "المناوبة الأسبوعية", en: "Weekend" }, description: { ar: null, en: null }, copy_from: "hr" }),
    );
    expect(await screen.findByRole("dialog", { name: "Weekend" })).toBeInTheDocument();
    expect(screen.getByText("The role Weekend was created.")).toBeInTheDocument();
  });

  it("starts empty without a role to copy and shows a taken name on its field", async () => {
    const user = userEvent.setup();
    api.createRole.mockRejectedValue(new AdminApiError(422, { code: "VALIDATION_FAILED", message: "x", details: { fields: { "labels.en": ["The English name is already used by another role."] } } }));
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    await user.type(await screen.findByLabelText(/Name in Arabic/), "المحاسب");
    await user.type(screen.getByLabelText(/Name in English/), "Accountant");
    await user.click(screen.getByRole("button", { name: "Create the role" }));
    expect(await screen.findByText("The English name is already used by another role.")).toBeInTheDocument();
    expect(api.createRole.mock.calls[0][0]).toMatchObject({ permissions: [] });
    expect(screen.getByLabelText(/Name in English/)).toHaveValue("Accountant");
  });

  it("words the limit of custom roles with its number", async () => {
    const user = userEvent.setup();
    api.createRole.mockRejectedValue(apiError(422, "ROLES_LIMIT_REACHED", { max: 30 }));
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    await user.type(await screen.findByLabelText(/Name in Arabic/), "المناوبة");
    await user.type(screen.getByLabelText(/Name in English/), "Shift");
    await user.click(screen.getByRole("button", { name: "Create the role" }));
    expect(await screen.findByText(/limit of 30 custom roles has been reached/)).toBeInTheDocument();
  });
});
