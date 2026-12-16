import { describe, expect, it } from "vitest";
import { dashboardHref, dashboardTarget } from "./dashboard";
import { linkHref, linkTarget, trailingId, withQuery } from "./links";
import type { DashboardLink } from "./types";

const link = (list: string, path: string, params: DashboardLink["params"] = {}): DashboardLink => ({ list, path, params });

describe("links (P6-A44): the API's {list, path, params} as an admin web route", () => {
  it("keeps the names the overview uses, through dashboard.ts", () => {
    const l = link("booking", "/api/v1/admin/bookings/12");
    expect(dashboardHref(l)).toBe("/admin/bookings/12");
    expect(dashboardTarget(l)).toBe(linkTarget(l));
    expect(dashboardHref(l)).toBe(linkHref(l));
  });

  it("opens the pages of the audit log's subjects", () => {
    const cases: [DashboardLink, string][] = [
      [link("booking", "/api/v1/admin/bookings/41"), "/admin/bookings/41"],
      [link("subscription", "/api/v1/admin/subscriptions/8"), "/admin/subscriptions/8"],
      [link("payment", "/api/v1/admin/payments/9"), "/admin/finance/payments/9"],
      [link("invoice", "/api/v1/admin/invoices/5"), "/admin/finance/invoices/5"],
      [link("credit_note", "/api/v1/admin/credit-notes/6"), "/admin/finance/credit-notes/6"],
      [link("complaint", "/api/v1/admin/complaints/3"), "/admin/quality/3"],
      [link("reconciliation_run", "/api/v1/admin/reconciliation/runs/2"), "/admin/finance/reconciliation/2"],
      [link("worker", "/api/v1/admin/workers/14"), "/admin/workers/14"],
      [link("customer", "/api/v1/admin/customers/01JDK3M8Q0Z7WXYABCDEFGHJKM"), "/admin/customers/01JDK3M8Q0Z7WXYABCDEFGHJKM"],
      [link("staff_user", "/api/v1/admin/staff-users/3"), "/admin/users?user=3"],
      [link("roles", "/api/v1/admin/roles", { role: "finance_manager" }), "/admin/users?tab=roles"],
      [link("role", "/api/v1/admin/roles"), "/admin/users?tab=roles"],
      [link("settings", "/api/v1/admin/settings", { group: "auth" }), "/admin/settings"],
      [link("setting", "/api/v1/admin/settings"), "/admin/settings"],
      [link("zone", "/api/v1/admin/zones/3"), "/admin/zones"],
      [link("service", "/api/v1/admin/services/4"), "/admin/catalog/services/4"],
      [link("vehicle", "/api/v1/admin/vehicles/2"), "/admin/fleet/vehicles"],
      [link("driver", "/api/v1/admin/drivers/2"), "/admin/fleet/drivers"],
      [link("round", "/api/v1/admin/rounds/9"), "/admin/trips"],
      [link("notification_template", "/api/v1/admin/notification-templates/12"), "/admin/settings/notifications/12"],
      [link("content_page", "/api/v1/admin/pages/5"), "/admin/settings/pages/5"],
      [link("faq", "/api/v1/admin/faq"), "/admin/settings/faq"],
      [link("slot_template", "/api/v1/admin/slot-templates/1"), "/admin/scheduling/slots"],
      [link("privacy_requests", "/api/v1/admin/privacy-requests/4"), "/admin/customers/privacy-requests"],
      [link("incentive_posting", "/api/v1/admin/incentive-postings/7"), "/admin/finance/incentive-postings/7"],
      [link("capacity", "/api/v1/admin/capacity", { date: "2026-12-02", zone_id: 3 }), "/admin/capacity?date=2026-12-02&zone_id=3"],
    ];
    for (const [l, href] of cases) expect(linkHref(l), `${l.list} ${l.path}`).toBe(href);
  });

  it("gives no link for an unknown list, a path without its id, or a missing link", () => {
    expect(linkHref(link("something_new", "/api/v1/admin/x/1"))).toBeNull();
    expect(linkHref(link("booking", "/api/v1/admin/bookings"))).toBeNull();
    expect(linkHref(link("customer", "/api/v1/admin/customers/12"))).toBeNull();
    expect(linkHref(null)).toBeNull();
    expect(linkHref(undefined)).toBeNull();
  });

  it("builds queries in a stable order without empty values", () => {
    expect(withQuery("/admin/x", { b: 2, a: "1", c: "", d: null, e: false, f: true })).toBe("/admin/x?a=1&b=2&f=1");
    expect(trailingId("/api/v1/admin/bookings/12/")).toBe(12);
    expect(trailingId("/api/v1/admin/bookings/x")).toBeNull();
  });
});
