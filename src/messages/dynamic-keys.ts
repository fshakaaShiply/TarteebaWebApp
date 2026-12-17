import type { DynamicKey } from "@/test/keyUsageCheck";
import { CODE_MESSAGES } from "@/lib/admin/errors";
import { CUSTOMER_ERROR_CODES } from "@/lib/admin/customers/errors";
import { FINANCE_ERROR_CODES, PAIR_REASONS } from "@/lib/admin/finance/errors";
import { LEGAL_ERROR_CODES } from "@/lib/admin/legal/errors";
import { ADMIN_NAV } from "@/lib/admin/nav";
import { QUALITY_ERROR_CODES } from "@/lib/admin/quality/errors";
import { USERS_ERROR_CODES } from "@/lib/admin/users/errors";
import { WAITLIST_ERROR_CODES, WORKFORCE_ERROR_CODES } from "@/lib/admin/workforce/errors";

/*
 * Message calls whose key the type checker cannot list (P6-U05): the key is built at run time from an API value, a
 * zod message or a table. src/messages/keyUsage.test.ts fails on any other call it cannot resolve, and on an entry here
 * that no call uses any more or that the type checker would settle by itself. A lookup guarded by `t.has(key)` needs
 * no entry (a key without words shows its fallback). Entries are written for what the code does today.
 *
 * Where the values are a list the code owns (an error-code table, the navigation) the entry imports that list, so a
 * new value without words fails the test. Where they come from the API's open vocabulary or a zod message, the entry
 * names the group that must exist; the component tests then catch a missing one on render (the recorder, P6-U06).
 */

export type { DynamicKey };

const navKeys = [...new Set(ADMIN_NAV.flatMap((m) => [m.labelKey, ...(m.children ?? []).map((c) => c.labelKey)]))];

const FORM = "zod messages of the form's schema (keys of the form-errors group); the component tests render them";
const API_CODE = "the API's error code, checked against the code list the module owns";
const UNION_WIDER = "the problem type is shared with the other quality dialogs and is wider than the checks this dialog runs; the component test renders the ones it can show";

