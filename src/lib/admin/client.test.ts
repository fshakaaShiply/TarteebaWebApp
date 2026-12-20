import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_ACTIVITY_KEY,
  AdminApiError,
  BACKGROUND_POLL_HEADER,
  backgroundPoll,
  clearAdminActivity,
  createAdminClient,
  createAdminFetch,
  createAdminUpload,
  lastAdminActivity,
  onAdminActivity,
  parseErrorEnvelope,
  readCookie,
  recordAdminActivity,
  unwrap,
  type AdminAuthEvent,
} from "./client";

const ORIGIN = "http://web.test";
const CSRF_URL = `${ORIGIN}/backend/sanctum/csrf-cookie`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function clearCookies() {
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
}

type Seen = { url: string; method: string; headers: Headers; body: string };

function recorder(handler: (req: Request, seen: Seen[]) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetch = vi.fn(async (req: Request) => {
    const body = req.method === "GET" ? "" : await req.clone().text();
    seen.push({ url: req.url, method: req.method, headers: req.headers, body });
    return handler(req, seen);
  });
  return { fetch, seen };
}

describe("createAdminFetch", () => {
  beforeEach(clearCookies);
  afterEach(clearCookies);

  it("sends Accept-Language and no XSRF header on reads, without fetching the CSRF cookie", async () => {
    const { fetch, seen } = recorder(() => json({ data: {} }));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en" });

    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/me`));

    expect(seen).toHaveLength(1);
    expect(seen[0].headers.get("Accept-Language")).toBe("en");
    expect(seen[0].headers.get("Accept")).toBe("application/json");
    expect(seen[0].headers.get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(seen[0].headers.has("X-XSRF-TOKEN")).toBe(false);
  });

  it("fetches the CSRF cookie before the first mutation and sends the decoded token", async () => {
    const { fetch, seen } = recorder((req) => {
      if (req.url === CSRF_URL) {
        document.cookie = "XSRF-TOKEN=abc%3D%3D; path=/";
        return new Response(null, { status: 204 });
      }
      return json({ data: { ok: true } });
    });
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar" });

    await adminFetch(
      new Request(`${ORIGIN}/backend/api/v1/admin/auth/login`, {
        method: "POST",
        body: JSON.stringify({ email: "a@b.c" }),
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(seen.map((s) => s.url)).toEqual([CSRF_URL, `${ORIGIN}/backend/api/v1/admin/auth/login`]);
    expect(seen[1].headers.get("X-XSRF-TOKEN")).toBe("abc==");
    expect(seen[1].headers.get("Accept-Language")).toBe("ar");
    expect(seen[1].body).toBe(JSON.stringify({ email: "a@b.c" }));
  });

  it("reuses an existing XSRF cookie without another csrf-cookie request", async () => {
    document.cookie = "XSRF-TOKEN=tok%2Bone; path=/";
    const { fetch, seen } = recorder(() => json({ data: {} }));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar" });

    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/auth/logout`, { method: "POST" }));

    expect(seen).toHaveLength(1);
    expect(seen[0].headers.get("X-XSRF-TOKEN")).toBe("tok+one");
  });

  it("shares one csrf-cookie request between concurrent mutations", async () => {
    const { fetch, seen } = recorder((req) => {
      if (req.url === CSRF_URL) {
        document.cookie = "XSRF-TOKEN=t1; path=/";
        return new Response(null, { status: 204 });
      }
      return json({ data: {} });
    });
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar" });

    await Promise.all([
      adminFetch(new Request(`${ORIGIN}/backend/api/v1/a`, { method: "POST" })),
      adminFetch(new Request(`${ORIGIN}/backend/api/v1/b`, { method: "DELETE" })),
    ]);

    expect(seen.filter((s) => s.url === CSRF_URL)).toHaveLength(1);
  });

  it("refreshes the token and retries once with the same body after a 419", async () => {
    document.cookie = "XSRF-TOKEN=old; path=/";
    let posts = 0;
    const { fetch, seen } = recorder((req) => {
      if (req.url === CSRF_URL) {
        document.cookie = "XSRF-TOKEN=new; path=/";
        return new Response(null, { status: 204 });
      }
      posts += 1;
      return posts === 1 ? json({ message: "CSRF token mismatch." }, 419) : json({ data: { saved: true } });
    });
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar" });

    const response = await adminFetch(
      new Request(`${ORIGIN}/backend/api/v1/admin/settings/x`, { method: "PUT", body: '{"value":1}' }),
    );

    expect(response.status).toBe(200);
    const writes = seen.filter((s) => s.url !== CSRF_URL);
    expect(writes.map((s) => s.headers.get("X-XSRF-TOKEN"))).toEqual(["old", "new"]);
    expect(writes[1].body).toBe('{"value":1}');
  });

  it("reports 401 and TWO_FACTOR_SETUP_REQUIRED to the session handler", async () => {
    const events: AdminAuthEvent[] = [];
    const responses = [
      json({ error: { code: "SESSION_EXPIRED", message: "x", details: {} } }, 401),
      json({ error: { code: "TWO_FACTOR_SETUP_REQUIRED", message: "x", details: {} } }, 403),
      json({ error: { code: "FORBIDDEN", message: "x", details: {} } }, 403),
    ];
    const { fetch } = recorder(() => responses.shift()!);
    const adminFetch = createAdminFetch({
      fetch,
      csrfUrl: CSRF_URL,
      getLocale: () => "ar",
      onAuthEvent: (e) => events.push(e),
    });

    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/me`));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/settings`));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/staff-users`));

    expect(events).toEqual([
      { type: "unauthenticated", code: "SESSION_EXPIRED" },
      { type: "two_factor_setup_required" },
    ]);
  });

  it("sends X-Background-Poll on a timer-driven read only, never on a write", async () => {
    document.cookie = "XSRF-TOKEN=t; path=/";
    const { fetch, seen } = recorder(() => json({ data: {} }));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en" });

    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/dashboard/summary`, { headers: backgroundPoll(true) }));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/dashboard/summary`, { headers: backgroundPoll(false) }));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/alerts/read-all`, { method: "POST", headers: backgroundPoll(true) }));

    expect(seen.map((s) => s.headers.get(BACKGROUND_POLL_HEADER))).toEqual(["1", null, null]);
  });

  it("a background poll answered 401 SESSION_EXPIRED goes to sign-in like any other request", async () => {
    const events: AdminAuthEvent[] = [];
    const { fetch } = recorder(() => json({ error: { code: "SESSION_EXPIRED", message: "x", details: {} } }, 401));
    const client = createAdminClient({ baseUrl: `${ORIGIN}/backend/api`, fetch, getLocale: () => "en", onAuthEvent: (e) => events.push(e) });

    const error = await unwrap(client.GET("/v1/admin/dashboard/alerts", { headers: backgroundPoll(true) })).catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 401, code: "SESSION_EXPIRED" });
    expect(events).toEqual([{ type: "unauthenticated", code: "SESSION_EXPIRED" }]);
  });

  it("does not treat sign-in endpoint answers as an ended session", async () => {
    const onAuthEvent = vi.fn();
    document.cookie = "XSRF-TOKEN=t; path=/";
    const { fetch } = recorder(() => json({ error: { code: "UNAUTHENTICATED", message: "", details: {} } }, 401));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar", onAuthEvent });

    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/admin/auth/logout`, { method: "POST" }));

    expect(onAuthEvent).not.toHaveBeenCalled();
  });
});

describe("parseErrorEnvelope", () => {
  it("reads code, message and details", () => {
    expect(
      parseErrorEnvelope(423, {
        error: { code: "ACCOUNT_LOCKED", message: "Locked", details: { retry_after_seconds: 840 } },
      }),
    ).toEqual({ code: "ACCOUNT_LOCKED", message: "Locked", details: { retry_after_seconds: 840 } });
  });

  it("falls back to a status code for non-envelope bodies", () => {
    expect(parseErrorEnvelope(500, "<html>")).toEqual({ code: "HTTP_500", message: "", details: {} });
    expect(parseErrorEnvelope(419, { message: "CSRF token mismatch." }).code).toBe("CSRF_MISMATCH");
    expect(parseErrorEnvelope(422, { error: { code: "X", details: [] } })).toEqual({
      code: "X",
      message: "",
      details: {},
    });
  });
});

describe("AdminApiError", () => {
  it("exposes field errors and retry-after seconds", () => {
    const error = new AdminApiError(422, {
      code: "VALIDATION_FAILED",
      message: "Check the fields",
      details: { fields: { email: ["The email is taken."], roles: "Pick a role." }, retry_after_seconds: 30 },
    });
    expect(error.fieldErrors).toEqual({ email: ["The email is taken."], roles: ["Pick a role."] });
    expect(error.retryAfterSeconds).toBe(30);
    expect(new AdminApiError(500, { code: "HTTP_500", message: "", details: {} }).fieldErrors).toEqual({});
  });
});

describe("createAdminClient + unwrap", () => {
  beforeEach(clearCookies);

  it("returns the data envelope on success", async () => {
    const { fetch, seen } = recorder(() => json({ data: { id: 1, name: "Lina" } }));
    const client = createAdminClient({ baseUrl: `${ORIGIN}/backend/api`, fetch, getLocale: () => "en" });

    const body = await unwrap<{ data: { id: number; name: string } }>(client.GET("/v1/admin/me"));

    expect(body.data.name).toBe("Lina");
    expect(seen[0].url).toBe(`${ORIGIN}/backend/api/v1/admin/me`);
    expect(seen[0].headers.get("Accept-Language")).toBe("en");
  });

  it("throws AdminApiError with the parsed envelope", async () => {
    document.cookie = "XSRF-TOKEN=t; path=/";
    const { fetch } = recorder(() =>
      json({ error: { code: "TWO_FACTOR_REQUIRED", message: "Enter the code", details: {} } }, 422),
    );
    const client = createAdminClient({ baseUrl: `${ORIGIN}/backend/api`, fetch, getLocale: () => "en" });

    const error = await unwrap(
      client.POST("/v1/admin/auth/login", { body: { email: "a@b.c", password: "x" } }),
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AdminApiError);
    expect(error).toMatchObject({ status: 422, code: "TWO_FACTOR_REQUIRED", message: "Enter the code" });
  });

  it("turns a failed request into a NETWORK_ERROR", async () => {
    const client = createAdminClient({
      baseUrl: `${ORIGIN}/backend/api`,
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
      getLocale: () => "ar",
    });

    await expect(unwrap(client.GET("/v1/admin/me"))).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
  });
});

describe("readCookie", () => {
  it("finds a cookie by exact name", () => {
    expect(readCookie("XSRF-TOKEN", "a=1; XSRF-TOKEN=x%3D; XSRF-TOKEN2=y")).toBe("x%3D");
    expect(readCookie("missing", "a=1")).toBeNull();
  });
});

describe("adminUpload (the shared multipart helper)", () => {
  beforeEach(clearCookies);
  afterEach(clearCookies);

  const csrfThen = (answer: () => Response) => (req: Request) => {
    if (req.url === CSRF_URL) {
      document.cookie = "XSRF-TOKEN=tok%3D; path=/";
      return new Response(null, { status: 204 });
    }
    return answer();
  };
  const formWithFile = () => {
    const form = new FormData();
    form.append("type", "visa");
    form.append("file", new File(["%PDF-1.4 test"], "visa.pdf", { type: "application/pdf" }));
    return form;
  };

  it("posts the form with the CSRF token and the UI language, leaving the multipart type to the browser", async () => {
    const { fetch, seen } = recorder(csrfThen(() => json({ data: { id: 7 } }, 201)));
    const upload = createAdminUpload({ fetch, csrfUrl: CSRF_URL, getLocale: () => "ar", baseUrl: `${ORIGIN}/backend/api` });

    const answer = await upload<{ data: { id: number } }>("/v1/admin/workers/12/documents", formWithFile(), { headers: { "Idempotency-Key": "k1", "Content-Type": "application/json" } });

    expect(answer).toEqual({ data: { id: 7 } });
    const sent = seen.find((s) => s.url.endsWith("/documents"))!;
    expect(sent.method).toBe("POST");
    expect(sent.url).toBe(`${ORIGIN}/backend/api/v1/admin/workers/12/documents`);
    expect(sent.headers.get("X-XSRF-TOKEN")).toBe("tok=");
    expect(sent.headers.get("Accept-Language")).toBe("ar");
    expect(sent.headers.get("Idempotency-Key")).toBe("k1");
    // The multipart boundary is the browser's: a forced JSON type is dropped.
    expect(sent.headers.get("Content-Type")).toMatch(/^multipart\/form-data; boundary=/);
    // (jsdom's File is not undici's, so only the field's presence is checked here.)
    expect(sent.body).toContain('name="file"');
    expect(sent.body).toContain('name="type"');
  });

  it("retries once after a 419 with a fresh token, sending the same file again", async () => {
    let attempts = 0;
    const { fetch, seen } = recorder(
      csrfThen(() => {
        attempts += 1;
        return attempts === 1 ? json({ error: { code: "CSRF_MISMATCH", message: "", details: {} } }, 419) : json({ data: { id: 8 } }, 201);
      }),
    );
    const upload = createAdminUpload({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en", baseUrl: `${ORIGIN}/backend/api` });
    await expect(upload("/v1/admin/workers/12/documents", formWithFile())).resolves.toEqual({ data: { id: 8 } });
    const posts = seen.filter((s) => s.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toContain('name="file"');
    expect(posts[1]!.body).toContain('name="type"');
  });

  it("throws the API's error envelope as an AdminApiError", async () => {
    const { fetch } = recorder(
      csrfThen(() => json({ error: { code: "VALIDATION_FAILED", message: "Bad file", details: { fields: { file: ["Too large"] } } } }, 422)),
    );
    const upload = createAdminUpload({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en", baseUrl: `${ORIGIN}/backend/api` });
    const error = await upload("/v1/admin/workers/12/documents", formWithFile()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminApiError);
    expect(error).toMatchObject({ status: 422, code: "VALIDATION_FAILED" });
    expect((error as AdminApiError).fieldErrors).toEqual({ file: ["Too large"] });
  });

  it("answers null for an empty success and reports a lost connection as NETWORK_ERROR", async () => {
    const empty = recorder(csrfThen(() => new Response(null, { status: 204 })));
    await expect(createAdminUpload({ fetch: empty.fetch, csrfUrl: CSRF_URL, baseUrl: `${ORIGIN}/backend/api` })("/v1/admin/x", formWithFile())).resolves.toBeNull();

    const lost = vi.fn(async (req: Request) => {
      if (req.url === CSRF_URL) {
        document.cookie = "XSRF-TOKEN=t; path=/";
        return new Response(null, { status: 204 });
      }
      throw new TypeError("Failed to fetch");
    });
    const error = await createAdminUpload({ fetch: lost, csrfUrl: CSRF_URL, baseUrl: `${ORIGIN}/backend/api` })("/v1/admin/x", formWithFile()).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("tells the session about a 401, like every admin call", async () => {
    const events: AdminAuthEvent[] = [];
    const { fetch } = recorder(csrfThen(() => json({ error: { code: "SESSION_EXPIRED", message: "", details: {} } }, 401)));
    const upload = createAdminUpload({ fetch, csrfUrl: CSRF_URL, baseUrl: `${ORIGIN}/backend/api`, onAuthEvent: (e) => events.push(e) });
    await expect(upload("/v1/admin/x", formWithFile())).rejects.toMatchObject({ status: 401, code: "SESSION_EXPIRED" });
    expect(events).toEqual([{ type: "unauthenticated", code: "SESSION_EXPIRED" }]);
  });

  it("lets a cancelled upload through as an abort, and refuses a path without a slash", async () => {
    const controller = new AbortController();
    const { fetch } = recorder(
      csrfThen(() => {
        throw new DOMException("aborted", "AbortError");
      }),
    );
    const upload = createAdminUpload({ fetch, csrfUrl: CSRF_URL, baseUrl: `${ORIGIN}/backend/api` });
    controller.abort();
    await expect(upload("/v1/admin/x", formWithFile(), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(upload("v1/admin/x", formWithFile())).rejects.toThrow(/starts with a slash/);
  });
});

describe("the activity clock the idle warning reads (ux.md §3.8)", () => {
  const get = (path: string, init?: RequestInit) => new Request(`${ORIGIN}/backend/api/v1/admin/${path}`, init);
  const NOW = Date.parse("2026-10-23T16:00:00Z");
  beforeEach(() => {
    // Held still: a recorded time is compared with "now".
    vi.useFakeTimers({ now: NOW });
    clearAdminActivity();
    document.cookie = "XSRF-TOKEN=t; path=/";
  });
  afterEach(() => {
    clearAdminActivity();
    clearCookies();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("counts a read the person started and a write, not a background poll, and not a 401", async () => {
    let status = 200;
    const { fetch } = recorder(() => json({ data: {} }, status));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en" });
    expect(lastAdminActivity()).toBeNull();

    await adminFetch(get("dashboard/summary", { headers: backgroundPoll(true) }));
    expect(lastAdminActivity()).toBeNull();

    await adminFetch(get("me"));
    const first = lastAdminActivity();
    expect(first).toBe(NOW);

    vi.setSystemTime(NOW + 5 * 60_000);
    await adminFetch(get("dashboard/summary", { headers: backgroundPoll(true) }));
    expect(lastAdminActivity()).toBe(first);
    // A write asks with the poll header dropped: it counts.
    await adminFetch(get("alerts/read-all", { method: "POST", headers: backgroundPoll(true) }));
    expect(lastAdminActivity()).toBe(Date.now());
    const written = lastAdminActivity();

    vi.setSystemTime(Date.now() + 60_000);
    status = 401;
    await adminFetch(get("me"));
    expect(lastAdminActivity()).toBe(written);
  });

  // A failed answer does not prove the API counted the call: 502 and 503 can be the web proxy's own (the API is down), and a
  // warning held back by them never comes before the sign-out.
  it.each([403, 409, 419, 422, 429, 500, 502, 503, 504])("does not count an answer of %i, to a read or to a write", async (status) => {
    const { fetch } = recorder((req) => (req.url === CSRF_URL ? new Response(null, { status: 204 }) : json({ error: { code: "X", message: "", details: {} } }, status)));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en" });
    await adminFetch(get("me"));
    await adminFetch(get("settings/x", { method: "PUT", body: "{}" }));
    expect(lastAdminActivity()).toBeNull();
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBeNull();
  });

  it("does not count a lost connection", async () => {
    const adminFetch = createAdminFetch({ fetch: () => Promise.reject(new TypeError("Failed to fetch")), csrfUrl: CSRF_URL, getLocale: () => "en" });
    await expect(adminFetch(get("me"))).rejects.toThrow();
    expect(lastAdminActivity()).toBeNull();
  });

  it("does not count what the API does not count either: the bell's list without the header, and the public endpoints", async () => {
    const { fetch } = recorder(() => json({ data: {} }));
    const adminFetch = createAdminFetch({ fetch, csrfUrl: CSRF_URL, getLocale: () => "en" });
    await adminFetch(get("alerts?page=1"));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/public/config`));
    await adminFetch(new Request(`${ORIGIN}/backend/api/v1/public/zones/check`, { method: "POST", body: "{}" }));
    expect(lastAdminActivity()).toBeNull();
    // Marking one read is the person's own action.
    await adminFetch(get("alerts/9/read", { method: "POST" }));
    expect(lastAdminActivity()).toBe(NOW);
  });

  it("drops a stamp from before the computer's clock was set back, its own, a stored one and another tab's", () => {
    const heard: number[] = [];
    const stop = onAdminActivity((at) => heard.push(at));
    recordAdminActivity();
    const back = NOW - 2 * 60 * 60_000;
    vi.setSystemTime(back);
    // Both this tab's memory and localStorage hold a time two hours ahead.
    expect(lastAdminActivity()).toBeNull();
    recordAdminActivity();
    expect(lastAdminActivity()).toBe(back);
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBe(String(back));

    window.localStorage.setItem(ADMIN_ACTIVITY_KEY, String(NOW));
    expect(lastAdminActivity()).toBe(back);
    // Another tab acted just now, whatever its stamp says.
    vi.setSystemTime(back + 1000);
    window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: String(NOW) }));
    expect(heard).toEqual([NOW, back, back + 1000]);
    stop();
  });

  it("is shared through localStorage and heard through the storage event", () => {
    const heard: number[] = [];
    const stop = onAdminActivity((at) => heard.push(at));
    recordAdminActivity(1000);
    expect(window.localStorage.getItem(ADMIN_ACTIVITY_KEY)).toBe("1000");
    window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: "5000" }));
    window.dispatchEvent(new StorageEvent("storage", { key: ADMIN_ACTIVITY_KEY, newValue: "junk" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "9000" }));
    expect(heard).toEqual([1000, 5000]);
    expect(lastAdminActivity()).toBe(5000);
    // An older stamp never moves the clock back.
    recordAdminActivity(2000);
    expect(lastAdminActivity()).toBe(5000);
    stop();
    recordAdminActivity(7000);
    expect(heard).toEqual([1000, 5000, 5000]);
  });

  it("keeps working in memory when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => recordAdminActivity(1234)).not.toThrow();
    expect(lastAdminActivity()).toBe(1234);
  });
});
