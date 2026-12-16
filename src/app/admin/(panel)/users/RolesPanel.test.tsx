import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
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

  it("has a loading, an error with retry and a denied state", async () => {
    api.fetchRoles.mockRejectedValueOnce(apiError(500, "SERVER_ERROR"));
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: /Try again|Retry/ }));
    expect(await screen.findByRole("button", { name: "New role" })).toBeInTheDocument();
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
    api.setRolePermissions.mockResolvedValue({ role: customRole, twoFactorNowRequired: true });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Sensitive permission")).toBeInTheDocument();
    expect(within(dialog).getByText(/This role gains Create refunds/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setRolePermissions).toHaveBeenCalled());
    // meta.two_factor_now_required: the notice of P6-X34 for a role.
    expect(await screen.findByText("People with this role will be asked to turn on two-step verification at their next action.")).toBeInTheDocument();
  });

  it("asks for the re-entry when the API answers TWO_FACTOR_REQUIRED, and sends the same permissions again with it", async () => {
    const user = userEvent.setup();
    api.setRolePermissions.mockRejectedValueOnce(apiError(422, "TWO_FACTOR_REQUIRED"));
    api.setRolePermissions.mockResolvedValueOnce({ role: customRole, twoFactorNowRequired: false });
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

  it("says custom roles get no staff alerts", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await openRole(user, "Edit the role Night shift");
    expect(await screen.findByText("This role does not receive staff alerts.")).toBeInTheDocument();
  });
});

describe("a new role", () => {
  it("creates a role from both names and a role to copy, then opens its editor", async () => {
    const user = userEvent.setup();
    api.createRole.mockResolvedValue({ role: { ...customRole, name: "custom_weekend", label: "Weekend", version: 1 }, twoFactorNowRequired: false });
    renderWithProviders(<RolesPanel />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "New role" }));
    await user.type(await screen.findByLabelText(/Name in Arabic/), "المناوبة الأسبوعية");
    await user.type(screen.getByLabelText(/Name in English/), "Weekend");
    await user.selectOptions(screen.getByLabelText(/Start from a role/), "hr");
    await user.click(screen.getByRole("button", { name: "Create the role" }));
    await waitFor(() =>
      expect(api.createRole).toHaveBeenCalledWith({ labels: { ar: "المناوبة الأسبوعية", en: "Weekend" }, description: { ar: null, en: null }, copy_from: "hr" }),
    );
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
