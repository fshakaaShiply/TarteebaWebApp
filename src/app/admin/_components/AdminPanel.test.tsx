import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ACTIVITY_KEY, adminApi, clearAdminActivity } from "@/lib/admin/client";
import { FakeStaffApi } from "@/test/fakeStaffApi";
import { renderWithProviders } from "@/test/render";
import { AdminPanel } from "./AdminPanel";

/*
 * The idle sign-out as the signed-in shell runs it (ux.md §3.8, WCAG 2.2.1): the real session gate, the real client and the real
 * dialog in front of an API that applies the idle rule. A shell without the warning, a client that records the wrong answers
 * or a session that keeps the old activity turns this file red; the dialog alone is tested in IdleWarning.test.tsx.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useRouter: () => router, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/actions", () => ({ setLocale: vi.fn() }));

const server = vi.hoisted(() => ({ fetch: (request: Request): Promise<Response> => Promise.reject(new Error(`no server for ${request.url}`)) }));
vi.mock("@/lib/admin/client", async (original) => {
  const real = await original<typeof import("@/lib/admin/client")>();
  return { ...real, adminApi: real.createAdminClient({ baseUrl: "http://web.test/backend/api", fetch: (request) => server.fetch(request) }) };
});

const NOW = Date.parse("2026-10-23T16:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const EXPIRED = "/admin/login?next=%2Fadmin%2Foverview%3Fzone%3D3&reason=expired";

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

let api: FakeStaffApi;
const dialog = () => screen.queryByRole("alertdialog");
const press = async (name: string) => {
  // The clock stands still but for this: user-event waits on a timer of its own.
  vi.setTimerTickMode("interval");
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name }));
  vi.setTimerTickMode("manual");
  await wait(0);
};

/** Opens the panel: GET /admin/me answers and the page shows. */
async function open(minutes = 30) {
  api = new FakeStaffApi(minutes);
  server.fetch = api.fetch;
  renderWithProviders(
    <AdminPanel>
      <p>The page</p>
    </AdminPanel>,
  );
  await wait(0);
  expect(screen.getByText("The page")).toBeInTheDocument();
}

describe("the idle sign-out in the admin shell", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    document.cookie = "XSRF-TOKEN=t; path=/";
    window.history.replaceState(null, "", "/admin/overview?zone=3");
    clearAdminActivity();
    Object.values(router).forEach((fn) => fn.mockReset());
  });
  afterEach(() => {
    clearAdminActivity();
    document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    vi.useRealTimers();
  });

  it("warns two minutes before the timeout, the bell's polls notwithstanding, and then goes to sign-in once with the reason", async () => {
    await open();
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBe(String(NOW));
    await wait(28 * MINUTE - 5000);
    expect(dialog()).not.toBeInTheDocument();
    // The bell asked every 20 seconds meanwhile: no poll counts as activity, here or on the server.
    expect(api.calls.filter((call) => call.path === "/v1/admin/alerts").length).toBeGreaterThan(50);
    await wait(7000);
    expect(dialog()).toBeInTheDocument();
    expect(api.alive).toBe(true);
    expect(router.replace).not.toHaveBeenCalled();

    await wait(3 * MINUTE);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(EXPIRED);
    expect(screen.queryByText("The page")).not.toBeInTheDocument();
    expect(dialog()).not.toBeInTheDocument();
    // The next person on this computer does not inherit the time.
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBeNull();
    // Nothing goes on asking.
    const asked = api.calls.length;
    await wait(10 * MINUTE);
    expect(api.calls).toHaveLength(asked);
  });

  it("Stay signed in keeps the session for another full timeout", async () => {
    await open();
    await wait(29 * MINUTE);
    await press("Stay signed in");
    expect(dialog()).not.toBeInTheDocument();
    await wait(27 * MINUTE);
    expect(screen.getByText("The page")).toBeInTheDocument();
    await wait(MINUTE + 2000);
    expect(dialog()).toBeInTheDocument();
    expect(api.alive).toBe(true);
  });

  it("Stay signed in past the 12-hour maximum leads to the sign-in page once, and never asks again", async () => {
    await open();
    await wait(28 * MINUTE);
    api.over = true;
    await press("Stay signed in");
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(EXPIRED);
    const asked = api.meCalls.length;
    await wait(5 * MINUTE);
    expect(api.meCalls).toHaveLength(asked);
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("Stay signed in while the API restarts: the dialog says so, and the session is not lost in silence", async () => {
    await open();
    await wait(28 * MINUTE);
    api.down = 502;
    await press("Stay signed in");
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent("We could not reach the server");
    expect(screen.getByRole("button", { name: "Stay signed in" })).toHaveFocus();
    api.down = null;
    await press("Stay signed in");
    expect(dialog()).not.toBeInTheDocument();
    expect(api.alive).toBe(true);
  });

  it("a call of the page counts when it succeeds", async () => {
    await open();
    await wait(20 * MINUTE);
    await act(async () => {
      await adminApi.GET("/v1/admin/settings");
    });
    await wait(27 * MINUTE);
    expect(dialog()).not.toBeInTheDocument();
    await wait(MINUTE + 2000);
    expect(dialog()).toBeInTheDocument();
  });

  it.each([
    ["the tab comes back into view", () => document.dispatchEvent(new Event("visibilitychange"))],
    ["the window gets the focus", () => window.dispatchEvent(new Event("focus"))],
  ])("a laptop that slept past the timeout asks at once when %s, before any timer runs", async (_name, wake) => {
    await open();
    await wait(5 * MINUTE);
    const asked = api.calls.length;
    vi.setSystemTime(Date.now() + 8 * HOUR);
    api.sleep(8 * HOUR);
    await act(async () => {
      wake();
    });
    await wait(0);
    // The warning's own question, a poll (React Query may re-read what it holds on the same event; that is no poll).
    expect(api.calls.slice(asked).filter((call) => call.path === "/v1/admin/me" && call.poll)).toEqual([{ method: "GET", path: "/v1/admin/me", poll: true, status: 401 }]);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(EXPIRED);
  });

  it("signing out forgets the shared activity time", async () => {
    await open();
    await wait(28 * MINUTE);
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).not.toBeNull();
    await press("Sign out");
    expect(api.calls.at(-1)).toMatchObject({ method: "POST", path: "/v1/admin/auth/logout", status: 204 });
    expect(router.replace).toHaveBeenCalledWith("/admin/login?reason=signed_out");
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBeNull();
  });
});
