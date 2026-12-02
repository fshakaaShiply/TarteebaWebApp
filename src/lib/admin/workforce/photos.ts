import type { Worker } from "../types";

/**
 * The cleaner's photo link is signed for 15 minutes (`photo_url` with `photo_url_expires_at`, and the profile's
 * `photo.url` with `photo.url_expires_at`, A7b §2.6). The profile is read again before it ends; this puts the new links
 * in the profile the page holds. When the record is the same version, only the links are replaced, so the tabs' own
 * objects (and the edits started from them) are untouched; a profile that moved on is replaced whole, and the tabs'
 * version check (editVersion) tells an edit that started from the old one.
 */
export function withFreshPhoto(cached: Worker | undefined, fresh: Worker): Worker {
  if (!cached || cached.version !== fresh.version) return fresh;
  return {
    ...cached,
    photo_url: fresh.photo_url,
    photo_url_expires_at: fresh.photo_url_expires_at,
    photo: fresh.photo,
  };
}

/** The instant the profile's photo link ends, or null without one. */
export function photoExpiry(worker: Pick<Worker, "photo" | "photo_url_expires_at">): string | null {
  return worker.photo?.url_expires_at ?? worker.photo_url_expires_at ?? null;
}
