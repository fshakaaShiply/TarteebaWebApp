import type { DynamicKey } from "@/test/keyUsageCheck";
import { CODE_MESSAGES } from "@/lib/admin/errors";
import { BOOKING_FORM_ERRORS } from "@/lib/admin/bookings/forms";
import { CUSTOMER_ERROR_CODES, INVALID_STATES, REQUIRED_PROOFS } from "@/lib/admin/customers/errors";
import { BLOCKING_CODES } from "@/lib/admin/customers/types";
import { FINANCE_ERROR_CODES, PAIR_REASONS } from "@/lib/admin/finance/errors";
import { LEGAL_ERROR_CODES } from "@/lib/admin/legal/errors";
import { ADMIN_NAV } from "@/lib/admin/nav";
import { NOT_ALLOWED_REASONS, QUALITY_ERROR_CODES, UNAVAILABLE_REASONS } from "@/lib/admin/quality/errors";
import { HISTORY_LABELS } from "@/lib/admin/subscriptions/history";
import { USERS_ERROR_CODES } from "@/lib/admin/users/errors";
import { WAITLIST_ERROR_CODES, WORKFORCE_ERROR_CODES } from "@/lib/admin/workforce/errors";

/*
 * Message calls whose key the type checker cannot list (P6-U05): the key is built at run time from an API value, a
 * zod message or a table. src/messages/keyUsage.test.ts fails on any other call it cannot resolve, and on an entry here
 * that no call uses any more or that the type checker settles by itself (a union wider than what the screen can show is
 * narrowed where it is declared, not listed here). A lookup guarded by `t.has(key)` needs no entry (a key without words
 * shows its fallback); one whose words must not go missing unseen has one all the same. Entries are written for what the
 * code does today.
 *
 * Every entry lists every value, and the test looks each one up in both languages with the figures the call passes. Where
 * the code owns the list (an error-code table, the navigation) the entry imports it, so a new value without words fails
 * the test. Where the API sends plain text, the values are written here with the API class that names them.
 */

export type { DynamicKey };

const navKeys = [...new Set(ADMIN_NAV.flatMap((m) => [m.labelKey, ...(m.children ?? []).map((c) => c.labelKey)]))];

const FORM = "the schemas of bookings/forms.ts give these messages only (their `issue` takes a BookingFormError)";
const API_CODE = "the API's error code, checked against the code list the module owns; the cases above the call word the codes that name figures";

const group = (name: string, values: readonly string[], reason: string): DynamicKey => ({ group: name, values, reason });
const keys = (values: readonly string[], reason: string, handledBefore?: readonly string[]): DynamicKey => ({ group: "", values, reason, handledBefore });

/** The codes of A08's routes that admin.subscriptions.errors words; any other reads as the shared admin error. */
const SUBSCRIPTION_CODES = [
  "PAYMENT_RESULT_UNKNOWN", "PAYMENT_VERIFYING", "PAYMENT_NOT_CAPTURABLE", "CAPACITY_NOT_HELD", "PRIMARY_WORKER_REQUIRED", "WORKER_NOT_ASSIGNABLE", "SAME_WORKER",
  "STALE_VERSION", "TERMS_CHANGED", "VISIT_LOCKED", "SKIP_NOT_ALLOWED", "SKIP_LIMIT_REACHED", "NOT_SKIPPED", "SLOT_FULL", "SLOT_CLOSED", "FREEZE_NOT_ALLOWED", "FREEZE_EXISTS",
  "FREEZE_DATES_INVALID", "FREEZE_TOO_LONG", "FREEZE_EMPTY", "NOT_FROZEN", "RESCHEDULE_NOT_ALLOWED", "VISIT_NOT_SCHEDULED_YET", "SERIES_DATE_TAKEN",
  "RESCHEDULE_REQUEST_NOT_PENDING", "RESCHEDULE_PRICE_HIGHER", "SERIES_PRICE_HIGHER", "PATTERN_UNCHANGED", "DAYS_COUNT_MISMATCH", "REST_DAYS_COUNT_MISMATCH",
  "WEEKDAY_NOT_ALLOWED", "SLOT_NOT_AVAILABLE_FOR_SERVICE", "PRICE_NOT_AVAILABLE", "DATE_OUT_OF_RANGE", "NOT_LIVE_OUT", "DAY_NOT_EDITABLE", "RESOURCE_CONFLICT",
  "CAPACITY_SHORTFALL", "CANCEL_REVIEW_PENDING", "CANCEL_REVIEW_NOT_PENDING", "REFUND_PERMISSION_REQUIRED", "REFUND_AMOUNT_INVALID", "RENEWAL_NOT_DUE",
  "RENEWAL_IN_PROGRESS", "VISIT_IN_PROGRESS", "INVALID_STATE",
];

