import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Setting } from "@/lib/admin/types";
import { renderWithProviders } from "@/test/render";
import { SettingsScreen } from "./SettingsScreen";

const api = vi.hoisted(() => ({ fetchSettings: vi.fn() }));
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
