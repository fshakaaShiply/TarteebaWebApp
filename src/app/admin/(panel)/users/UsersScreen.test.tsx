import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import { customerRow, page, settingRow } from "@/test/auditFixtures";
import { permissions, roles, staffUser } from "@/test/usersFixtures";
import { renderWithProviders } from "@/test/render";
import { UsersScreen } from "./UsersScreen";

const nav = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    push: vi.fn(),
    get: () => params,
    set(next: string) {
      params = new URLSearchParams(next);
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/admin/users",
    useSearchParams: () => useSyncExternalStore(nav.subscribe, nav.get, nav.get),
    useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  };
});

const api = vi.hoisted(() => ({
  fetchStaffUsers: vi.fn(),
  fetchStaffUser: vi.fn(),
  fetchRoles: vi.fn(),
  fetchPermissions: vi.fn(),
  inviteStaffUser: vi.fn(),
  suspendStaffUser: vi.fn(),
  fetchAuditLogs: vi.fn(),
  fetchAuditLog: vi.fn(),
}));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

const MANAGER = ["users.manage"];
const MANAGER_AUDITOR = ["users.manage", "audit.view"];
const PASSWORD = "Correct-horse-9";
const list = (users = [staffUser()]) => ({ data: users, meta: { current_page: 1, per_page: 25, total: users.length, last_page: 1 } });
const lastListQuery = () => api.fetchStaffUsers.mock.calls.at(-1)![0] as Record<string, unknown>;

beforeEach(() => {
  nav.set("");
  nav.push.mockReset();
  Object.values(api).forEach((fn) => fn.mockReset());
  vi.spyOn(window.history, "replaceState").mockImplementation((_s, _u, target) => nav.set(String(target ?? "").split("?")[1] ?? ""));
  api.fetchStaffUsers.mockResolvedValue(list());
  api.fetchRoles.mockResolvedValue(roles);
  api.fetchPermissions.mockResolvedValue(permissions);
  api.fetchAuditLogs.mockResolvedValue(page([settingRow, customerRow]));
});

describe("the users list", () => {
  it("shows the API's role labels, the two-factor state and 'Invitation pending' instead of a last sign-in", async () => {
    api.fetchStaffUsers.mockResolvedValue(
      list([
        staffUser(),
        staffUser({ id: 8, name: "Hiba", email: "hiba@tarteeba.test", roles: ["accountant", "hr"], role_labels: ["Accountant", "Human resources"], last_login_at: null, invitation_pending: true, two_factor_enabled: false, two_factor_required: true }),
      ]),
    );
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    const hiba = (await screen.findByText("Hiba")).closest("tr")!;
    expect(within(hiba).getByText("Accountant, Human resources")).toBeInTheDocument();
    expect(within(hiba).getAllByText("Invitation pending")).toHaveLength(2);
    expect(within(hiba).getByText("Required, not set up")).toBeInTheDocument();
    const dima = screen.getByText("Dima").closest("tr")!;
    expect(within(dima).getByText("Human resources")).toBeInTheDocument();
    expect(within(dima).getByText("On")).toBeInTheDocument();
  });

  it("sends the new filters: locked, invited and two-factor", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    await user.selectOptions(screen.getByLabelText("Status"), "locked");
    await waitFor(() => expect(lastListQuery()).toMatchObject({ status: "locked", page: 1 }));
    await user.selectOptions(screen.getByLabelText("Status"), "invited");
    await waitFor(() => expect(lastListQuery()).toMatchObject({ status: "invited" }));
    await user.selectOptions(screen.getByLabelText("Two-factor"), "setup_required");
    await waitFor(() => expect(lastListQuery()).toMatchObject({ status: "invited", twoFactor: "setup_required" }));
    await user.selectOptions(screen.getByLabelText("Role"), "accountant");
    await waitFor(() => expect(lastListQuery()).toMatchObject({ role: "accountant" }));
  });

  it("opens the drawer of ?user=<id>, fetching a person who is not on the page", async () => {
    nav.set("user=12");
    api.fetchStaffUser.mockResolvedValue(staffUser({ id: 12, name: "Noor" }));
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    expect(await screen.findByRole("dialog", { name: "Noor" })).toBeInTheDocument();
    expect(api.fetchStaffUser).toHaveBeenCalledWith(12);
  });

  it("ignores a malformed ?user= and puts the person in the URL when a drawer opens", async () => {
    const user = userEvent.setup();
    nav.set("user=abc");
    api.fetchStaffUser.mockResolvedValue(staffUser());
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await user.click(await screen.findByRole("button", { name: "Manage Dima" }));
    expect(await screen.findByRole("dialog", { name: "Dima" })).toBeInTheDocument();
    expect(nav.get().get("user")).toBe("7");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(nav.get().get("user")).toBeNull());
  });

  it("opens the roles tab from ?tab=roles", async () => {
    nav.set("tab=roles");
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    expect(await screen.findByRole("button", { name: "New role" })).toBeInTheDocument();
    expect(api.fetchStaffUsers).not.toHaveBeenCalled();
  });

  it.each(["", "tab=roles", "user=7"])("is denied without users.manage, and reads nothing (?%s)", async (params) => {
    nav.set(params);
    renderWithProviders(<UsersScreen />, { permissions: ["bookings.view", "audit.view"] });
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invite a user" })).toBeNull();
    for (const read of [api.fetchStaffUsers, api.fetchStaffUser, api.fetchRoles, api.fetchPermissions, api.fetchAuditLogs]) expect(read).not.toHaveBeenCalled();
  });
});

