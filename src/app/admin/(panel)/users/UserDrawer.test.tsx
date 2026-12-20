import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "@/lib/admin/client";
import { permissions, roles, staffUser } from "@/test/usersFixtures";
import { renderWithProviders } from "@/test/render";
import { UserDrawer } from "./UserDrawer";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/users",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const api = vi.hoisted(() => ({
  fetchStaffUser: vi.fn(),
  fetchRoles: vi.fn(),
  fetchPermissions: vi.fn(),
  updateStaffUser: vi.fn(),
  setStaffUserRoles: vi.fn(),
  setStaffUserPermissions: vi.fn(),
  suspendStaffUser: vi.fn(),
  activateStaffUser: vi.fn(),
  resendStaffInvitation: vi.fn(),
  forceStaffPasswordReset: vi.fn(),
  resetStaffTwoFactor: vi.fn(),
  signOutStaffUser: vi.fn(),
}));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

const ADMIN = ["users.manage", "audit.view"];
const apiError = (status: number, code: string, details: Record<string, unknown> = {}) => new AdminApiError(status, { code, message: code, details });
const PASSWORD = "Correct-horse-9";

function open(user = staffUser(), options: Parameters<typeof renderWithProviders>[1] = { permissions: ADMIN }) {
  api.fetchStaffUser.mockResolvedValue(user);
  return renderWithProviders(<UserDrawer userId={user.id} initial={user} onClose={() => undefined} />, options);
}

async function fillReentry(user: ReturnType<typeof userEvent.setup>, password = PASSWORD, code?: string) {
  await user.type(screen.getByLabelText(/Your current password/), password);
  if (code) await user.type(screen.getByLabelText(/Verification code/), code);
}

/** Presses Save in a section, then confirms the list of changes. */
async function saveAndConfirm(user: ReturnType<typeof userEvent.setup>, button: string) {
  await user.click(screen.getByRole("button", { name: button }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: button }));
}

