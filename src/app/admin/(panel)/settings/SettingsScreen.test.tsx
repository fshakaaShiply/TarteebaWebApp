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
