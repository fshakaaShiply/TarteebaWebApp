import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LINK_REFRESH_LEAD_MS, soonestExpiry, useFileLinkRefresh } from "./fileLinks";

const KEY = ["admin", "quality", "cases", "detail", 7] as const;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

function setup(expiries: (string | null)[], poll: () => Promise<unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(KEY, { version: 1 });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(({ list }) => useFileLinkRefresh(KEY, poll, list), { wrapper, initialProps: { list: expiries } });
  return { client, ...hook };
}

describe("signed file links are read again before they expire (P5-Q95)", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("takes the earliest expiry among the links that have one", () => {
    expect(soonestExpiry([null, undefined, "2026-10-23T16:15:00+00:00", "2026-10-23T16:10:00+00:00", "not a date"])).toBe(Date.parse("2026-10-23T16:10:00+00:00"));
    expect(soonestExpiry([])).toBeNull();
    expect(soonestExpiry([null])).toBeNull();
  });

  it("reads the answer again once, a minute and a half before the earliest link ends, and puts it in the cache", async () => {
    const poll = vi.fn().mockResolvedValue({ version: 2 });
    const { client } = setup([at(15 * 60_000), at(10 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000 - LINK_REFRESH_LEAD_MS - 1000);
    });
    expect(poll).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(KEY)).toEqual({ version: 2 });
  });

  it("schedules the next read from the new links the answer brings, and none without any link", async () => {
    const poll = vi.fn().mockResolvedValue({ version: 2 });
    const { rerender } = setup([at(2 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    // The refreshed answer's links end in 15 minutes: nothing is read before that is close.
    rerender({ list: [at(15 * 60_000)] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    rerender({ list: [] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("reads nothing while the tab is hidden, and replaces a link that ended meanwhile as soon as it is shown again", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const poll = vi.fn().mockResolvedValue({ version: 2 });
    setup([at(5 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(poll).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("leaves the page as it is when the read fails", async () => {
    const poll = vi.fn().mockRejectedValue(new Error("offline"));
    const { client } = setup([at(2 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(KEY)).toEqual({ version: 1 });
  });
});