const g = (group: string, reason: string): DynamicKey => ({ group, reason });
const keys = (list: readonly string[], reason: string): DynamicKey => ({ group: "", values: list, reason });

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
  "lib/admin/customers/errors.ts::t(`invalidState.${status}`)": g("invalidState", "the customer status the API names in INVALID_STATE (open vocabulary)"),
  "lib/admin/customers/errors.ts::t(`verificationRequired.${proof}`)": g("verificationRequired", "the proof kind the API names in VERIFICATION_REQUIRED"),
  "lib/admin/finance/errors.ts::t(error.code)": keys(FINANCE_ERROR_CODES, API_CODE),
  "lib/admin/finance/errors.ts::t(`refundStatus.${status}`)": g("refundStatus", "the refund status the API names in INVALID_STATE (open vocabulary)"),
  "lib/admin/finance/errors.ts::t(`PAIRED_ITEM_INVALID_${reason}`)": keys(PAIR_REASONS.map((r) => `PAIRED_ITEM_INVALID_${r}`), "PAIR_REASONS is the closed list of reasons the code accepts"),
  "lib/admin/legal/errors.ts::t(error.code)": keys(LEGAL_ERROR_CODES, API_CODE),
  "lib/admin/quality/errors.ts::t(error.code)": keys(QUALITY_ERROR_CODES, API_CODE),
  "lib/admin/quality/errors.ts::t(`unavailable.${reason}`)": g("unavailable", "UNAVAILABLE_REASONS, the reasons the API gives for a compensation type that cannot be used"),
  "lib/admin/quality/errors.ts::t(`notAllowed.${reason}`)": g("notAllowed", "the reasons the API gives for a refused quality action (open vocabulary, checked against a list in the module)"),
  "lib/admin/subscriptions/errors.ts::t(`dayNotEditable.${reason}`)": g("dayNotEditable", "the reason the API names in DAY_NOT_EDITABLE; the line before asks has(...) of the same key"),
  "lib/admin/subscriptions/errors.ts::t(`freezeNotAllowed.${reason}`)": g("freezeNotAllowed", "the reason the API names in FREEZE_NOT_ALLOWED; the line before asks has(...) of the same key"),
  "lib/admin/subscriptions/errors.ts::t(`codes.${error.code}`)": g("codes", "the API's error code; the line before asks has(...) of the same key"),
  "lib/admin/users/errors.ts::t(error.code)": keys(USERS_ERROR_CODES, API_CODE),
  "lib/admin/workforce/errors.ts::t(error.code)": { byNamespace: { "admin.workers.errors": WORKFORCE_ERROR_CODES, "admin.waitlist.errors": WAITLIST_ERROR_CODES }, reason: API_CODE + " (the workers describer and the waitlist describer share the line text)" },
  "lib/admin/workforce/errors.ts::t(`incentiveState.${status}`)": { group: "incentiveState", values: ["proposed", "approved", "rejected", "posted"], reason: "INCENTIVE_STATES in the same file is the closed list tested before the call" },
  "lib/admin/workforce/errors.ts::t(`state.${status}`)": { group: "state", values: ["waiting", "notified", "converted", "expired", "cancelled"], reason: "WAITLIST_STATES in the same file is the closed list tested before the call" },

  // --- form errors: the zod message is the key
  'app/admin/(panel)/bookings/[id]/AssignmentPanel.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': g("", FORM),
  "app/admin/(panel)/bookings/[id]/AssignmentPanel.tsx::f(e.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(errors.reason_code.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(errors.reason_text.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(e.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingActions.tsx::f(error.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingSections.tsx::f(e.message)": g("", FORM),
  "app/admin/(panel)/bookings/[id]/BookingSections.tsx::f(error.message)": g("", FORM),
  'app/admin/(panel)/schedule/MoveDialog.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': g("", FORM),
  'app/admin/(panel)/trips/RoundDialogs.tsx::f(parsed.error.issues[0]?.message ?? "reasonRequired")': g("", FORM),
  "app/admin/(panel)/workers/[id]/DocumentDialogs.tsx::e(fallbackKey)": g("", "the fallback key each caller passes for a field the API answered about; keys of the group"),
  "app/admin/(panel)/workers/_components/AttendanceDialogs.tsx::e(fallbackKey)": g("", "the fallback key each caller passes for a field the API answered about; keys of the group"),
  "app/admin/(panel)/workers/incentives/_components/AdjustmentDialogs.tsx::e(fallbackKey)": g("", "the fallback key each caller passes for a field the API answered about; keys of the group"),

  // --- keys typed by a union wider than what the screen can show (checked by the type, partly missing words)
  "app/admin/(panel)/bookings/[id]/OpenComplaintDialog.tsx::t(`errors.${problem.error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/finance/_components/ClearReviewDialog.tsx::t(`errors.${problem}`)": g("errors", "the form problem type is shared with other finance forms and is wider than the checks this dialog runs"),
  "app/admin/(panel)/quality/_components/CaseDialogs.tsx::t(`errors.${error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/quality/_components/CompensationDialogs.tsx::t(`errors.${error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/quality/_components/ReplyComposer.tsx::t(`errors.${empty.error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/quality/_components/ResolveDialog.tsx::t(`errors.${problem.error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/quality/ratings/ExcludeRatingDialog.tsx::t(`errors.${error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/settings/faq/FaqScreen.tsx::t(`errors.${field}.${e}`)": g("errors", "the field error type is shared by both fields and holds codes the question and answer fields never produce"),
  "app/admin/(panel)/settings/pages/LegalPagesScreen.tsx::t(`errors.date.${errors.date}`)": g("errors.date", "FieldError is shared by every legal form field; a date is only ever required or invalid"),
  "app/admin/(panel)/settings/pages/[id]/LegalPageEditorScreen.tsx::t(`errors.date.${errors.effective_date}`)": g("errors.date", "FieldError is shared by every legal form field; a date is only ever required or invalid"),
  "app/admin/(panel)/settings/pages/[id]/LegalPageEditorScreen.tsx::t(`errors.title.${langErrors(\"title\")}`)": g("errors.title", "the language error type also holds codes a title never gets"),
  "app/admin/(panel)/settings/pages/[id]/LegalPageEditorScreen.tsx::t(`errors.body.${langErrors(\"body\")}`)": g("errors.body", "the language error type also holds codes a body never gets"),
  "app/admin/(panel)/workers/_components/AttendanceDialogs.tsx::e(errors[field]!)": g("", "AttendanceErrorKey also holds dateWindow, which belongs to the date field this dialog does not edit"),

  // --- open API vocabularies shown with our words
  "app/admin/(panel)/customers/_components/DeletionItems.tsx::t(`blocking.${item.code}`)": g("blocking", "the blocking item codes the API lists for a deletion request"),
  "app/admin/(panel)/customers/_components/LinkedLists.tsx::t(`payable.${p.payable.type}`)": g("payable", "the payable types the API names on a payment"),
  "app/admin/(panel)/quality/_components/CaseThread.tsx::t(key)": g("events", "the event types of a case, key `events.<type>` built before the switch"),
  "app/admin/(panel)/quality/_components/ReplyComposer.tsx::t(`errors.${e.error}`)": g("errors", UNION_WIDER),
  "app/admin/(panel)/quality/_components/ResolveDialog.tsx::t(`unavailable.${reason}`)": g("unavailable", "UNAVAILABLE_REASONS, the reasons the API gives for a compensation type that cannot be used"),
  "app/admin/(panel)/subscriptions/_components/DetailParts.tsx::t(`actors.${e.actor.type}`)": g("actors", "the actor types of the API's history lines"),
  "app/admin/(panel)/waitlist/WaitlistScreen.tsx::t(`filters.status.${value}`)": g("filters.status", "the waitlist statuses the filter offers"),
  "app/admin/(panel)/waitlist/WaitlistScreen.tsx::t(`slot.${entry.slot_now.status}`)": g("slot", "the slot states the API names on a waitlist entry"),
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