describe("the recent activity card", () => {
  it("reads the last ten entries of the last 30 days, only with audit.view", async () => {
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR });
    expect(await screen.findByRole("heading", { name: "Recent activity" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Details of Setting changed/ })).toBeInTheDocument();
    // Today in Dubai is 2026-10-23; 30 days including today start on the 24th of September.
    expect(api.fetchAuditLogs).toHaveBeenCalledWith({ page: 1, per_page: 10, from: "2026-09-24" });
    expect(screen.getByRole("link", { name: "Full log" })).toHaveAttribute("href", "/admin/audit");
  });

  it("is not there, and reads nothing, without audit.view", async () => {
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    expect(screen.queryByRole("heading", { name: "Recent activity" })).toBeNull();
    expect(api.fetchAuditLogs).not.toHaveBeenCalled();
  });

  it("searches by opening the full log with the text over the card's own 30 days, a reference over the whole log", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR });
    const box = await screen.findByLabelText("Search the log");
    await user.type(box, "Dima");
    await user.click(screen.getByRole("button", { name: "Search" }));
    // Without a period the API would look at the last 7 days only, and miss what the card itself lists.
    expect(nav.push).toHaveBeenLastCalledWith("/admin/audit?from=2026-09-24&q=Dima");
    await user.clear(box);
    await user.type(box, "TRB-2610-0042{Enter}");
    expect(nav.push).toHaveBeenLastCalledWith("/admin/audit?q=TRB-2610-0042");
  });

  it("reads the log again after a save, so that it shows what was just done", async () => {
    const user = userEvent.setup();
    api.fetchStaffUser.mockResolvedValue(staffUser());
    api.suspendStaffUser.mockResolvedValue(staffUser({ status: "suspended", version: 4, can: { suspend: false, activate: true } }));
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR });
    await user.click(await screen.findByRole("button", { name: "Manage Dima" }));
    await user.click(await screen.findByRole("button", { name: "Suspend" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Left the company");
    expect(api.fetchAuditLogs).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    await waitFor(() => expect(api.fetchAuditLogs).toHaveBeenCalledTimes(2));
  });

  it("says there is no activity, with Latin digits in Arabic too", async () => {
    api.fetchAuditLogs.mockResolvedValue(page([]));
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR, locale: "ar" });
    expect(await screen.findByText("لا نشاط في آخر 30 يومًا")).toBeInTheDocument();
    expect(screen.getByLabelText("بحث في السجل")).toHaveAttribute("placeholder", "المستخدم أو الإجراء أو المرجع");
  });

  it("shows an error with a retry", async () => {
    api.fetchAuditLogs.mockRejectedValueOnce(new AdminApiError(500, { code: "SERVER_ERROR", message: "x", details: {} }));
    api.fetchAuditLogs.mockResolvedValue(page([settingRow]));
    const user = userEvent.setup();
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR });
    await user.click(await screen.findByRole("button", { name: /Try again|Retry/ }));
    expect(await screen.findByRole("button", { name: /Details of Setting changed/ })).toBeInTheDocument();
  });
});

