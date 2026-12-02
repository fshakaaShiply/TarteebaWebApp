import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Driver, Vehicle } from "@/lib/admin/types";
import { renderWithProviders } from "@/test/render";
import { DriversScreen } from "./drivers/DriversScreen";
import { VehiclesScreen } from "./vehicles/VehiclesScreen";

// The page URL: useSearchParams follows history.replaceState like Next's own integration does.
const url = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    get: () => params,
    set(next: string) {
      params = new URLSearchParams(next.includes("?") ? next.split("?")[1] : next.includes("=") ? next : "");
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
    usePathname: () => "/admin/fleet/vehicles",
    useSearchParams: () => useSyncExternalStore(url.subscribe, url.get, url.get),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  };
});

const api = { fetchVehicles: vi.fn(), fetchDrivers: vi.fn() };
vi.mock("@/lib/admin/endpoints", () => ({
  fetchVehicles: (...a: unknown[]) => api.fetchVehicles(...a),
  fetchDrivers: (...a: unknown[]) => api.fetchDrivers(...a),
  fetchAllDrivers: async () => [],
  fetchDriverCandidates: async () => [],
  fetchZoneOptions: async () => [{ id: 1, code: "DEMO_BB", name: { ar: "الخليج التجاري", en: "Business Bay" }, is_active: true }],
  fetchServiceOptions: async () => [],
}));

const van = {
  id: 1,
  plate_no: "DEMO-VAN-1",
  model: "Toyota Hiace",
  seats: 7,
  insurance_expires_at: "2026-11-02",
  registration_expires_at: "2026-12-02",
  status: "active",
  zone_id: 1,
  zone: { id: 1, code: "DEMO_BB", name: { ar: "الخليج التجاري", en: "Business Bay" } },
  default_driver_id: null,
  version: 1,
  created_at: null,
  updated_at: null,
} as Vehicle;
const driver = {
  id: 1,
  staff_user_id: 6,
  staff_user: { id: 6, name: "Test Driver", email: "driver@tarteeba.test", status: "active" },
  license_no_last4: "0001",
  license_expires_at: "2026-11-12",
  phone: null,
  status: "active",
  vehicle: null,
  version: 1,
  created_at: null,
  updated_at: null,
} as Driver;
const page = <T,>(data: T[]) => ({ data, meta: { current_page: 1, per_page: 25, total: data.length, last_page: 1 } });

describe("A06 lists opened from an alert link (?search=)", () => {
  let replaceState: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.fetchVehicles.mockResolvedValue(page([van]));
    api.fetchDrivers.mockResolvedValue(page([driver]));
    url.set("");
    replaceState = vi.spyOn(window.history, "replaceState").mockImplementation((_data, _unused, next) => url.set(String(next)));
  });
  afterEach(() => replaceState.mockRestore());

  it("the vehicles list reads ?search= from the address, searches by it and shows it in the box", async () => {
    url.set("search=DEMO-VAN-1");
    renderWithProviders(<VehiclesScreen />, { permissions: ["fleet.manage"] });
    await screen.findByText("Toyota Hiace");
    expect(screen.getByRole("searchbox")).toHaveValue("DEMO-VAN-1");
    await waitFor(() => expect(api.fetchVehicles).toHaveBeenCalledWith(expect.objectContaining({ search: "DEMO-VAN-1", page: 1 })));
    // A filter is set, so it can be cleared.
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeEnabled();
  });

  it("the drivers list reads ?search= from the address too", async () => {
    url.set("search=Test%20Driver");
    renderWithProviders(<DriversScreen />, { permissions: ["fleet.manage"] });
    await screen.findByText("•••• 0001");
    expect(screen.getByRole("searchbox")).toHaveValue("Test Driver");
    await waitFor(() => expect(api.fetchDrivers).toHaveBeenCalledWith(expect.objectContaining({ search: "Test Driver" })));
  });

  it("follows the address when another link to the same list is followed, keeps typing in the address and clears it", async () => {
    renderWithProviders(<VehiclesScreen />, { permissions: ["fleet.manage"] });
    await screen.findByText("Toyota Hiace");
    expect(screen.getByRole("searchbox")).toHaveValue("");
    // A second alert link to the same page, while it is open.
    url.set("search=DEMO-VAN-2");
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue("DEMO-VAN-2"));
    await waitFor(() => expect(api.fetchVehicles).toHaveBeenLastCalledWith(expect.objectContaining({ search: "DEMO-VAN-2" })));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(url.get().toString()).toBe("");
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue(""));
  });

  it("ignores a status that is not one of the list's own, and keeps the page the link names", async () => {
    url.set("status=bogus&search=DEMO&page=2");
    renderWithProviders(<VehiclesScreen />, { permissions: ["fleet.manage"] });
    await screen.findByText("Toyota Hiace");
    await waitFor(() => expect(api.fetchVehicles).toHaveBeenCalledWith(expect.objectContaining({ search: "DEMO", status: "", page: 2 })));
  });

});
