"use client";

import { hashKey, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AdminApiError } from "./client";

/*
 * Signed file links inside an answer (a case's attachments, a rating's photos: `url` with `url_expires_at`, valid 15
 * minutes) are read again BEFORE they expire, so a person who keeps a page open never meets a dead link (A7b §2.6, P5-Q95,
 * W0's "expires_at everywhere"). The refresh is a background poll of the page's own read (X-Background-Poll: 1): it is not
 * staff activity. A read that fails for a passing reason (no connection, a server error, a rate limit) leaves the page as
 * it is and is tried again shortly, also after the link has ended (the links come back with the first answer that
 * arrives); a refusal (the session ended, the role or the record changed) is left to the page's own reads. The link is
 * never kept anywhere but the cached answer.
 */

/** How long before `url_expires_at` the answer is read again. The links are hidden 30 s before it (EXPIRY_MARGIN_MS). */
export const LINK_REFRESH_LEAD_MS = 90_000;
/** A read is never scheduled sooner than this, so an already short link cannot start a loop of reads. */
const LINK_REFRESH_MIN_MS = 5_000;
/** A failed read is tried again after this long while the link still has time left, */
export const LINK_RETRY_MS = 15_000;
/** and after this long once it has ended (nothing on the page depends on it any more). */
export const LINK_RETRY_AFTER_END_MS = 60_000;

/** A failure worth another try: no answer, a timeout, a rate limit or a server error. */
function passing(error: unknown): boolean {
  if (!(error instanceof AdminApiError)) return true;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

/** The earliest expiry (ms) among the links that carry one, or null. */
export function soonestExpiry(expiries: readonly (string | null | undefined)[]): number | null {
  let soonest: number | null = null;
  for (const value of expiries) {
    const at = value ? Date.parse(value) : NaN;
    if (Number.isFinite(at) && (soonest === null || at < soonest)) soonest = at;
  }
  return soonest;
}

/**
 * Reads the page's answer again (`poll`, sent as a background poll) shortly before its earliest file link expires and puts
 * it in the cache, whose new links carry a new expiry that schedules the next read. While the tab is hidden nothing is
 * read; when it is shown again a link that is already close to its end is replaced at once.
 */
export function useFileLinkRefresh<T>(queryKey: QueryKey, poll: () => Promise<T>, expiries: readonly (string | null | undefined)[], enabled = true): void {
  const queryClient = useQueryClient();
  const latest = useRef({ queryKey, poll });
  useEffect(() => {
    latest.current = { queryKey, poll };
  });
  const keyHash = hashKey(queryKey);
  const soonest = soonestExpiry(expiries);

  useEffect(() => {
    if (!enabled || soonest === null || typeof document === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    let stopped = false;

    const refresh = async () => {
      if (done || document.visibilityState === "hidden") return;
      done = true;
      const { queryKey: key, poll: read } = latest.current;
      try {
        queryClient.setQueryData(key, await read());
      } catch (error) {
        // The page stays as it is (a link is not offered near its end). A passing failure is tried again; while the tab is
        // hidden the try waits for it to be shown (onVisibility).
        if (stopped || !passing(error)) return;
        done = false;
        timer = setTimeout(() => void refresh(), Date.now() < soonest ? LINK_RETRY_MS : LINK_RETRY_AFTER_END_MS);
      }
    };
    const dueIn = () => soonest - LINK_REFRESH_LEAD_MS - Date.now();
    const arm = () => {
      timer = setTimeout(() => void refresh(), Math.max(dueIn(), LINK_REFRESH_MIN_MS));
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden" || done) return;
      if (dueIn() <= 0) {
        if (timer !== null) clearTimeout(timer);
        void refresh();
      }
    };

    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      done = true;
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // The key's hash stands for the key; `poll` is read from the ref when the timer fires.
  }, [queryClient, keyHash, soonest, enabled]);
}
