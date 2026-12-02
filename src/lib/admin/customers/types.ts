import type { operations } from "@/lib/api/schema";
import type { Paginated } from "../types";
import type { Ok, Schemas } from "../schemaTypes";

/*
 * A07 customers and the privacy queue (slices W3 and W5a): every shape comes from the generated schema (A7b typed the privacy
 * request, the staff deletion impact and the OTP answer); the lists name the closed sets of codes the screens label.
 */

export type CustomerListItem = Schemas["AdminCustomerListItemResource"];
export type CustomerDetail = Schemas["AdminCustomerDetailResource"];
export type CustomerNote = Schemas["CustomerNoteResource"];
export type CustomerAddress = CustomerDetail["addresses"][number];
export type AdminAddress = Schemas["AdminAddressResource"];
export type CustomerConsents = CustomerDetail["consents"];
/** One of the profile's `links`: the owning module's own list, filtered to this customer (`params`). */
export type CustomerListLink = { list: string; path: string; params: Record<string, string> };
export type CustomerPage<T> = Paginated<T>;

export const CUSTOMER_STATUSES = ["active", "blocked", "pending_deletion", "deleted"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export const CUSTOMER_SORTS = ["recent", "name", "created"] as const;

export const PRIVACY_TYPES = ["export", "delete"] as const;
export type PrivacyType = (typeof PRIVACY_TYPES)[number];
export const PRIVACY_STATUSES = ["received", "scheduled", "processing", "completed", "expired", "cancelled", "failed"] as const;
export type PrivacyStatus = (typeof PRIVACY_STATUSES)[number];
export const PRIVACY_VERIFICATIONS = ["in_app_otp", "in_app_session", "registered_phone_call", "in_person", "written_request"] as const;
/** What staff can record when they file a request for a customer (A4b §3, P5-C24). */
export const STAFF_VERIFICATIONS = ["registered_phone_call", "in_person", "written_request"] as const;
export type StaffVerification = (typeof STAFF_VERIFICATIONS)[number];
/** Holds that keep a scheduled deletion waiting (`identity::privacy.waiting_on`). */
export const WAITING_ON_CODES = ["refund_processing", "payment_verifying", "payment_authorized", "wallet_balance", "compensation_pending", "open_booking"] as const;
/** Why a request failed (`identity::privacy.failure`). */
export const FAILURE_CODES = ["worker_lost", "blocked_hash_key_missing", "export_failed", "eraser_failed", "ledger_failed", "account_deleted"] as const;
/** Why a deletion cannot be filed or waits (`identity::privacy.blocking`, A4b §9). */
export const BLOCKING_CODES = ["visit_in_progress", "payment_verifying", "review_required", "cancel_review_pending", "wallet_balance", "open_booking", "open_subscription"] as const;

/** AdminPrivacyRequestResource (A4b §3; typed by A7b, P5-C155): the snapshot, the erasure log and the actions are typed. */
export type PrivacyRequest = Schemas["AdminPrivacyRequestResource"];
export type PrivacyPage = Ok<"admin.identity.privacy-requests.index">;

export type DeletionImpact = Ok<"admin.identity.customers.deletion-impact">["data"];
/**
 * GET /admin/customers/{ulid}/deletion-impact (staff print): what is open, so a deletion can be filed or must wait. Each
 * booking and subscription carries `link.path`, the admin WEB path of its page (`/admin/bookings/{id}`, A7b §2.3).
 */
export type DeletionImpactBooking = DeletionImpact["bookings"][number];
export type DeletionImpactSubscription = DeletionImpact["subscriptions"][number];

type DeletionBlockedAnswer = Extract<
  operations["admin.identity.customers.privacy-requests.store"]["responses"][409] extends { content: { "application/json": infer B } } ? B : never,
  { error: { code: "DELETION_BLOCKED" } }
>;
/** What stops a deletion: the impact's `blocking` entries and the 409 DELETION_BLOCKED `items` (which add the item's own link). */
export type DeletionBlocker = DeletionImpact["blocking"][number] & { link?: DeletionBlockedAnswer["error"]["details"]["items"][number]["link"] };

export type PrivacyOtp = Ok<"admin.identity.customers.privacy-requests.otp">["data"];

export type NoteStaff = CustomerNote["author"];
