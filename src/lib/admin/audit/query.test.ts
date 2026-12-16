import { describe, expect, it } from "vitest";
import {
  EMPTY_AUDIT_FILTERS,
  auditActorHref,
  auditApiQuery,
  auditExportFilters,
  auditFiltersFromParams,
  auditFiltersToParams,
  auditTrailHref,
  cleanCode,
  exportPeriod,
  groupActions,
  hasAuditFilters,
  isBoundedTextSearch,
  isRecordCode,
  isRequestCode,
  looksLikeReference,
  periodExceedsLimit,
  periodLimitDays,
  pickerBounds,
  rangeValid,
  searchValid,
  type AuditFilters,
} from "./query";

const read = (query: string) => auditFiltersFromParams(new URLSearchParams(query));
const base = (over: Partial<AuditFilters> = {}): AuditFilters => ({ ...EMPTY_AUDIT_FILTERS, ...over });

describe("audit filters in the URL", () => {
  it("reads every filter, the API's own names, and writes them back unchanged", () => {
    const query =
      "from=2026-10-01&to=2026-10-20&q=dima&actor_type=staff&actor_id=3&group=security&action=setting.updated&action=round.planned&subject_type=booking&subject_id=TRB-ABC123&request_id=01JDK3&page=2";
    const filters = read(query);
    expect(filters).toEqual({
      from: "2026-10-01",
      to: "2026-10-20",
      q: "dima",
      actor_type: "staff",
      actor_id: "3",
      group: "security",
      action: ["setting.updated", "round.planned"],
      subject_type: "booking",
      subject_id: "TRB-ABC123",
      request_id: "01JDK3",
      page: 2,
    });
    expect(auditFiltersToParams(filters).toString()).toBe(query);
  });

  it("accepts every record type the API lists, staff_user included, and a setting key as the record", () => {
    expect(read("subject_type=staff_user&subject_id=7")).toMatchObject({ subject_type: "staff_user", subject_id: "7" });
    expect(read("subject_type=setting&subject_id=auth.staff_idle_timeout_minutes")).toMatchObject({ subject_id: "auth.staff_idle_timeout_minutes" });
    expect(read("subject_type=customer&subject_id=C-000123")).toMatchObject({ subject_id: "C-000123" });
  });

  it("ignores malformed values instead of sending them", () => {
    const filters = read("from=2026-02-30&to=yesterday&actor_type=robot&group=A%20B&action=x%20y&subject_type=Booking%20%3B&subject_id=%27%3B--&request_id=a%20b&page=-3");
    expect(filters).toEqual(EMPTY_AUDIT_FILTERS);
    expect(hasAuditFilters(filters)).toBe(false);
  });

  it("ignores a record id without its type: the API filters by nothing then", () => {
    expect(read("subject_id=TRB-AB12CD")).toEqual(EMPTY_AUDIT_FILTERS);
    expect(hasAuditFilters(read("subject_id=TRB-AB12CD"))).toBe(false);
    expect(auditApiQuery(base({ subject_id: "41" }))).toEqual({ page: 1, per_page: 25 });
    expect(auditExportFilters(base({ subject_id: "41" }))).toEqual({});
    expect(auditApiQuery(base({ subject_type: "booking", subject_id: "41" }))).toMatchObject({ subject_type: "booking", subject_id: "41" });
  });

  it("exports what the list applies, with the actions as a JSON list", () => {
    const filters = base({ from: "2026-10-01", to: "2026-10-20", q: " dima ", actor_id: "5", action: ["a.b"], subject_type: "booking", subject_id: "41", page: 3 });
    expect(auditExportFilters(filters)).toEqual({ from: "2026-10-01", to: "2026-10-20", q: "dima", actor_id: "5", action: ["a.b"], subject_type: "booking", subject_id: "41" });
    expect(auditExportFilters(base({ q: "x" }))).toEqual({});
  });

  it("drops the invisible marks of a pasted reference, and knows what a record or a request id looks like", () => {
    expect(cleanCode("\u200e\u2066 TRB-AB12CD\u2069 ")).toBe("TRB-AB12CD");
    expect(isRecordCode("auth.staff_idle_timeout_minutes")).toBe(true);
    expect(isRecordCode("TRB-AB12/")).toBe(false);
    expect(isRecordCode("حجز")).toBe(false);
    expect(isRequestCode("01JDK3-REQ_1")).toBe(true);
    expect(isRequestCode("a.b")).toBe(false);
  });

  it("leaves empty filters and page 1 out of the URL", () => {
    expect(auditFiltersToParams(base()).toString()).toBe("");
    expect(auditFiltersToParams(base({ q: "   ", page: 1 })).toString()).toBe("");
  });

  it("sends the API query with action[] and without empty or too-short values", () => {
    expect(auditApiQuery(base({ action: ["a.b", "c.d"], q: " x ", from: "2026-10-01", page: 3 }), 25)).toEqual({
      page: 3,
      per_page: 25,
      from: "2026-10-01",
      "action[]": ["a.b", "c.d"],
    });
    expect(auditApiQuery(base({ q: " dima " }))).toMatchObject({ q: "dima" });
    expect(searchValid("a")).toBe(false);
    expect(searchValid("")).toBe(true);
    expect(searchValid(" ab ")).toBe(true);
  });

  it("builds the links other pages use", () => {
    expect(auditTrailHref("booking", 41)).toBe("/admin/audit?subject_type=booking&subject_id=41");
    expect(auditTrailHref("setting", "auth.staff_idle_timeout_minutes")).toBe("/admin/audit?subject_type=setting&subject_id=auth.staff_idle_timeout_minutes");
    // No actor_type: what a driver does is written under another one than what the office does.
    expect(auditActorHref(3)).toBe("/admin/audit?actor_id=3");
    // What a link writes, the page reads back.
    expect(read(auditTrailHref("staff_user", 5).split("?")[1])).toMatchObject({ subject_type: "staff_user", subject_id: "5" });
  });

  it("checks the date range", () => {
    expect(rangeValid({ from: "2026-10-02", to: "2026-10-01" })).toBe(false);
    expect(rangeValid({ from: "2026-10-01", to: "" })).toBe(true);
  });
});

