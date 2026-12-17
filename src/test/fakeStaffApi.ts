import type { StaffMe } from "@/lib/admin/types";

/*
 * The API as the idle warning meets it: GET /admin/me, the sign-out and empty lists behind the staff session's idle clock, with
 * the rules of the API's StaffIdleTimeout. A call restarts the clock unless it is a background poll (X-Background-Poll) or
 * reads /admin/alerts; past the timeout every call answers 401 SESSION_EXPIRED. The clock is performance.now(), which fake
 * timers move and vi.setSystemTime() does not: the server's time does not change with the computer's.
 *
 * The real client talks to it, so a test sees what the client records, not what a mock of it would:
 *
 *   const server = vi.hoisted(() => ({ fetch: (_: Request): Promise<Response> => Promise.reject(new Error("no server")) }));
 *   vi.mock("@/lib/admin/client", async (original) => {
 *     const real = await original<typeof import("@/lib/admin/client")>();
 *     return { ...real, adminApi: real.createAdminClient({ baseUrl: "http://web.test/backend/api", fetch: (r) => server.fetch(r) }) };
 *   });
 *   beforeEach(() => { vi.useFakeTimers({ now }); api = new FakeStaffApi(); server.fetch = api.fetch; });
 */

export type FakeCall = { method: string; path: string; poll: boolean; status: number };

const PERSON: StaffMe = {
  id: 1,
  name: "Test Admin",
  email: "admin@example.test",
  locale: "en",
  roles: [],
  permissions: [],
  session: { idle_timeout_minutes: 30 },
  two_factor_enabled: true,
  two_factor_setup_required: false,
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const refusal = (status: number, code: string) => json(status, { error: { code, message: "", details: {} } });

export class FakeStaffApi {
  readonly calls: FakeCall[] = [];
  /** Answers every call with this status and never sees it, as the web proxy does while the API restarts. */
  down: 502 | 503 | null = null;
  /** The session is over whatever the idle clock says (the 12-hour maximum, P6-S02). */
  over = false;
  private last = performance.now();
  private slept = 0;

  constructor(private readonly minutes = 30) {}

  /** Time that passed while this computer slept: its timers stood still, the server's clock did not. */
  sleep(ms: number) {
    this.slept += ms;
  }

  private now = () => performance.now() + this.slept;

  /** Whether the next call would still find a session. */
  get alive(): boolean {
    return !this.over && this.now() - this.last <= this.minutes * 60_000;
  }

  /** The GET /admin/me calls so far. */
  get meCalls(): FakeCall[] {
    return this.calls.filter((call) => call.path === "/v1/admin/me");
  }

  fetch = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname.replace(/^.*(?=\/v1\/)/, "");
    const poll = request.headers.has("X-Background-Poll");
    const response = this.answer(request.method, path, poll);
    this.calls.push({ method: request.method, path, poll, status: response.status });
    return response;
  };

  private answer(method: string, path: string, poll: boolean): Response {
    if (this.down !== null) return refusal(this.down, "BAD_GATEWAY");
    if (!this.alive) return refusal(401, "SESSION_EXPIRED");
    if (method !== "GET" || !(poll || path === "/v1/admin/alerts")) this.last = this.now();
    if (path === "/v1/admin/me") return json(200, { data: { ...PERSON, session: { idle_timeout_minutes: this.minutes } } });
    if (path === "/v1/admin/auth/logout") {
      this.over = true;
      return new Response(null, { status: 204 });
    }
    return json(200, { data: [], meta: { unread_count: 0, server_time: "2026-10-23T16:00:00Z", poll_seconds: 20 } });
  }
}
