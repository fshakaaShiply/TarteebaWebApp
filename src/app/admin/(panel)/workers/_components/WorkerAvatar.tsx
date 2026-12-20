"use client";

import clsx from "clsx";
import { EXPIRY_MARGIN_MS } from "@/components/admin/SignedFileLink";
import { useNow } from "@/lib/admin/hooks";

/**
 * The cleaner's approved photo (a short-lived signed URL of a private file: a plain <img>, never cached by us, no
 * referrer) or her initial. The image is decorative: her name is always written next to it. The link lasts 15 minutes
 * (`expiresAt`, A7b §2.6): the page reads its answer again before then, and a link that has ended (or is about to) is not
 * shown, so a failed refresh leaves her initial rather than a broken picture.
 */
export function WorkerAvatar({ name, url, expiresAt, size = "md", className }: { name: string; url?: string | null; expiresAt?: string | null; size?: "sm" | "md" | "lg"; className?: string }) {
  const now = useNow(30_000);
  const box = size === "lg" ? "size-20 text-3xl" : size === "sm" ? "size-8 text-sm" : "size-10 text-base";
  const ends = expiresAt ? Date.parse(expiresAt) : NaN;
  const usable = Boolean(url) && (!Number.isFinite(ends) || ends - EXPIRY_MARGIN_MS > now);
  if (url && usable) {
    // eslint-disable-next-line @next/next/no-img-element -- a private photo's signed URL expires and next/image would cache and proxy it
    return <img src={url} alt="" referrerPolicy="no-referrer" className={clsx("shrink-0 rounded-full object-cover", box, className)} />;
  }
  const initial = Array.from(name.trim())[0] ?? "";
  return (
    <span aria-hidden className={clsx("inline-flex shrink-0 items-center justify-center rounded-full bg-petrol-50 font-bold text-petrol-700", box, className)}>
      {initial}
    </span>
  );
}
