import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ACTIVITY_KEY, adminApi, clearAdminActivity, lastAdminActivity, recordAdminActivity } from "@/lib/admin/client";
import { AdminSessionProvider } from "@/lib/admin/session";
import { expectNoAxeViolations } from "@/test/axe";
import { FakeStaffApi } from "@/test/fakeStaffApi";
import { renderWithProviders, testSession } from "@/test/render";
import { IdleWarning } from "./IdleWarning";

// The real client in front of a small API with the idle rule of the real one: the test sees the headers each call carries (the
// poll header is the point) and what the client makes of each answer. AdminPanel.test.tsx runs it inside the panel.
const server = vi.hoisted(() => ({ fetch: (request: Request): Promise<Response> => Promise.reject(new Error(`no server for ${request.url}`)) }));
vi.mock("@/lib/admin/client", async (original) => {
  const real = await original<typeof import("@/lib/admin/client")>();
  return { ...real, adminApi: real.createAdminClient({ baseUrl: "http://web.test/backend/api", fetch: (request) => server.fetch(request) }) };
});

const NOW = Date.parse("2026-10-23T16:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Lets the clock run `ms` (the component looks every second) and the promises settle. */
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

let api: FakeStaffApi;

/** The panel's dialog for a person who acted just now, in a session of `minutes` on the server. */
function show(minutes: number, logout = vi.fn().mockResolvedValue(undefined), locale: "ar" | "en" = "en") {
  api = new FakeStaffApi(minutes);
  server.fetch = api.fetch;
  const session = { ...testSession([], { session: { idle_timeout_minutes: minutes } }), logout };
  renderWithProviders(
    <AdminSessionProvider session={session}>
      <button>Page</button>
      <IdleWarning />
    </AdminSessionProvider>,
    { locale },
  );
  return { logout };
}

const dialog = () => screen.queryByRole("alertdialog");

async function press(name: string) {
  // The clock stands still but for this: user-event waits on a timer of its own.
  vi.setTimerTickMode("interval");
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name }));
  vi.setTimerTickMode("manual");
  await wait(0);
}

/** A call the person starts on some page. */
async function actOnPage() {
  await act(async () => {
    await adminApi.GET("/v1/admin/settings");
  });
}

