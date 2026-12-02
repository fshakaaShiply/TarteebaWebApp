import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminApiError } from "./client";
import { LINK_REFRESH_LEAD_MS, LINK_RETRY_AFTER_END_MS, LINK_RETRY_MS, soonestExpiry, useFileLinkRefresh } from "./fileLinks";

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

  it("leaves the page as it is when the read fails, and tries again shortly until an answer arrives", async () => {
    const poll = vi.fn().mockRejectedValueOnce(AdminApiError.network()).mockRejectedValueOnce(new AdminApiError(503, { code: "SERVICE_UNAVAILABLE", message: "", details: {} })).mockResolvedValue({ version: 2 });
    const { client } = setup([at(2 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(KEY)).toEqual({ version: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINK_RETRY_MS - 1000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(poll).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(KEY)).toEqual({ version: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINK_RETRY_MS);
    });
    expect(poll).toHaveBeenCalledTimes(3);
    expect(client.getQueryData(KEY)).toEqual({ version: 2 });
    // The answer is in: nothing more is read while its links (the same expiry here) have not been replaced.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it("keeps trying, less often, once the link has ended, and brings the links back with the first answer", async () => {
    const poll = vi.fn().mockRejectedValue(AdminApiError.network());
    const { client } = setup([at(2 * 60_000)], poll);
    // The first read 30 s in, then every 15 s while the link lasts: 30, 45, 60, 75, 90, 105 and 120 s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000);
    });
    expect(poll).toHaveBeenCalledTimes(7);
    // The link has ended: the next try waits a minute.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINK_RETRY_AFTER_END_MS - 1000);
    });
    expect(poll).toHaveBeenCalledTimes(7);
    poll.mockResolvedValue({ version: 2 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(poll).toHaveBeenCalledTimes(8);
    expect(client.getQueryData(KEY)).toEqual({ version: 2 });
  });

  it("waits for the tab to be shown before trying a failed read again", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const poll = vi.fn().mockRejectedValueOnce(AdminApiError.network()).mockResolvedValue({ version: 2 });
    setup([at(2 * 60_000)], poll);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(poll).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it("does not try again after a refusal (the session ended, the record is gone), nor after the page closed", async () => {
    const refused = vi.fn().mockRejectedValue(new AdminApiError(404, { code: "NOT_FOUND", message: "", details: {} }));
    const first = setup([at(2 * 60_000)], refused);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(refused).toHaveBeenCalledTimes(1);
    first.unmount();

    let fail: (e: unknown) => void = () => {};
    const pending = vi.fn(() => new Promise((_, reject) => (fail = reject)));
    const second = setup([at(2 * 60_000)], pending);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(pending).toHaveBeenCalledTimes(1);
    second.unmount();
    await act(async () => {
      fail(AdminApiError.network());
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(pending).toHaveBeenCalledTimes(1);
  });
});
