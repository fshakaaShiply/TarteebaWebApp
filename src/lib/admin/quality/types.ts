import type { Ok, Schemas } from "../schemaTypes";

/*
 * A10 quality (Phase 5, slices W2 and W5a): the shapes of the Quality admin answers, taken from the generated schema (A7b
 * typed every one: the inbox row with its `version`, the case, the compensations, the ratings and the free-visit strip).
 * The lists below name each closed set of codes for the filters and the labels; they are checked against the schema.
 */

export type AdminCaseRow = Schemas["AdminCaseRowResource"];
export type AdminCaseDetail = Schemas["AdminCaseDetailResource"];

export const CASE_TYPES = ["complaint", "support", "rating_followup"] as const satisfies readonly AdminCaseRow["type"][];
export type CaseType = AdminCaseRow["type"];

export const CASE_STATUSES = ["open", "in_review", "awaiting_customer", "resolved", "closed"] as const satisfies readonly AdminCaseRow["status"][];
export type CaseStatus = AdminCaseRow["status"];

export const CASE_CATEGORIES = ["quality", "lateness", "conduct", "damage", "billing", "other"] as const satisfies readonly AdminCaseRow["category"][];
export type CaseCategory = AdminCaseRow["category"];

export const CASE_PRIORITIES = ["low", "medium", "high", "urgent"] as const satisfies readonly AdminCaseRow["priority"][];
export type CasePriority = AdminCaseRow["priority"];

export const CASE_OUTCOMES = ["upheld", "not_upheld", "partial"] as const satisfies readonly NonNullable<AdminCaseDetail["outcome"]>[];
export type CaseOutcome = NonNullable<AdminCaseDetail["outcome"]>;

export const CASE_SOURCES = ["app", "phone", "whatsapp", "admin", "rating"] as const satisfies readonly AdminCaseDetail["source"][];
export type CaseSource = AdminCaseDetail["source"];

/** The API types `close_reason` as text; these are its codes (quality §5.2). */
export const CLOSE_REASONS = ["resolved", "no_customer_reply", "customer_withdrew", "duplicate", "merged", "not_actionable", "account_closed"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export type Compensation = Schemas["CompensationResource"];
export const COMPENSATION_TYPES = ["none", "refund", "credit", "free_visit"] as const;
export type CompensationType = (typeof COMPENSATION_TYPES)[number];
/** A compensation row's type (never "none"). */
export type MoneyCompensationType = Compensation["type"];

export const COMPENSATION_STATUSES = ["pending_approval", "executed", "rejected", "cancelled", "failed"] as const satisfies readonly Compensation["status"][];
export type CompensationStatus = Compensation["status"];

export const SLA_STATES = ["on_track", "due_soon", "breached", "paused", "met", "none"] as const satisfies readonly AdminCaseRow["sla"]["state"][];
export type SlaState = AdminCaseRow["sla"]["state"];

export const CASE_STAFF_STATUSES = ["in_review", "awaiting_customer", "closed"] as const;

export type CaseSla = AdminCaseRow["sla"];

/** A file of a case or a rating: the link is temporary (15 minutes) and `url_expires_at` says when it dies. */
export type Attachment = AdminCaseDetail["attachments"][number];

export type CaseCompensationSummary = NonNullable<AdminCaseRow["compensation"]>;

export type CasesPage = Ok<"admin.quality.complaints.index">;
export type CaseCounts = CasesPage["meta"]["counts"];

export type CaseMessage = AdminCaseDetail["messages"][number];
export type CaseEvent = AdminCaseDetail["events"][number];

export type RefundDestination = NonNullable<Compensation["destination"]>;

export type CompensationOptions = NonNullable<AdminCaseDetail["compensation_options"]>;
export type CompensationOption = CompensationOptions["free_visit"];

export type CasePayment = NonNullable<AdminCaseDetail["payment"]>;
export type CaseBooking = NonNullable<AdminCaseDetail["booking"]>;
export type CaseRating = NonNullable<AdminCaseDetail["rating"]>;
export type CaseActions = AdminCaseDetail["actions"];
export type PendingResolution = NonNullable<AdminCaseDetail["pending_resolution"]>;

/** GET /admin/quality/assignees. */
export type Assignee = Ok<"admin.quality.assignees.index">["data"][number];
/** GET /admin/quality/workers (complaints.manage only): every worker by name, any employment status. */
export type QualityWorker = Ok<"admin.quality.workers.index">["data"][number];

export type CompensationsPage = Ok<"admin.quality.compensations.index">;

export type RatingRow = Schemas["AdminRatingResource"];
export type RatingDetail = Ok<"admin.quality.ratings.show">["data"];
export type RatingsPage = Ok<"admin.quality.ratings.index">;

export type FreeVisitAvailability = Ok<"admin.quality.complaints.free-visit.availability">;
export type FreeVisitSlot = FreeVisitAvailability["data"][number]["slots"][number];

/** The `quality` block of GET /admin/bookings/{id} (A03): `cases` is null for staff without complaints.manage. */
export type BookingQuality = {
  rating: { id: number; overall: number; is_low: boolean } | null;
  cases: { id: number; reference: string; type: CaseType; status: CaseStatus; status_label: AdminCaseRow["status_label"] }[] | null;
};
