import type { AuditChange, AuditDetail, AuditFilterOptions, AuditList, AuditRow } from "@/lib/admin/audit/types";

/* Shapes as GET /admin/audit-logs, /admin/audit-logs/{id} and /admin/audit-logs/filters answer them (API A3 contract §3, English). */

export const settingRow: AuditRow = {
  id: 9812,
  created_at: "2026-10-23T12:31:00Z",
  created_at_local: "2026-10-23 16:31",
  actor: { type: "staff", id: 4, name: "Dima", label: "Dima", link: { list: "staff_user", path: "/api/v1/admin/staff-users/4", params: {} }, erased: false },
  action: "setting.updated",
  stored_action: "setting.updated",
  action_label: "Setting changed",
  group: "settings",
  group_label: "Settings",
  variant: "updated",
  subject: {
    type: "setting",
    type_label: "Setting",
    id: "17",
    label: "Staff sign-out after inactivity (minutes)",
    reference: "auth.staff_idle_timeout_minutes",
    link: { list: "settings", path: "/api/v1/admin/settings", params: { group: "auth" } },
    missing: false,
    erased: false,
  },
  summary: { before: "Value 30", after: "Value 20 · Reason: Asked by management" },
  reason: "Asked by management",
  reason_erased: false,
  has_diff: true,
  request_id: "01JDK3REQ",
};

export const customerRow: AuditRow = {
  ...settingRow,
  id: 9811,
  created_at: "2026-10-23T11:00:00Z",
  actor: { type: "system", id: null, name: null, label: "System", link: null, erased: false },
  action: "customer.blocked",
  stored_action: "customer.blocked",
  action_label: "Customer blocked",
  group: "customers",
  group_label: "Customers and privacy",
  subject: { type: "customer", type_label: "Customer", id: "9", label: "C-000123, erased", reference: "C-000123", link: null, missing: false, erased: true },
  summary: { before: null, after: "Reason: Removed at the customer's request" },
  reason: null,
  reason_erased: true,
};

export function page(rows: AuditRow[], meta: Partial<AuditList["meta"]> = {}): AuditList {
  return {
    data: rows,
    meta: { current_page: 1, per_page: 25, total: rows.length, last_page: 1, from: "2026-10-17", to: "2026-10-23", resolved: null, ...meta },
  };
}

export const options: AuditFilterOptions = {
  actions: [
    { code: "setting.updated", label: "Setting changed", group: "settings", virtual: false },
    { code: "booking.cancelled", label: "Booking cancelled", group: "bookings", virtual: false },
    { code: "booking.cancel_review_declined", label: "Cancellation request declined", group: "bookings", virtual: true },
    { code: "round.planned", label: "Round planned", group: "schedule", virtual: true },
  ],
  groups: [
    { key: "bookings", label: "Bookings" },
    { key: "schedule", label: "Scheduling and assignment" },
    { key: "settings", label: "Settings" },
    { key: "security", label: "Security log" },
  ],
  subject_types: [
    { key: "booking", label: "Booking" },
    { key: "setting", label: "Setting" },
    { key: "staff_user", label: "Staff member" },
  ],
  staff: [
    { id: 4, name: "Dima", status: "active" },
    { id: 5, name: "Omar", status: "suspended" },
  ],
};

const value = (text: string, format: AuditChange["before"] extends infer V ? (V extends { format: infer F } ? F : never) : never, raw: unknown = text) => ({ raw, text, format });

export const changes: AuditChange[] = [
  { path: "price_fils", label: "Price", kind: "changed", before: value("AED 240.00", "money", 24000), after: value("AED 250.50", "money", 25050) },
  { path: "contact.phone", label: "Phone", kind: "added", before: null, after: value("******6543", "masked") },
  { path: "notes", label: "Notes", kind: "removed", before: value("Call first", "text"), after: null },
  {
    path: "roles",
    label: "Roles",
    kind: "changed",
    before: value("a, b", "list", ["a", "b"]),
    after: value("b, c", "list", ["b", "c"]),
    added: ["c"],
    removed: ["a"],
  },
  { path: "zone_id", label: "Zone", kind: "changed", before: value("Dubai Marina", "reference", 3), after: { ...value("Business Bay", "reference", 4), link: { list: "zone", path: "/api/v1/admin/zones/4", params: {} } } },
  { path: "mystery.field", label: "mystery.field", kind: "changed", before: value("1", "text"), after: value("2", "text") },
  { path: "contact.city", label: "City", kind: "unchanged", before: value("Dubai", "text"), after: value("Dubai", "text") },
];

export const detail: AuditDetail = {
  ...settingRow,
  changes,
  truncated: false,
  before_raw: { contact: { phone: null, city: "Dubai" }, price_fils: 24000 },
  after_raw: { contact: { phone: "******6543", city: "Dubai" }, price_fils: 25050 },
  technical: { ip: "203.0.113.9", user_agent: "Mozilla/5.0 (test)", request_id: "01JDK3REQ", same_request_count: 3 },
};