/** Promises a test settles itself. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchRoles.mockResolvedValue(roles);
  api.fetchPermissions.mockResolvedValue(permissions);
  localStorage.clear();
  sessionStorage.clear();
});

describe("the drawer follows the can flags of the API", () => {
  it("offers each security action only when its flag is true", async () => {
    open(staffUser({ can: { reset_two_factor: true, reset_password: false, sign_out: false, resend_invitation: false } }));
    expect(await screen.findByRole("button", { name: "Reset two-factor" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Force a password change" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out everywhere" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send the invitation again" })).toBeNull();
  });

  it("shows the invitation button for a pending invitation and none of the take-over buttons when the API says no", async () => {
    open(staffUser({ invitation_pending: true, last_login_at: null, can: { resend_invitation: true, reset_two_factor: false, reset_password: false, sign_out: false } }));
    expect(await screen.findByRole("button", { name: "Send the invitation again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset two-factor" })).toBeNull();
    expect(screen.getAllByText("Invitation pending").length).toBeGreaterThan(0);
  });

  it("hides suspend and the edit buttons for oneself: nothing is decided by a rule of ours", async () => {
    open(staffUser({ is_self: true, can: { edit: true, suspend: false, activate: false, change_permissions: false, reset_password: false, reset_two_factor: false, sign_out: false } }));
    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Suspend" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save permissions" })).toBeNull();
    expect(screen.getByText(/can't be changed for this person/)).toBeInTheDocument();
    // The section stays, with the reason why the button is missing.
    expect(within(screen.getByRole("region", { name: "Account status" })).getByText("You can't suspend your own account.")).toBeInTheDocument();
  });

  it("offers Unlock for a locked person when the API allows activating", async () => {
    open(staffUser({ locked_until: "2026-10-23T18:00:00Z", can: { suspend: false, activate: true } }));
    expect(await screen.findByRole("button", { name: "Unlock" })).toBeInTheDocument();
  });

  it("shows the trail links only with audit.view", async () => {
    const { unmount } = open();
    expect(await screen.findByRole("link", { name: "Changes made by this person" })).toHaveAttribute("href", "/admin/audit?actor_id=7");
    expect(screen.getByRole("link", { name: /Change history of Dima/ })).toHaveAttribute("href", "/admin/audit?subject_type=staff_user&subject_id=7");
    unmount();
    open(staffUser(), { permissions: ["users.manage"] });
    await screen.findByRole("heading", { name: "Security" });
    expect(screen.queryByRole("link", { name: "Changes made by this person" })).toBeNull();
  });
});

describe("the security actions and THE re-entry dialog", () => {
  it("asks for a reason first, then for the password and the code, and sends them in that one request", async () => {
    const user = userEvent.setup();
    api.resetStaffTwoFactor.mockResolvedValue(staffUser({ two_factor_enabled: false }));
    open();
    await user.click(await screen.findByRole("button", { name: "Reset two-factor" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    expect(within(dialog).getByText(/Enter the reason/)).toBeInTheDocument();
    // Focus goes to the field with its error, so a screen reader reads it; it does not stay silently on the button.
    expect(within(dialog).getByLabelText(/^Reason/)).toHaveFocus();
    expect(within(dialog).getByLabelText(/^Reason/)).toHaveAccessibleDescription(/Enter the reason/);
    expect(api.resetStaffTwoFactor).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/^Reason/), "Lost the phone");
    // Without the password nothing is sent either.
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    expect(within(dialog).getByText("Enter your current password.")).toBeInTheDocument();
    await fillReentry(user, PASSWORD, "123456");
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    await waitFor(() => expect(api.resetStaffTwoFactor).toHaveBeenCalledWith(7, "Lost the phone", { current_password: PASSWORD, two_factor_code: "123456" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("sets autocomplete for a password manager and an authenticator, and asks for no code when two-factor is off", async () => {
    const user = userEvent.setup();
    open(staffUser(), { permissions: ADMIN, me: { two_factor_enabled: false } });
    await user.click(await screen.findByRole("button", { name: "Force a password change" }));
    expect(screen.getByLabelText(/Your current password/)).toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByLabelText(/Your current password/)).toHaveAttribute("type", "password");
    expect(screen.queryByLabelText(/Verification code/)).toBeNull();
  });

  it("puts each refusal at its own field and clears what was typed after every answer", async () => {
    const user = userEvent.setup();
    api.forceStaffPasswordReset.mockRejectedValueOnce(apiError(422, "INVALID_PASSWORD"));
    api.forceStaffPasswordReset.mockRejectedValueOnce(apiError(422, "TWO_FACTOR_INVALID"));
    api.forceStaffPasswordReset.mockRejectedValueOnce(apiError(423, "ACCOUNT_LOCKED", { retry_after_seconds: 600 }));
    open();
    await user.click(await screen.findByRole("button", { name: "Force a password change" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Leaked");
    const submit = () => user.click(within(dialog).getByRole("button", { name: "Force a password change" }));

    await fillReentry(user, "wrong-pass", "111111");
    await submit();
    expect(await within(dialog).findByText("The password is incorrect.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Your current password/)).toHaveValue("");
    expect(within(dialog).getByLabelText(/Verification code/)).toHaveValue("");

    await fillReentry(user, "pass-two", "222222");
    await submit();
    const code = within(dialog).getByLabelText(/Verification code/);
    expect(await within(dialog).findByText("The authentication code is incorrect.")).toBeInTheDocument();
    expect(code).toHaveAccessibleDescription(/authentication code is incorrect/);
    expect(code).toHaveValue("");

    await fillReentry(user, "pass-three", "333333");
    await submit();
    expect(await within(dialog).findByText(/account is locked; try again in 10 minutes/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Your current password/)).toHaveValue("");
    // The dialog stays: the reason is still there.
    expect(within(dialog).getByLabelText(/^Reason/)).toHaveValue("Leaked");
  });

  it("says a refusal aloud when it was sent with Enter: focus is in the emptied field already, so the sentence is an alert, each time", async () => {
    const user = userEvent.setup();
    api.forceStaffPasswordReset.mockRejectedValue(apiError(422, "INVALID_PASSWORD"));
    open(staffUser(), { permissions: ADMIN, me: { two_factor_enabled: false } });
    await user.click(await screen.findByRole("button", { name: "Force a password change" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Leaked");
    const password = within(dialog).getByLabelText(/Your current password/);
    await user.type(password, "wrong-pass{Enter}");
    const first = await within(dialog).findByRole("alert");
    expect(first).toHaveTextContent("The password is incorrect.");
    expect(password).toHaveFocus();
    expect(password).toHaveAccessibleDescription(/password is incorrect/);
    // The same refusal again is a new alert: a live region that did not change would say nothing.
    await user.type(password, "wrong-again{Enter}");
    await waitFor(() => expect(api.forceStaffPasswordReset).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(dialog).getByRole("alert")).not.toBe(first));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("The password is incorrect.");
    // So is the page's own check of an empty field.
    await user.keyboard("{Enter}");
    const empty = within(dialog).getByRole("alert");
    expect(empty).toHaveTextContent("Enter your current password.");
    await user.keyboard("{Enter}");
    expect(within(dialog).getByRole("alert")).not.toBe(empty);
    expect(api.forceStaffPasswordReset).toHaveBeenCalledTimes(2);
  });

  it("sends a security action once, however often it is confirmed while the answer is on its way", async () => {
    const user = userEvent.setup();
    const answer = deferred<ReturnType<typeof staffUser>>();
    api.resetStaffTwoFactor.mockReturnValue(answer.promise);
    open();
    await user.click(await screen.findByRole("button", { name: "Reset two-factor" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Lost the phone");
    await fillReentry(user, PASSWORD, "123456");
    const confirm = within(dialog).getByRole("button", { name: "Reset two-factor" });
    await user.dblClick(confirm);
    await user.click(confirm);
    fireEvent.submit(confirm.closest("form")!);
    expect(api.resetStaffTwoFactor).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    answer.resolve(staffUser({ two_factor_enabled: false, can: { reset_two_factor: false } }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.resetStaffTwoFactor).toHaveBeenCalledTimes(1);
    // The button is gone with the flag: focus goes to the section's heading, not to the top of the page.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Security" })).toHaveFocus());
  });

  it("shows the code field when the API asks for a code the page did not expect", async () => {
    const user = userEvent.setup();
    api.resetStaffTwoFactor.mockRejectedValueOnce(apiError(422, "TWO_FACTOR_REQUIRED"));
    open(staffUser(), { permissions: ADMIN, me: { two_factor_enabled: false } });
    await user.click(await screen.findByRole("button", { name: "Reset two-factor" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Lost the phone");
    await user.type(within(dialog).getByLabelText(/Your current password/), PASSWORD);
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    expect(await within(dialog).findByText("Enter the six-digit code from your authenticator app.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Verification code/)).toHaveAttribute("autocomplete", "one-time-code");
  });

  it("never lets the password or the code reach the caches, storage or the URL", async () => {
    const user = userEvent.setup();
    api.resetStaffTwoFactor.mockResolvedValue(staffUser({ two_factor_enabled: false }));
    const { queryClient } = open();
    await user.click(await screen.findByRole("button", { name: "Reset two-factor" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Lost the phone");
    await fillReentry(user, PASSWORD, "424242");
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    await waitFor(() => expect(api.resetStaffTwoFactor).toHaveBeenCalled());
    const everything = JSON.stringify([
      queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data, q.state.error]),
      queryClient.getMutationCache().getAll().map((m) => [m.options.mutationKey, m.state.variables, m.state.error]),
      { ...localStorage },
      { ...sessionStorage },
      window.location.href,
      document.title,
    ]);
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain("424242");
  });

  it("signs out everywhere with an optional reason and says how many sessions ended", async () => {
    const user = userEvent.setup();
    api.signOutStaffUser.mockResolvedValue({ tokens_revoked: 2, sessions_revoked: 1 });
    open();
    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sign out everywhere" }));
    await waitFor(() => expect(api.signOutStaffUser).toHaveBeenCalledWith(7, ""));
    expect(await screen.findByText(/1 browser session and 2 app sessions ended/)).toBeInTheDocument();
  });

  it("sends the invitation again with one click", async () => {
    const user = userEvent.setup();
    api.resendStaffInvitation.mockResolvedValue(staffUser({ invitation_pending: true }));
    open(staffUser({ invitation_pending: true, can: { resend_invitation: true } }));
    await user.click(await screen.findByRole("button", { name: "Send the invitation again" }));
    await waitFor(() => expect(api.resendStaffInvitation).toHaveBeenCalledWith(7));
  });

  it("says what a 429 and a 409 mean in words", async () => {
    const user = userEvent.setup();
    api.resendStaffInvitation.mockRejectedValueOnce(apiError(429, "RATE_LIMITED", { retry_after_seconds: 45 }));
    api.resendStaffInvitation.mockRejectedValueOnce(apiError(409, "INVITATION_NOT_PENDING"));
    open(staffUser({ invitation_pending: true, can: { resend_invitation: true } }));
    const resend = await screen.findByRole("button", { name: "Send the invitation again" });
    await user.click(resend);
    expect(await screen.findByText("Too many requests. Try again in 45 seconds.")).toBeInTheDocument();
    await user.click(resend);
    expect(await screen.findByText("This person has already chosen a password, so there is no invitation to send.")).toBeInTheDocument();
  });

  it("keeps the dialog, with the reason, when a security action meets a 429", async () => {
    const user = userEvent.setup();
    api.resetStaffTwoFactor.mockRejectedValue(apiError(429, "RATE_LIMITED", { retry_after_seconds: 45 }));
    open();
    await user.click(await screen.findByRole("button", { name: "Reset two-factor" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Lost the phone");
    await fillReentry(user, PASSWORD, "123456");
    await user.click(within(dialog).getByRole("button", { name: "Reset two-factor" }));
    expect(await within(dialog).findByText("Too many requests. Try again in 45 seconds.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Reason/)).toHaveValue("Lost the phone");
    expect(within(dialog).getByLabelText(/Your current password/)).toHaveValue("");
  });
});

describe("the details form and the e-mail address", () => {
  it("asks for the re-entry before changing the address, and sends the address with it", async () => {
    const user = userEvent.setup();
    api.updateStaffUser.mockResolvedValue(staffUser({ email: "dima.new@tarteeba.test", version: 4 }));
    open();
    const email = await screen.findByLabelText(/Work email/);
    await user.clear(email);
    await user.type(email, "dima.new@tarteeba.test");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(api.updateStaffUser).not.toHaveBeenCalled();
    await fillReentry(user, PASSWORD, "654321");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save details" }));
    await waitFor(() =>
      expect(api.updateStaffUser).toHaveBeenCalledWith(7, expect.objectContaining({ email: "dima.new@tarteeba.test", name: "Dima" }), 3, { current_password: PASSWORD, two_factor_code: "654321" }),
    );
  });

  it("saves a name without the re-entry and without the address", async () => {
    const user = userEvent.setup();
    api.updateStaffUser.mockResolvedValue(staffUser({ name: "Dima K", version: 4 }));
    open();
    const name = await screen.findByLabelText(/Full name/);
    await user.clear(name);
    await user.type(name, "Dima K");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(api.updateStaffUser).toHaveBeenCalled());
    const [, body, , reentry] = api.updateStaffUser.mock.calls[0];
    expect(body).not.toHaveProperty("email");
    expect(reentry).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("offers to send the invitation again after the address of an invited person changed", async () => {
    const user = userEvent.setup();
    const invited = staffUser({ invitation_pending: true, last_login_at: null, can: { resend_invitation: true } });
    api.updateStaffUser.mockResolvedValue({ ...invited, email: "new@tarteeba.test", version: 4 });
    api.resendStaffInvitation.mockResolvedValue({ ...invited, email: "new@tarteeba.test", version: 4 });
    open(invited);
    const email = await screen.findByLabelText(/Work email/);
    await user.clear(email);
    await user.type(email, "new@tarteeba.test");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await fillReentry(user, PASSWORD, "654321");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("The invitation link was cancelled")).toBeInTheDocument();
    const offer = screen.getByText("The invitation link was cancelled").closest("[role=status]") as HTMLElement;
    await user.click(within(offer).getByRole("button", { name: "Send the invitation again" }));
    await waitFor(() => expect(api.resendStaffInvitation).toHaveBeenCalledWith(7));
  });

  it("shows a taken address on its field and keeps the form", async () => {
    const user = userEvent.setup();
    api.updateStaffUser.mockRejectedValue(new AdminApiError(422, { code: "VALIDATION_FAILED", message: "x", details: { fields: { email: ["The email has already been taken."] } } }));
    open();
    const email = await screen.findByLabelText(/Work email/);
    await user.clear(email);
    await user.type(email, "taken@tarteeba.test");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await fillReentry(user, PASSWORD, "654321");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("The email has already been taken.")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByLabelText(/Work email/)).toHaveValue("taken@tarteeba.test");
  });
});

describe("roles", () => {
  const pickRole = async (user: ReturnType<typeof userEvent.setup>, label: string) => {
    await user.click(await screen.findByRole("checkbox", { name: label }));
    await user.click(screen.getByRole("button", { name: "Save roles" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save roles" }));
  };

  it("asks for the re-entry when the API answers INVALID_PASSWORD, with the chosen roles kept, then sends again", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockRejectedValueOnce(apiError(422, "INVALID_PASSWORD"));
    api.setStaffUserRoles.mockResolvedValueOnce(staffUser({ roles: ["hr", "custom_night_shift"], version: 4 }));
    open();
    // A custom role: the page does not expect a re-entry, so the first request goes without one.
    await pickRole(user, "Night shift");
    await waitFor(() => expect(api.setStaffUserRoles).toHaveBeenCalledTimes(1));
    expect(api.setStaffUserRoles.mock.calls[0]).toEqual([7, ["hr", "custom_night_shift"], 3, null]);
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to change the roles of Dima/ });
    await fillReentry(user, PASSWORD, "123123");
    await user.click(within(dialog).getByRole("button", { name: "Save roles" }));
    await waitFor(() => expect(api.setStaffUserRoles).toHaveBeenCalledTimes(2));
    expect(api.setStaffUserRoles.mock.calls[1]).toEqual([7, ["hr", "custom_night_shift"], 3, { current_password: PASSWORD, two_factor_code: "123123" }]);
  });

  it("asks first when the role is the administrator's or one the API says needs two-factor", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockResolvedValue(staffUser({ roles: ["accountant", "hr"], version: 4, two_factor_enabled: false, two_factor_required: true }));
    open(staffUser({ two_factor_enabled: false }));
    await pickRole(user, "Accountant");
    expect(api.setStaffUserRoles).not.toHaveBeenCalled();
    await fillReentry(user, PASSWORD, "123123");
    await user.click(within(await screen.findByRole("alertdialog", { name: /Confirm it is you/ })).getByRole("button", { name: "Save roles" }));
    await waitFor(() => expect(api.setStaffUserRoles).toHaveBeenCalledWith(7, ["hr", "accountant"], 3, { current_password: PASSWORD, two_factor_code: "123123" }));
    // The API's flag changed: the person now has to turn two-factor on.
    expect(await screen.findByText("Two-step verification is now required")).toBeInTheDocument();
    expect(screen.getByText("This person will be asked to turn on two-step verification at their next action.")).toBeInTheDocument();
  });

  it("asks first for the system administrator role by its name, whatever its two-factor flag says", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockResolvedValue(staffUser({ roles: ["hr", "system_admin"], version: 4 }));
    open();
    await pickRole(user, "System administrator");
    expect(await screen.findByRole("alertdialog", { name: /Confirm it is you to change the roles of Dima/ })).toBeInTheDocument();
    expect(api.setStaffUserRoles).not.toHaveBeenCalled();
  });

  it("does not say that someone will be asked for two-factor when they have it on already", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockResolvedValue(staffUser({ roles: ["accountant", "hr"], version: 4, two_factor_enabled: true, two_factor_required: true }));
    open(staffUser({ two_factor_enabled: true }));
    await pickRole(user, "Accountant");
    await fillReentry(user, PASSWORD, "123123");
    await user.click(within(await screen.findByRole("alertdialog", { name: /Confirm it is you/ })).getByRole("button", { name: "Save roles" }));
    expect(await screen.findByText("Roles saved.")).toBeInTheDocument();
    expect(screen.queryByText("Two-step verification is now required")).toBeNull();
  });

  it("gives focus back to Save roles when the password dialog that followed the confirm is cancelled", async () => {
    const user = userEvent.setup();
    open();
    await pickRole(user, "Accountant");
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you/ });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save roles" })).toHaveFocus());
    expect(screen.getByRole("checkbox", { name: "Accountant" })).toBeChecked();
  });

  it("lists what is added and removed before saving", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("checkbox", { name: "Night shift" }));
    await user.click(await screen.findByRole("checkbox", { name: "Human resources" }));
    await user.click(screen.getByRole("button", { name: "Save roles" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Add: Night shift")).toBeInTheDocument();
    expect(within(dialog).getByText("Remove: Human resources")).toBeInTheDocument();
  });

  it("offers a reload on a stale version and keeps the draft until it is taken", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    open();
    await pickRole(user, "Night shift");
    expect(await screen.findByText("This user was changed")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Night shift" })).toBeChecked();
    // The reload shows the current person, says that the draft is gone, and the next save carries the new version.
    api.fetchStaffUser.mockResolvedValue(staffUser({ roles: ["accountant"], version: 5 }));
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("The latest version is loaded. Your unsaved change was dropped.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Accountant" })).toBeChecked());
    expect(screen.getByRole("checkbox", { name: "Night shift" })).not.toBeChecked();
    expect(screen.queryByText("This user was changed")).toBeNull();
    api.setStaffUserRoles.mockClear();
    await pickRole(user, "Night shift");
    await waitFor(() => expect(api.setStaffUserRoles).toHaveBeenCalledWith(7, ["accountant", "custom_night_shift"], 5, null));
  });

  it("does the same for the details: the reload fills the form with the current person", async () => {
    const user = userEvent.setup();
    api.updateStaffUser.mockRejectedValueOnce(apiError(409, "STALE_VERSION", { current_version: 5 }));
    open();
    const name = await screen.findByLabelText(/Full name/);
    await user.clear(name);
    await user.type(name, "Dima K");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await screen.findByText("This user was changed");
    api.fetchStaffUser.mockResolvedValue(staffUser({ name: "Dima Q", version: 5 }));
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByLabelText(/Full name/)).toHaveValue("Dima Q"));
    expect(screen.getByText("The latest version is loaded. Your unsaved change was dropped.")).toBeInTheDocument();
    expect(screen.queryByText("This user was changed")).toBeNull();
    api.updateStaffUser.mockResolvedValueOnce(staffUser({ name: "Dima QK", version: 6 }));
    await user.type(screen.getByLabelText(/Full name/), "K");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(api.updateStaffUser).toHaveBeenLastCalledWith(7, expect.objectContaining({ name: "Dima QK" }), 5, null));
  });

  it("does not claim that the latest version is loaded when the reload failed", async () => {
    const user = userEvent.setup();
    api.setStaffUserRoles.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    open();
    await pickRole(user, "Night shift");
    await screen.findByText("This user was changed");
    api.fetchStaffUser.mockRejectedValue(AdminApiError.network());
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText(/couldn't reach the server/)).toBeInTheDocument();
    expect(screen.queryByText(/The latest version is loaded/)).toBeNull();
    expect(screen.getByText("This user was changed")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Night shift" })).toBeChecked();
  });
});

describe("three forms over one person and one version", () => {
  it("keeps what is typed and ticked elsewhere when the roles are saved, and sends it with the new version", async () => {
    const user = userEvent.setup();
    const saved = staffUser({ roles: ["custom_night_shift", "hr"], version: 4 });
    api.setStaffUserRoles.mockResolvedValue(saved);
    api.setStaffUserPermissions.mockResolvedValue({ user: staffUser({ ...saved, direct_permissions: ["bookings.view"], version: 5 }), twoFactorNowRequired: false });
    api.updateStaffUser.mockResolvedValue(staffUser({ ...saved, name: "Dima K", direct_permissions: ["bookings.view"], version: 6 }));
    open();
    const name = await screen.findByLabelText(/Full name/);
    await user.clear(name);
    await user.type(name, "Dima K");
    await user.click(await screen.findByRole("checkbox", { name: /View bookings/ }));
    await user.click(screen.getByRole("checkbox", { name: "Night shift" }));
    await saveAndConfirm(user, "Save roles");
    expect(await screen.findByText("Roles saved.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save roles" })).toBeDisabled());
    expect(screen.getByLabelText(/Full name/)).toHaveValue("Dima K");
    expect(screen.getByRole("checkbox", { name: /View bookings/ })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setStaffUserPermissions).toHaveBeenCalledWith(7, ["bookings.view"], 4, null));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save permissions" })).toBeDisabled());
    expect(screen.getByLabelText(/Full name/)).toHaveValue("Dima K");

    await user.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(api.updateStaffUser).toHaveBeenCalledWith(7, expect.objectContaining({ name: "Dima K" }), 5, null));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled());
  });

  it("shows what the API stored after a save, also when that is the old value", async () => {
    const user = userEvent.setup();
    api.updateStaffUser.mockResolvedValue(staffUser({ version: 4 }));
    open();
    const phone = await screen.findByLabelText(/Mobile number/);
    await user.clear(phone);
    await user.type(phone, "+971 50 111 2222");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Details saved.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Mobile number/)).toHaveValue("+971501112222"));
    expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled();
  });

  it("never sends a draft over someone else's change: it keeps the version it was made on, so the API refuses it", async () => {
    const user = userEvent.setup();
    // Sending the invitation checks no version; its answer brings the roles another administrator saved meanwhile.
    const invited = { invitation_pending: true, can: { resend_invitation: true } };
    api.resendStaffInvitation.mockResolvedValue(staffUser({ ...invited, name: "Dima Q", roles: ["accountant"], version: 5 }));
    api.setStaffUserRoles.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    open(staffUser(invited));
    await user.click(await screen.findByRole("checkbox", { name: "Night shift" }));
    await user.click(screen.getByRole("button", { name: "Send the invitation again" }));
    // The details had no draft: they show the new name. The ticked role stays as it was.
    await waitFor(() => expect(screen.getByLabelText(/Full name/)).toHaveValue("Dima Q"));
    expect(screen.getByRole("checkbox", { name: "Night shift" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Human resources" })).toBeChecked();
    await saveAndConfirm(user, "Save roles");
    await waitFor(() => expect(api.setStaffUserRoles).toHaveBeenCalledWith(7, ["hr", "custom_night_shift"], 3, null));
    expect(await screen.findByText("This user was changed")).toBeInTheDocument();
  });

  it("keeps the role boxes when only the re-read of the roles after a save failed", async () => {
    const user = userEvent.setup();
    api.setStaffUserPermissions.mockResolvedValue({ user: staffUser({ direct_permissions: ["bookings.view"], version: 4 }), twoFactorNowRequired: false });
    open();
    await user.click(await screen.findByRole("checkbox", { name: "Night shift" }));
    api.fetchRoles.mockRejectedValue(AdminApiError.network());
    await user.click(await screen.findByRole("checkbox", { name: /View bookings/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.fetchRoles).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Permissions saved.")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Night shift" })).toBeChecked();
  });
});

describe("a change to oneself", () => {
  it("reads the signed-in person again after their own rights changed, and leaves a 401 to the session", async () => {
    const user = userEvent.setup();
    api.setStaffUserPermissions.mockResolvedValue({ user: staffUser({ is_self: true, direct_permissions: ["bookings.view"], version: 4 }), twoFactorNowRequired: false });
    const { queryClient } = open(staffUser({ is_self: true, can: { change_permissions: true } }));
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await user.click(await screen.findByRole("checkbox", { name: /View bookings/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setStaffUserPermissions).toHaveBeenCalled());
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["admin", "me"] }));
  });
});

describe("extra permissions", () => {
  it("does not offer reserved permissions, marks sensitive ones and asks before giving one", async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByRole("checkbox", { name: /Create refunds/ })).toBeInTheDocument();
    expect(screen.getByText("Sensitive", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Manage users/ })).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: /Create refunds/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/Add: Create refunds/)).toBeInTheDocument();
    expect(within(dialog).getByText(/sensitive permission is being given/)).toBeInTheDocument();
  });

  const required = "This person will be asked to turn on two-step verification at their next action.";
  async function giveRefunds(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("checkbox", { name: /Create refunds/ }));
    await saveAndConfirm(user, "Save permissions");
    return screen.findByRole("alertdialog", { name: /Confirm it is you to change the permissions of Dima/ });
  }

  it("asks for the password before it sends a sensitive permission: a save without one would count as a failed sign-in", async () => {
    const user = userEvent.setup();
    const given = { direct_permissions: ["refunds.create"], two_factor_enabled: false, two_factor_required: true, version: 4 };
    api.setStaffUserPermissions.mockResolvedValue({ user: staffUser(given), twoFactorNowRequired: true });
    open(staffUser({ two_factor_enabled: false }));
    const dialog = await giveRefunds(user);
    expect(api.setStaffUserPermissions).not.toHaveBeenCalled();
    await fillReentry(user, PASSWORD, "999999");
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setStaffUserPermissions).toHaveBeenCalledTimes(1));
    expect(api.setStaffUserPermissions).toHaveBeenCalledWith(7, ["refunds.create"], 3, { current_password: PASSWORD, two_factor_code: "999999" });
    // P6-X34: the API says two-factor is now required, and this person does not have it on. It stays until dismissed.
    const notice = await screen.findByText(required);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save permissions" })).toBeDisabled());
    expect(notice).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(required)).toBeNull();
  });

  it("says nothing about turning two-factor on to someone who has it on", async () => {
    const user = userEvent.setup();
    api.setStaffUserPermissions.mockResolvedValue({
      user: staffUser({ direct_permissions: ["refunds.create"], two_factor_enabled: true, two_factor_required: true, version: 4 }),
      twoFactorNowRequired: true,
    });
    open(staffUser({ two_factor_enabled: true }));
    const dialog = await giveRefunds(user);
    await fillReentry(user, PASSWORD, "999999");
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("Permissions saved.")).toBeInTheDocument();
    expect(screen.queryByText(required)).toBeNull();
  });

  it("sends nothing when the password dialog is cancelled, and gives focus back to Save permissions", async () => {
    const user = userEvent.setup();
    open();
    const dialog = await giveRefunds(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save permissions" })).toHaveFocus());
    expect(api.setStaffUserPermissions).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: /Create refunds/ })).toBeChecked();
  });

  it("re-enters on the API's INVALID_PASSWORD for a permission the API does not mark, with the ticks kept", async () => {
    const user = userEvent.setup();
    api.setStaffUserPermissions.mockRejectedValueOnce(apiError(422, "INVALID_PASSWORD"));
    api.setStaffUserPermissions.mockResolvedValueOnce({ user: staffUser({ direct_permissions: ["payments.view"], version: 4 }), twoFactorNowRequired: false });
    open();
    await user.click(await screen.findByRole("checkbox", { name: /View payments/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    const dialog = await screen.findByRole("alertdialog", { name: /Confirm it is you to change the permissions of Dima/ });
    expect(api.setStaffUserPermissions.mock.calls[0]).toEqual([7, ["payments.view"], 3, null]);
    await fillReentry(user, PASSWORD, "999999");
    await user.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(api.setStaffUserPermissions).toHaveBeenCalledTimes(2));
    expect(api.setStaffUserPermissions.mock.calls[1]).toEqual([7, ["payments.view"], 3, { current_password: PASSWORD, two_factor_code: "999999" }]);
    // Saved, so there is nothing to save any more: focus goes to the section's heading.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Extra permissions" })).toHaveFocus());
  });

  it("words a reserved permission refusal", async () => {
    const user = userEvent.setup();
    api.setStaffUserPermissions.mockRejectedValue(apiError(422, "PERMISSION_RESERVED", { permissions: ["users.manage"] }));
    open();
    await user.click(await screen.findByRole("checkbox", { name: /View bookings/ }));
    await user.click(screen.getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText(/reserved for another role/)).toBeInTheDocument();
  });
});

describe("suspend and reactivate", () => {
  it("suspends with a required reason and the loaded version", async () => {
    const user = userEvent.setup();
    api.suspendStaffUser.mockResolvedValue(staffUser({ status: "suspended" }));
    open();
    await user.click(await screen.findByRole("button", { name: "Suspend" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(within(dialog).getByText(/Enter the reason/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Reason/)).toHaveFocus();
    await user.type(within(dialog).getByLabelText(/Reason/), "Left the company");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    await waitFor(() => expect(api.suspendStaffUser).toHaveBeenCalledWith(7, "Left the company", 3));
  });

  it("offers a reload when the person was changed meanwhile, keeps the reason, and suspends the version it then read", async () => {
    const user = userEvent.setup();
    api.suspendStaffUser.mockRejectedValueOnce(apiError(409, "STALE_VERSION", { current_version: 5 }));
    api.suspendStaffUser.mockResolvedValueOnce(staffUser({ status: "suspended", version: 6, can: { suspend: false, activate: true } }));
    open();
    await user.click(await screen.findByRole("button", { name: "Suspend" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Left the company");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    expect(await within(dialog).findByText("This user was changed")).toBeInTheDocument();
    api.fetchStaffUser.mockResolvedValue(staffUser({ roles: ["accountant"], version: 5 }));
    await user.click(within(dialog).getByRole("button", { name: "Reload" }));
    expect(await within(dialog).findByText("The latest version is loaded. Check it, then confirm again.")).toBeInTheDocument();
    expect(within(dialog).queryByText("This user was changed")).toBeNull();
    expect(within(dialog).getByLabelText(/Reason/)).toHaveValue("Left the company");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    await waitFor(() => expect(api.suspendStaffUser).toHaveBeenLastCalledWith(7, "Left the company", 5));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await screen.findByRole("button", { name: "Reactivate" })).toBeInTheDocument();
  });

  it("closes the dialog when the person read again is suspended already", async () => {
    const user = userEvent.setup();
    api.suspendStaffUser.mockRejectedValue(apiError(409, "STALE_VERSION", { current_version: 5 }));
    open();
    await user.click(await screen.findByRole("button", { name: "Suspend" }));
    const dialog = screen.getByRole("alertdialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Left the company");
    await user.click(within(dialog).getByRole("button", { name: "Suspend" }));
    api.fetchStaffUser.mockResolvedValue(staffUser({ status: "suspended", version: 5, can: { suspend: false, activate: true } }));
    await user.click(await within(dialog).findByRole("button", { name: "Reload" }));
    expect(await screen.findByText("This account is suspended and can't sign in.")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