describe("idle warning (ux.md §3.8)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    clearAdminActivity();
    recordAdminActivity();
  });
  afterEach(() => {
    clearAdminActivity();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("opens two minutes before the timeout, not earlier", async () => {
    show(30);
    await wait(27 * MINUTE + 59_000);
    expect(dialog()).not.toBeInTheDocument();
    await wait(1000);
    expect(screen.getByRole("alertdialog", { name: "You are about to be signed out" })).toBeInTheDocument();
  });

  it("opens at minute 3 for the shortest timeout, 5 minutes", async () => {
    show(5);
    await wait(3 * MINUTE - 1000);
    expect(dialog()).not.toBeInTheDocument();
    await wait(1000);
    expect(dialog()).toBeInTheDocument();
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
      // Between two steps the text does not change.
      await wait(29_000);
      expect(region.textContent).toBe(texts[i]);
      await wait(1000);
    }
    expect(texts).toEqual(["2 minutes left", "2 minutes left", "1 minute left", "1 minute left"]);
  });

  it("Stay signed in asks GET /admin/me without the poll header: the session starts over and the dialog closes", async () => {
    show(30);
    await wait(29 * MINUTE);
    await press("Stay signed in");
    expect(api.calls).toEqual([{ method: "GET", path: "/v1/admin/me", poll: false, status: 200 }]);
    expect(dialog()).not.toBeInTheDocument();
    // The server's clock agrees: 28 minutes later the session lives and the next warning comes.
    await wait(28 * MINUTE - 5000);
    expect(dialog()).not.toBeInTheDocument();
    await wait(7000);
    expect(dialog()).toBeInTheDocument();
    expect(api.alive).toBe(true);
  });

  it("Stay signed in when the API has ended the session (the 12-hour maximum): no new try, no error, the redirect takes over", async () => {
    show(30);
    await wait(28 * MINUTE);
    api.over = true;
    await press("Stay signed in");
    await wait(5000);
    expect(api.calls).toHaveLength(1);
    expect(within(screen.getByRole("alertdialog")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the server cannot be reached, keeps the dialog and the focus, and lets the person try again", async () => {
    show(30);
    await wait(28 * MINUTE);
    server.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
    await press("Stay signed in");
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent("We could not reach the server");
    expect(screen.getByRole("button", { name: "Stay signed in" })).toHaveFocus();
    server.fetch = api.fetch;
    await press("Stay signed in");
    expect(dialog()).not.toBeInTheDocument();
  });

  it.each([502, 503] as const)("a %i while the API restarts did not extend the session: the dialog stays with the error", async (status) => {
    show(30);
    await wait(28 * MINUTE);
    api.down = status;
    await press("Stay signed in");
    await wait(2000);
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent("We could not reach the server");
    expect(screen.getByRole("button", { name: "Stay signed in" })).toHaveFocus();
    api.down = null;
    await press("Stay signed in");
    expect(dialog()).not.toBeInTheDocument();
    expect(api.alive).toBe(true);
  });

  it("a failed call on a page does not put the warning off", async () => {
    show(30);
    await wait(20 * MINUTE);
    api.down = 502;
    await actOnPage();
    api.down = null;
    await wait(8 * MINUTE);
    expect(dialog()).toBeInTheDocument();
    expect(api.alive).toBe(true);
  });

  it("forgets the error of an earlier warning once the person was active again", async () => {
    show(30);
    await wait(28 * MINUTE);
    api.down = 502;
    await press("Stay signed in");
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toBeInTheDocument();
    api.down = null;
    // Another tab went on working.
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: String(Date.now()) }));
    });
    expect(dialog()).not.toBeInTheDocument();
    await wait(28 * MINUTE + 2000);
    expect(within(screen.getByRole("alertdialog")).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Sign out uses the session's own sign-out", async () => {
    const { logout } = show(30);
    await wait(28 * MINUTE);
    await press("Sign out");
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("at the timeout it asks GET /admin/me as a background poll, and asks again only every 30 seconds", async () => {
    show(5);
    // The API saw activity this tab did not (another browser profile of the same session).
    await wait(4 * MINUTE);
    await server.fetch(new Request("http://web.test/backend/api/v1/admin/settings"));
    api.calls.length = 0;
    await wait(MINUTE - 1000);
    expect(api.calls).toEqual([]);
    await wait(1000);
    const poll = { method: "GET", path: "/v1/admin/me", poll: true, status: 200 };
    expect(api.calls).toEqual([poll]);
    await wait(29_000);
    expect(api.calls).toEqual([poll]);
    await wait(1000);
    expect(api.calls).toEqual([poll, poll]);
    // The question itself kept nothing alive.
    await wait(4 * MINUTE);
    expect(api.alive).toBe(false);
  });

  it("at the timeout, an ended session (401) leaves the dialog to the redirect and asks nothing more", async () => {
    show(5);
    await wait(4 * MINUTE);
    api.over = true;
    await wait(MINUTE);
    expect(api.calls).toEqual([{ method: "GET", path: "/v1/admin/me", poll: true, status: 401 }]);
    // The redirect (session.tsx) unmounts the panel on a 401; the warning itself never signs anyone back in.
    expect(dialog()).toBeInTheDocument();
    await wait(5 * MINUTE);
    expect(api.calls).toHaveLength(1);
  });

  it("another tab's activity closes it, and the dialog stays shut while the other tab goes on", async () => {
    show(30);
    await wait(28 * MINUTE);
    expect(dialog()).toBeInTheDocument();
    // A key that is none of its business changes nothing.
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: "something.else", newValue: String(Date.now()) }));
    });
    await wait(1000);
    expect(dialog()).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: String(Date.now()) }));
    });
    await wait(1000);
    expect(dialog()).not.toBeInTheDocument();
    await wait(26 * MINUTE);
    expect(dialog()).not.toBeInTheDocument();
    await wait(2 * MINUTE);
    expect(dialog()).toBeInTheDocument();
  });

  describe("when the computer's clock is wrong", () => {
    it("set back while the person is idle: the idle time so far still counts", async () => {
      show(30);
      await wait(20 * MINUTE);
      vi.setSystemTime(Date.now() - 2 * HOUR);
      await wait(8 * MINUTE - 5000);
      expect(dialog()).not.toBeInTheDocument();
      await wait(7000);
      expect(dialog()).toBeInTheDocument();
      expect(api.alive).toBe(true);
    });

    it("set back between two actions: the second one is the last activity", async () => {
      show(30);
      await wait(5 * MINUTE);
      vi.setSystemTime(Date.now() - 2 * HOUR);
      await actOnPage();
      await wait(28 * MINUTE - 5000);
      expect(dialog()).not.toBeInTheDocument();
      await wait(7000);
      expect(dialog()).toBeInTheDocument();
      expect(api.alive).toBe(true);
    });

    it("a stamp from the future in localStorage (a reload after the clock was set back) does not hold the warning shut", async () => {
      clearAdminActivity();
      window.localStorage.setItem(ADMIN_ACTIVITY_KEY, String(NOW + 24 * HOUR));
      expect(lastAdminActivity()).toBeNull();
      show(30);
      await wait(28 * MINUTE);
      expect(dialog()).toBeInTheDocument();
    });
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
    expect(dialog()).toBeInTheDocument();
  });

  it("has no axe violation", async () => {
    show(5);
    await wait(3 * MINUTE);
    vi.useRealTimers();
    await expectNoAxeViolations("idle-warning-en");
  });

  it("speaks Arabic with the Arabic plural", async () => {
    show(5, undefined, "ar");
    await wait(3 * MINUTE);
    expect(screen.getByRole("alertdialog", { name: "سيتم تسجيل خروجك قريبًا" })).toBeInTheDocument();
    expect(within(screen.getByRole("alertdialog")).getByRole("status")).toHaveTextContent("بقيت دقيقتان");
    expect(screen.getByRole("button", { name: "البقاء متصلًا" })).toHaveFocus();
    vi.useRealTimers();
    await expectNoAxeViolations("idle-warning-ar");
  });
});
