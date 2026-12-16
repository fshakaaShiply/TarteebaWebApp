import { describe, expect, it, vi } from "vitest";
import { createAdminClient } from "../client";
import { auditApiQuery, EMPTY_AUDIT_FILTERS } from "./query";

// The generated client's own serialization of the audit list's query: `action[]` is sent once per action.
describe("GET /admin/audit-logs through the typed client", () => {
  it("repeats action[] per action and sends the other filters as plain parameters", async () => {
    const urls: string[] = [];
    const fetch = vi.fn(async (req: Request) => {
      urls.push(req.url);
      return new Response(JSON.stringify({ data: [], meta: {} }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const client = createAdminClient({ baseUrl: "http://web.test/backend/api", fetch, csrfUrl: "http://web.test/backend/sanctum/csrf-cookie", getLocale: () => "en" });
    const query = auditApiQuery({ ...EMPTY_AUDIT_FILTERS, action: ["booking.cancel_review_declined", "round.planned"], subject_type: "staff_user", subject_id: "7", q: "dima" });
    await client.GET("/v1/admin/audit-logs", { params: { query: query as never } });
    const url = new URL(urls[0]);
    expect(url.pathname).toBe("/backend/api/v1/admin/audit-logs");
    expect(url.searchParams.getAll("action[]")).toEqual(["booking.cancel_review_declined", "round.planned"]);
    expect(url.searchParams.get("subject_type")).toBe("staff_user");
    expect(url.searchParams.get("subject_id")).toBe("7");
    expect(url.searchParams.get("q")).toBe("dima");
    expect(url.searchParams.get("per_page")).toBe("25");
  });
});
