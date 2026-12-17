import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminKeys } from "@/lib/admin/keys";
import type { Setting, StaffMe } from "@/lib/admin/types";
import { renderWithProviders, testSession } from "@/test/render";
import { SettingsScreen } from "./SettingsScreen";

const api = vi.hoisted(() => ({ fetchSettings: vi.fn(), updateSetting: vi.fn() }));
vi.mock("@/lib/admin/endpoints", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admin/endpoints")>()), ...api }));

const idle: Setting = {
  key: "auth.staff_idle_timeout_minutes",
  value: 30,
  type: "int",
  group: "auth",
  description: "Staff sign-out after inactivity",
  version: 1,
  updated_at: "2026-10-23T14:35:18+00:00",
};

beforeEach(() => api.fetchSettings.mockResolvedValue([idle]));

describe("A13 activity link on a setting (P6-A43)", () => {
  it("opens the log for this setting by its key, only with audit.view", async () => {
    const { unmount } = renderWithProviders(<SettingsScreen />, { permissions: ["settings.manage", "audit.view"] });
    const row = (await screen.findByText("auth.staff_idle_timeout_minutes")).closest("li")!;
    expect(within(row).getByRole("link", { name: /Change history of/ })).toHaveAttribute("href", "/admin/audit?subject_type=setting&subject_id=auth.staff_idle_timeout_minutes");
    unmount();
    renderWithProviders(<SettingsScreen />, { permissions: ["settings.manage"] });
    const plain = (await screen.findByText("auth.staff_idle_timeout_minutes")).closest("li")!;
    expect(within(plain).queryByRole("link")).toBeNull();
  });
});

describe("the idle sign-out time (P6-U17)", () => {
  const save = async (setting: Setting, value: string) => {
    api.fetchSettings.mockResolvedValue([setting]);
    api.updateSetting.mockResolvedValue({ ...setting, value: Number(value), version: 2 });
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<SettingsScreen />, { permissions: ["settings.manage"] });
    queryClient.setQueryData<StaffMe>(adminKeys.me(), testSession([]).me);
    const row = (await screen.findByText(setting.key)).closest("li")!;
    await user.click(within(row).getByRole("button"));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByRole("textbox", { name: /Value/ });
    await user.clear(field);
    await user.type(field, value);
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Shared computers");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateSetting).toHaveBeenCalledWith(setting.key, Number(value), "Shared computers", 1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    return queryClient.getQueryData<StaffMe>(adminKeys.me())!;
  };

  it("reaches this tab's idle warning as soon as it is saved: the API applies it to the next request", async () => {
    expect((await save(idle, "5")).session.idle_timeout_minutes).toBe(5);
  });

  it("leaves the session alone when another number is saved", async () => {
    const other: Setting = { ...idle, key: "complaint.window_days", value: 3, group: "quality", description: "Complaint window" };
    expect((await save(other, "7")).session.idle_timeout_minutes).toBe(30);
  });
});

describe("A11 digit style is read-only (P6-U02, W9)", () => {
  const digits: Setting = { key: "digits.style", value: "latin", type: "enum", group: "general", description: "Digit style", version: 1, updated_at: "2026-10-23T14:35:18+00:00" };

  it.each([
    ["en", "Every screen, document, message and export uses 0–9 in both languages."],
    ["ar", "كل شاشة ومستند ورسالة وملف مُصدَّر يستخدم الأرقام 0–9 في اللغتين."],
  ] as const)("shows the fixed note and no edit button (%s)", async (locale, note) => {
    api.fetchSettings.mockResolvedValue([digits, idle]);
    renderWithProviders(<SettingsScreen />, { permissions: ["settings.manage"], locale });
    const row = (await screen.findByText("digits.style")).closest("li")!;
    expect(within(row).getByText(note)).toBeInTheDocument();
    expect(within(row).queryByRole("button")).toBeNull();
    // Another setting keeps its edit button.
    const other = screen.getByText("auth.staff_idle_timeout_minutes").closest("li")!;
    expect(within(other).getByRole("button")).toBeInTheDocument();
  });

  it("offers Latin digits only: the Arabic-Indic option is gone from the options and the messages", async () => {
    const { SETTING_OPTIONS } = await import("@/lib/admin/settings");
    expect(SETTING_OPTIONS["digits.style"].values).toEqual(["latin"]);
    const en = (await import("@/messages/en.json")).default as { admin: { settings: { options: { digits: Record<string, string> } } } };
    expect(Object.keys(en.admin.settings.options.digits)).toEqual(["latin"]);
  });
});