describe("inviting a person", () => {
  async function fillInvite(user: ReturnType<typeof userEvent.setup>, roleName: string) {
    await user.click(screen.getByRole("button", { name: "Invite a user" }));
    await user.type(await screen.findByLabelText(/Full name/), "Layla");
    await user.type(screen.getByLabelText(/Work email/), "layla@tarteeba.test");
    await user.click(await screen.findByRole("checkbox", { name: roleName }));
    await user.click(screen.getByRole("button", { name: "Send the invitation" }));
  }

  it("sends a plain role without asking for the password", async () => {
    const user = userEvent.setup();
    api.inviteStaffUser.mockResolvedValue({ user: staffUser({ email: "layla@tarteeba.test" }), twoFactorNowRequired: false });
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    await fillInvite(user, "Human resources");
    await waitFor(() => expect(api.inviteStaffUser).toHaveBeenCalledTimes(1));
    expect(api.inviteStaffUser.mock.calls[0][1]).toBeNull();
    expect(await screen.findByText("Invitation sent to layla@tarteeba.test.")).toBeInTheDocument();
  });

  it("reads the log again after an invitation", async () => {
    const user = userEvent.setup();
    api.inviteStaffUser.mockResolvedValue({ user: staffUser({ email: "layla@tarteeba.test" }), twoFactorNowRequired: false });
    renderWithProviders(<UsersScreen />, { permissions: MANAGER_AUDITOR });
    await screen.findByText("Dima");
    await waitFor(() => expect(api.fetchAuditLogs).toHaveBeenCalledTimes(1));
    await fillInvite(user, "Human resources");
    await waitFor(() => expect(api.fetchAuditLogs).toHaveBeenCalledTimes(2));
  });

  it("asks first for the system administrator role by its name, whatever its two-factor flag says", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    await fillInvite(user, "System administrator");
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to invite/ });
    expect(api.inviteStaffUser).not.toHaveBeenCalled();
    // Cancelled: back in the form, as typed, on the button that was pressed.
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send the invitation" })).toHaveFocus());
    expect(screen.getByLabelText(/Full name/)).toHaveValue("Layla");
  });

  it("asks first for a role the API says needs two-factor, then shows the notice", async () => {
    const user = userEvent.setup();
    api.inviteStaffUser.mockResolvedValue({ user: staffUser({ email: "layla@tarteeba.test" }), twoFactorNowRequired: true });
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    await fillInvite(user, "Accountant");
    expect(api.inviteStaffUser).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to invite/ });
    await user.type(within(dialog).getByLabelText(/Your current password/), PASSWORD);
    await user.type(within(dialog).getByLabelText(/Verification code/), "135790");
    await user.click(within(dialog).getByRole("button", { name: "Send the invitation" }));
    await waitFor(() => expect(api.inviteStaffUser).toHaveBeenCalledWith(expect.objectContaining({ roles: ["accountant"], email: "layla@tarteeba.test" }), { current_password: PASSWORD, two_factor_code: "135790" }));
    expect(await screen.findByText("Two-step verification is now required")).toBeInTheDocument();
  });

  it("asks when the API says so even for a role the page did not expect, keeping the form", async () => {
    const user = userEvent.setup();
    api.inviteStaffUser.mockRejectedValueOnce(new AdminApiError(422, { code: "INVALID_PASSWORD", message: "x", details: {} }));
    api.inviteStaffUser.mockResolvedValueOnce({ user: staffUser(), twoFactorNowRequired: false });
    renderWithProviders(<UsersScreen />, { permissions: MANAGER });
    await screen.findByText("Dima");
    await fillInvite(user, "Human resources");
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to invite/ });
    // What was typed in the form is still behind the dialog.
    expect(screen.getByLabelText(/Full name/)).toHaveValue("Layla");
    await user.type(within(dialog).getByLabelText(/Your current password/), PASSWORD);
    await user.type(within(dialog).getByLabelText(/Verification code/), "135790");
    await user.click(within(dialog).getByRole("button", { name: "Send the invitation" }));
    await waitFor(() => expect(api.inviteStaffUser).toHaveBeenCalledTimes(2));
    expect(api.inviteStaffUser.mock.calls[1][1]).toEqual({ current_password: PASSWORD, two_factor_code: "135790" });
  });
});
