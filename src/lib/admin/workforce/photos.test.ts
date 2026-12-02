import { describe, expect, it } from "vitest";
import { worker } from "@/test/workforceFixtures";
import type { Worker } from "../types";
import { photoExpiry, withFreshPhoto } from "./photos";

const link = (n: number) => ({ photo_url: `https://files.test/p.jpg?sig=${n}`, photo_url_expires_at: `2026-10-23T16:${10 + n}:00+00:00` });

describe("the profile's photo link", () => {
  it("replaces only the links when the profile is the same version, keeping every other field the page holds", () => {
    const cached = worker({ ...link(1), display_name: "Maria S.", version: 4 });
    const fresh = worker({ ...link(2), display_name: "Another name the API sent", version: 4, photo: { url: link(2).photo_url, url_expires_at: link(2).photo_url_expires_at, approved_at: null, approved_by: null } });
    const merged = withFreshPhoto(cached, fresh);
    expect(merged.photo_url).toBe(link(2).photo_url);
    expect(merged.photo_url_expires_at).toBe(link(2).photo_url_expires_at);
    expect(merged.photo?.url_expires_at).toBe(link(2).photo_url_expires_at);
    expect(merged.display_name).toBe("Maria S.");
  });

  it("takes the fresh profile whole when its version moved, or when nothing is cached", () => {
    const fresh = worker({ ...link(2), version: 5 });
    expect(withFreshPhoto(worker({ ...link(1), version: 4 }), fresh)).toBe(fresh);
    expect(withFreshPhoto(undefined, fresh)).toBe(fresh);
  });

  it("reads the expiry from the profile's photo first, then the list's field", () => {
    expect(photoExpiry({ photo: { url: "u", url_expires_at: "2026-10-23T16:30:00+00:00", approved_at: null, approved_by: null }, photo_url_expires_at: "2026-10-23T16:20:00+00:00" })).toBe("2026-10-23T16:30:00+00:00");
    expect(photoExpiry({ photo_url_expires_at: "2026-10-23T16:20:00+00:00" })).toBe("2026-10-23T16:20:00+00:00");
    expect(photoExpiry({ photo: null, photo_url_expires_at: null })).toBeNull();
  });
});

describe("the photo fields come from the generated WorkerResource (P5-X65)", () => {
  it("requires both links' expiry on Worker, so a renamed or dropped field fails typecheck instead of silently never refreshing", () => {
    // @ts-expect-error photo_url_expires_at is required on every WorkerResource (null without a photo).
    const listRow: Pick<Worker, "photo_url" | "photo_url_expires_at"> = { photo_url: "https://files.test/p.jpg" };
    // @ts-expect-error the profile's photo carries url_expires_at too.
    const profilePhoto: NonNullable<Worker["photo"]> = { url: "https://files.test/p.jpg", approved_at: null, approved_by: null };
    expect(photoExpiry({ ...listRow, photo_url_expires_at: null, photo: { ...profilePhoto, url_expires_at: null } })).toBeNull();
  });
});