describe("the 31-day limit of a text search (L-W1-01)", () => {
  it("applies to plain text with no record and no request, and only then", () => {
    expect(isBoundedTextSearch(base({ q: "dima" }))).toBe(true);
    expect(periodLimitDays(base({ q: "dima" }))).toBe(31);
    expect(periodLimitDays(base())).toBe(366);
    expect(periodLimitDays(base({ q: "dima", subject_type: "booking", subject_id: "41" }))).toBe(366);
    expect(periodLimitDays(base({ q: "dima", request_id: "01JDK3" }))).toBe(366);
    // A record type alone does not anchor the list.
    expect(periodLimitDays(base({ q: "dima", subject_type: "booking" }))).toBe(31);
    // One character is not searched.
    expect(periodLimitDays(base({ q: "d" }))).toBe(366);
  });

  it("does not limit a reference, a ULID or a setting key", () => {
    for (const q of ["TRB-AB12CD", "inv-2026-000318", "C-000123", "01JDK3M8Q0Z7WXYABCDEFGHJKM", "auth.staff_idle_timeout_minutes"]) {
      expect(looksLikeReference(q), q).toBe(true);
      expect(periodLimitDays(base({ q })), q).toBe(366);
    }
    expect(looksLikeReference("dima.khalid")).toBe(true); // shaped like a key: the API decides, and says so with 422 if it is text
    expect(looksLikeReference("Dima Khalid")).toBe(false);
  });

  it("limits the date pickers to the days the API accepts", () => {
    const today = "2026-12-16";
    expect(pickerBounds(base({ q: "dima", from: "2026-12-01" }), today)).toEqual({ fromMin: "2026-11-16", fromMax: today, toMin: "2026-12-01", toMax: "2026-12-31" });
    expect(pickerBounds(base({ q: "dima", to: "2026-10-31" }), today)).toMatchObject({ fromMin: "2026-10-01", fromMax: "2026-10-31" });
    expect(pickerBounds(base({ from: "2026-01-01" }), today).toMax).toBe("2027-01-01");
  });

  it("bounds the start by today while no end is chosen: the API reads up to today then", () => {
    const today = "2026-12-16";
    expect(pickerBounds(base({ q: "dima" }), today)).toEqual({ fromMin: "2026-11-16", fromMax: today, toMin: undefined, toMax: undefined });
    expect(pickerBounds(base(), today)).toEqual({ fromMin: "2025-12-16", fromMax: today, toMin: undefined, toMax: undefined });
    // The test clock's day in Dubai when none is given.
    expect(pickerBounds(base({ q: "dima" })).fromMin).toBe("2026-09-23");
  });

  it("knows when a chosen period is too long", () => {
    expect(periodExceedsLimit(base({ q: "dima", from: "2026-10-01", to: "2026-10-31" }))).toBe(false);
    expect(periodExceedsLimit(base({ q: "dima", from: "2026-10-01", to: "2026-11-01" }))).toBe(true);
    expect(periodExceedsLimit(base({ from: "2026-01-01", to: "2027-01-01" }))).toBe(false);
    expect(periodExceedsLimit(base({ from: "2026-01-01", to: "2027-01-02" }))).toBe(true);
  });
});

describe("the period an export starts with", () => {
  it("takes the one on screen, else today back to the longest the filters allow", () => {
    expect(exportPeriod(base({ from: "2026-10-01", to: "2026-10-05" }), "2026-09-01", "2026-09-07", "2026-12-16")).toEqual({ from: "2026-10-01", to: "2026-10-05" });
    expect(exportPeriod(base(), "2026-12-10", "2026-12-16", "2026-12-16")).toEqual({ from: "2026-12-10", to: "2026-12-16" });
    expect(exportPeriod(base({ subject_type: "booking", subject_id: "41" }), null, null, "2026-12-16")).toEqual({ from: "2025-12-16", to: "2026-12-16" });
    expect(exportPeriod(base({ q: "dima" }), null, null, "2026-12-16")).toEqual({ from: "2026-11-16", to: "2026-12-16" });
  });
});

describe("groupActions", () => {
  it("groups the actions under the API's group labels, in the API's order", () => {
    const actions = [
      { code: "a", label: "A", group: "settings", virtual: false },
      { code: "b", label: "B", group: "bookings", virtual: false },
      { code: "c", label: "C", group: "settings", virtual: true },
    ];
    expect(groupActions(actions, new Map([["settings", "Settings"], ["bookings", "Bookings"]])).map((g) => [g.label, g.actions.map((a) => a.code)])).toEqual([
      ["Settings", ["a", "c"]],
      ["Bookings", ["b"]],
    ]);
  });
});
