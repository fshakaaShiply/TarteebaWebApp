import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ACTIVITY_KEY, BACKGROUND_POLL_HEADER, clearAdminActivity, recordAdminActivity } from "@/lib/admin/client";
import { AdminSessionProvider } from "@/lib/admin/session";
import { expectNoAxeViolations } from "@/test/axe";
import { renderWithProviders, testSession } from "@/test/render";
import { IdleWarning } from "./IdleWarning";

// GET /admin/me goes through adminApi: the test sees the headers each call carries (the poll header is the point).
const api = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock("@/lib/admin/client", async (original) => ({ ...(await original<typeof import("@/lib/admin/client")>()), adminApi: { GET: api.GET } }));

const MINUTE = 60_000;
const ME = { id: 1, name: "Test Admin", email: "admin@example.test", locale: "en", roles: [], permissions: [], two_factor_enabled: true, two_factor_setup_required: false };
const alive = (minutes = 30) => ({ data: { data: { ...ME, session: { idle_timeout_minutes: minutes } } }, response: { ok: true, status: 200 } });
const ended = (status = 401) => ({ error: { error: { code: "SESSION_EXPIRED", message: "", details: {} } }, response: { ok: false, status } });

/** Lets the clock run `ms` (the component looks every second) and the promises settle. */
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function show(minutes: number, logout = vi.fn().mockResolvedValue(undefined)) {
  const session = { ...testSession([], { session: { idle_timeout_minutes: minutes } }), logout };
  renderWithProviders(
    <AdminSessionProvider session={session}>
      <button>Page</button>
      <IdleWarning />
    </AdminSessionProvider>,
  );
  return { logout };
}

describe("idle warning (ux.md §3.8)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.GET.mockReset();
    clearAdminActivity();
    recordAdminActivity();
  });
  afterEach(() => {
    clearAdminActivity();
    vi.restoreAllMocks();
  });

  it("opens two minutes before the timeout, not earlier", async () => {
    show(30);
    await wait(27 * MINUTE + 59_000);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await wait(1000);
    expect(screen.getByRole("alertdialog", { name: "You are about to be signed out" })).toBeInTheDocument();
  });

  it("opens at minute 3 for the shortest timeout, 5 minutes", async () => {
    show(5);
    await wait(3 * MINUTE - 1000);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await wait(1000);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("puts the focus on Stay signed in and tells the minutes left in a polite region that changes every 30 seconds", async () => {
    show(30);
    await wait(28 * MINUTE);
    expect(screen.getByRole("button", { name: "Stay signed in" })).toHaveFocus();
    const region = within(screen.getByRole("alertdialog")).getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    const texts: string[] = [];
    for (let i = 0; i < 4; i++) {
      texts.push(region.textContent ?? "");
      await wait(30_000);
    }
    expect(texts).toEqual(["2 minutes left", "2 minutes left", "1 minute left", "1 minute left"]);
    // Between two steps the text does not change.
    const seen = region.textContent;
    await wait(29_000);
    expect(region.textContent).toBe(seen);
  });

  it("Stay signed in asks GET /admin/me without the poll header, and the dialog closes", async () => {
    api.GET.mockResolvedValue(alive());
    show(30);
    await wait(28 * MINUTE);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Stay signed in" }));
    await wait(0);
    expect(api.GET).toHaveBeenCalledTimes(1);
    const [path, init] = api.GET.mock.calls[0] as [string, { headers?: Record<string, string> } | undefined];
    expect(path).toBe("/v1/admin/me");
    expect(init?.headers?.[BACKGROUND_POLL_HEADER]).toBeUndefined();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("Stay signed in when the API has ended the session (the 12-hour maximum): no new try, no error, the redirect takes over", async () => {
    api.GET.mockResolvedValue(ended());
    show(30);
    await wait(28 * MINUTE);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Stay signed in" }));
    await wait(5000);
    expect(api.GET).toHaveBeenCalledTimes(1);
    expect(within(screen.getByRole("alertdialog")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the server cannot be reached, keeps the dialog and the focus, and lets the person try again", async () => {
    api.GET.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(alive());
    show(30);
    await wait(28 * MINUTE);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Stay signed in" }));
    await wait(0);
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent("We could not reach the server");
    expect(screen.getByRole("button", { name: "Stay signed in" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Stay signed in" }));
    await wait(0);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("Sign out uses the session's own sign-out", async () => {
    const { logout } = show(30);
    await wait(28 * MINUTE);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("at the timeout it asks GET /admin/me as a background poll, and asks again only every 30 seconds", async () => {
    api.GET.mockResolvedValue(alive());
    show(5);
    await wait(5 * MINUTE - 1000);
    expect(api.GET).not.toHaveBeenCalled();
    await wait(1000);
    expect(api.GET).toHaveBeenCalledTimes(1);
    const [path, init] = api.GET.mock.calls[0] as [string, { headers?: Record<string, string> }];
    expect(path).toBe("/v1/admin/me");
    expect(init.headers?.[BACKGROUND_POLL_HEADER]).toBe("1");
    await wait(29_000);
    expect(api.GET).toHaveBeenCalledTimes(1);
    await wait(1000);
    expect(api.GET).toHaveBeenCalledTimes(2);
  });

  it("at the timeout, an ended session (401) leaves the dialog to the redirect and asks nothing more", async () => {
    api.GET.mockResolvedValue(ended());
    show(5);
    await wait(5 * MINUTE);
    expect(api.GET).toHaveBeenCalledTimes(1);
    // The redirect (session.tsx) unmounts the panel on a 401; the warning itself never signs anyone back in.
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("another tab's activity closes it, and the dialog stays shut while the other tab goes on", async () => {
    show(30);
    await wait(28 * MINUTE);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    // A key that is none of its business changes nothing.
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: "something.else", newValue: String(Date.now()) }));
    });
    await wait(1000);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: String(Date.now()) }));
    });
    await wait(1000);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await wait(26 * MINUTE);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await wait(2 * MINUTE);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("works when localStorage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    show(5);
    await wait(3 * MINUTE);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("has no axe violation", async () => {
    show(5);
    await wait(3 * MINUTE);
    await expectNoAxeViolations("idle-warning-en");
  });

  it("speaks Arabic with the Arabic plural", async () => {
    const session = testSession([], { session: { idle_timeout_minutes: 5 } });
    renderWithProviders(
      <AdminSessionProvider session={session}>
        <IdleWarning />
      </AdminSessionProvider>,
      { locale: "ar" },
    );
    await wait(3 * MINUTE);
    expect(screen.getByRole("alertdialog", { name: "سيتم تسجيل خروجك قريبًا" })).toBeInTheDocument();
    expect(within(screen.getByRole("alertdialog")).getByRole("status")).toHaveTextContent("بقيت دقيقتان");
    expect(screen.getByRole("button", { name: "البقاء متصلًا" })).toHaveFocus();
    await expectNoAxeViolations("idle-warning-ar");
  });

});