/** "<file under src>::<callee>(<key argument as written>)". */
export const DYNAMIC_KEYS: Record<string, DynamicKey> = {
  // --- navigation and page titles
  "app/admin/_components/metadata.ts::t(key)": keys(navKeys, "the page title key every caller of navMetadata passes: the navigation's labelKey values"),
  "app/admin/_components/ModuleStub.tsx::nav(titleKey)": keys(navKeys, "the stub's title key is a navigation labelKey"),
  "app/admin/_components/SideNav.tsx::t(item.labelKey)": keys(navKeys, "the navigation's own labelKey values (src/lib/admin/nav.ts)"),
  "app/admin/_components/SideNav.tsx::t(access.labelKey)": keys(navKeys, "the navigation's own labelKey values (src/lib/admin/nav.ts)"),

  // --- error describers (src/lib/admin/*/errors.ts)
  "lib/admin/errors.ts::t(key)": keys(Object.values(CODE_MESSAGES), "CODE_MESSAGES maps each API error code to a key of admin.errors"),
  "lib/admin/customers/errors.ts::t(error.code)": keys(CUSTOMER_ERROR_CODES, API_CODE),
  "lib/admin/customers/errors.ts::t(`invalidState.${status}`)": group("invalidState", INVALID_STATES, "the customer status the API names in INVALID_STATE, tested against INVALID_STATES before the call"),
  "lib/admin/customers/errors.ts::t(`verificationRequired.${proof}`)": group("verificationRequired", REQUIRED_PROOFS, "the proof the API names in VERIFICATION_REQUIRED, tested against REQUIRED_PROOFS before the call"),
  "lib/admin/finance/errors.ts::t(error.code)": keys(FINANCE_ERROR_CODES, API_CODE, [
    "SETTLEMENT_FILE_TOO_LARGE",
    "SETTLEMENT_DATE_MISMATCH",
    "OPEN_REFUND_EXISTS",
    "REFUND_AMOUNT_INVALID",
    "WALLET_BALANCE_INSUFFICIENT",
    "EXPORT_TOO_LARGE",
    "EXPORT_PERIOD_TOO_LONG",
  ]),
  "lib/admin/finance/errors.ts::t(`refundStatus.${status}`)": { group: "refundStatus", schema: "RefundStatus", reason: "the status of the open refund the API names in OPEN_REFUND_EXISTS" },
  "lib/admin/finance/errors.ts::t(`PAIRED_ITEM_INVALID_${reason}`)": keys(PAIR_REASONS.map((r) => `PAIRED_ITEM_INVALID_${r}`), "PAIR_REASONS is the closed list of reasons the code accepts"),
  "lib/admin/legal/errors.ts::t(error.code)": keys(LEGAL_ERROR_CODES, API_CODE, ["VERSION_LABEL_TAKEN", "PLACEHOLDER_UNKNOWN", "FAQ_LIMIT_REACHED"]),
  "lib/admin/quality/errors.ts::t(error.code)": keys(QUALITY_ERROR_CODES, API_CODE, [
    "COMPENSATION_AMOUNT_INVALID",
    "REFUND_AMOUNT_INVALID",
    "WORKERS_OUT_OF_RANGE",
    "TOO_MANY_PENDING_UPLOADS",
    "TOO_MANY_OPEN_CASES",
  ]),
  "lib/admin/quality/errors.ts::t(`unavailable.${reason}`)": group("unavailable", UNAVAILABLE_REASONS, "the reasons the API gives for a compensation type that cannot be used, tested against the list before the call"),
  "lib/admin/quality/errors.ts::t(`notAllowed.${reason}`)": group("notAllowed", NOT_ALLOWED_REASONS, "the reasons the API gives for a refused complaint, tested against the list before the call"),
  "lib/admin/subscriptions/errors.ts::t(`dayNotEditable.${reason}`)": group("dayNotEditable", ["not_in_contract", "rest", "dropped", "past", "started", "not_applicable", "listed_holiday", "date_taken"], "the reasons of DAY_NOT_EDITABLE (API: ChangeLiveOutDays::refusal)"),
  "lib/admin/subscriptions/errors.ts::t(`freezeNotAllowed.${reason}`)": group("freezeNotAllowed", ["live_out", "package"], "the reasons of FREEZE_NOT_ALLOWED (API: FreezeSubscription)"),
  "lib/admin/subscriptions/errors.ts::t(`codes.${error.code}`)": group("codes", SUBSCRIPTION_CODES, "the API's error code; a code without words here reads as the shared admin error"),
  "lib/admin/users/errors.ts::t(error.code)": keys(USERS_ERROR_CODES, API_CODE, ["ROLE_IN_USE", "ROLES_LIMIT_REACHED"]),
  "lib/admin/workforce/errors.ts::t(error.code)": {
    byNamespace: {
      "admin.workers.errors": {
        group: "",
        values: WORKFORCE_ERROR_CODES,
        handledBefore: ["ATTENDANCE_DATE_INVALID", "AMOUNT_OUT_OF_RANGE", "PERIOD_INVALID", "PERIOD_NOT_CLOSED", "POSTING_BUSY", "INVALID_STATE", "REASON_REQUIRED"],
      },
      "admin.waitlist.errors": { group: "", values: WAITLIST_ERROR_CODES, handledBefore: ["INVALID_STATE", "OFFER_LIMIT_REACHED", "OFFER_LIVE"] },
    },
    reason: API_CODE + " (the workers describer and the waitlist describer share the line text)",
  },
  "lib/admin/workforce/errors.ts::t(`incentiveState.${status}`)": { group: "incentiveState", values: ["proposed", "approved", "rejected", "posted"], reason: "INCENTIVE_STATES in the same file is the closed list tested before the call" },
  "lib/admin/workforce/errors.ts::t(`state.${status}`)": { group: "state", values: ["waiting", "notified", "converted", "expired", "cancelled"], reason: "WAITLIST_STATES in the same file is the closed list tested before the call" },

  // --- form errors: the zod message is the key
  'app/admin/(panel)/bookings/[id]/AssignmentPanel.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/AssignmentPanel.tsx::f(e.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(errors.reason_code.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(errors.reason_text.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(e.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(error.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingSections.tsx::f(e.message)": keys(BOOKING_FORM_ERRORS, FORM),
  "app/admin/(panel)/bookings/[id]/BookingSections.tsx::f(error.message)": keys(BOOKING_FORM_ERRORS, FORM),
  'app/admin/(panel)/schedule/MoveDialog.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': keys(BOOKING_FORM_ERRORS, FORM),
  'app/admin/(panel)/trips/RoundDialogs.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': keys(BOOKING_FORM_ERRORS, FORM),

  // --- open API vocabularies shown with our words
  "app/admin/(panel)/customers/_components/DeletionItems.tsx::t(`blocking.${item.code}`)": group("blocking", BLOCKING_CODES, "what stops a deletion (API: identity::privacy.blocking); the API types it as text"),
  "app/admin/(panel)/customers/_components/LinkedLists.tsx::t(`payable.${p.payable.type}`)": group("payable", ["booking", "subscription_period", "wallet_topup"], "payments.payable_type (API: Payment\\Contracts\\Payable); the API types it as text"),
  "app/admin/(panel)/quality/_components/CaseThread.tsx::t(key)": group(
    "",
    ["driver_changed", "message_posted", "compensation_reinstated", "refund_succeeded", "refund_failed", "recovery_completed"].map((type) => `events.${type}`),
    "the timeline types without figures (API: Quality\\Models\\ComplaintEvent); the cases above word the others, and a type added later reads as its code",
  ),
  "app/admin/(panel)/quality/_components/ResolveDialog.tsx::t(`unavailable.${reason}`)": group("unavailable", [...UNAVAILABLE_REASONS, "no_permission"], "the case's own reason (the API types it as text), or no_permission from unavailableReason in the same file"),
  "app/admin/(panel)/subscriptions/_components/DetailParts.tsx::t(`actors.${e.actor.type}`)": group("actors", ["staff", "customer", "system"], "the actors of a subscription's history (API: ActorType; a driver never changes a subscription)"),
  "app/admin/(panel)/waitlist/WaitlistScreen.tsx::t(`slot.${entry.slot_now.status}`)": group("slot", ["available", "limited", "full", "closed"], "the state of the slot now (API: Scheduling\\Enums\\SlotStatus); the API types it as text"),
  "app/admin/(panel)/subscriptions/_components/HistoryLine.tsx::t(`values.${group}.${value}` as never)": group(
    "values",
    Object.entries(HISTORY_LABELS).flatMap(([name, values]) => values.map((value) => `${name}.${value}`)),
    "a fact's code, tested against HISTORY_LABELS before the call",
  ),
  'app/admin/(panel)/workers/incentives/_components/PostDialog.tsx::t(`notPostable.${NOT_POSTABLE.includes(blocked) ? blocked : "other"}`)': { group: "notPostable", values: ["posted", "proposed", "rejected", "other"], reason: "NOT_POSTABLE in the file plus the `other` fallback is the closed list" },
};

/**
 * A translator that arrives through a prop or a closure, so the scanner cannot follow where it was made.
 * "<file under src>::<callee>" -> the namespaces it is made with.
 */
export const TRANSLATOR_NAMESPACES: Record<string, { namespaces: readonly string[]; reason: string }> = {
  "app/admin/(panel)/catalog/_components/PreviewPanel.tsx::tr": { namespaces: ["admin.catalog.customer"], reason: "useCustomerCopy makes it with createTranslator for each language inside a query function" },
  "app/(customer)/_components/CustomerPageShell.tsx::t": { namespaces: ["customerWeb.accountDeletion", "customerWeb.help"], reason: "SupportContacts gets `(key) => t(key)` from the account deletion and help pages" },
};
