import { isBuiltAdminPage } from "./alerts";
import {
  ATTENDANCE_PATH,
  BILLING_REFUSALS_PATH,
  CREDIT_NOTES_PATH,
  CUSTOMERS_LIST_PATH,
  FAQ_PATH,
  INCENTIVE_POSTINGS_PATH,
  INCENTIVE_PROPOSALS_PATH,
  INCENTIVE_RULES_PATH,
  INVOICES_PATH,
  LEGAL_PAGES_PATH,
  NOTIFICATION_TEMPLATES_PATH,
  PAYMENTS_PATH,
  PRIVACY_REQUESTS_PATH,
  SUBSCRIPTIONS_PATH,
  TRIPS_PATH,
  WORKERS_PATH,
} from "./nav";
import type { DashboardLink, LinkParams } from "./types";

/*
 * Links the API sends as {list, path, params} (spec §17; Reporting Support\Links for the A02 overview and Audit
 * SubjectLink for the audit log, decision P6-A44): `list` names the admin page, `path` the API endpoint behind it and
 * `params` the filters of a list. This turns one into an admin web route, so the overview and the audit log open the
 * same page for the same record. A link the API gives only to staff who may open it is null otherwise. A `list` this
 * map does not know, and a page that is not built yet (alerts.ts PAGES_NOT_BUILT_YET), gives no link: the text is
 * shown without one.
 */

/** `href` when its page is built, else null. */
export function built(href: string | null): string | null {
  return href !== null && isBuiltAdminPage(href) ? href : null;
}

export const BOOKINGS_PATH = "/admin/bookings";
export const CAPACITY_PATH = "/admin/capacity";
/** Phase 5 pages the new alert types open (A10 quality, A09 reconciliation, A05 workers, A06 fleet). */
export const QUALITY_PATH = "/admin/quality";
export const COMPENSATIONS_PATH = "/admin/quality/compensations";
export const RECONCILIATION_PATH = "/admin/finance/reconciliation";
export const INCENTIVES_PATH = "/admin/workers/incentives";
export const VEHICLES_PATH = "/admin/fleet/vehicles";
export const DRIVERS_PATH = "/admin/fleet/drivers";
export const USERS_PATH = "/admin/users";
export const SETTINGS_PATH = "/admin/settings";
export const ZONES_PATH = "/admin/zones";
export const SERVICES_PATH = "/admin/catalog/services";
export const ADDONS_PATH = "/admin/catalog/addons";
export const PACKAGES_PATH = "/admin/catalog/packages";
export const POLICIES_PATH = "/admin/catalog/policies";
export const LIVE_OUT_PLANS_PATH = "/admin/catalog/live-out";
export const COUPONS_PATH = "/admin/catalog/coupons";
export const SLOT_TEMPLATES_PATH = "/admin/scheduling/slots";
export const SLOT_RULES_PATH = "/admin/scheduling/rules";
export const BLACKOUT_DATES_PATH = "/admin/scheduling/blackout-dates";
export { WORKERS_PATH };

/** The link's filters ({} for an entity link such as a booking, or without a link). */
export function linkParams(link: DashboardLink | null | undefined): LinkParams {
  return link?.params ?? {};
}

/** "/admin/bookings?status=pending_confirmation&zone_id=2": empty values are left out, keys in a stable order. */
export function withQuery(path: string, params: Record<string, string | number | boolean | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
    if (value === null || value === undefined || value === "" || value === false) continue;
    query.set(key, value === true ? "1" : String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** Filters the A03 list understands (lib/admin/bookings/filters.ts): the link's own names. */
const BOOKING_LINK_FILTERS = [
  "status",
  "payment_status",
  "from",
  "to",
  "zone_id",
  "service",
  "source",
  "search",
  "cancel_review",
  "slot_template_id",
  "worker_id",
  "driver_id",
] as const;

/** Filters the A08 list understands (the API's own names for GET /admin/subscriptions; `q` is its search). */
const SUBSCRIPTION_LINK_FILTERS = [
  "status",
  "type",
  "payment_health",
  "renewal_from",
  "renewal_to",
  "zone_id",
  "worker_id",
  "conflicts",
  "cancel_review",
  "q",
] as const;

/** The numeric id at the end of an API path such as /api/v1/admin/bookings/12. */
export function trailingId(path: string | null | undefined): number | null {
  const match = /\/(\d+)\/?$/.exec(path ?? "");
  return match ? Number(match[1]) : null;
}

/** The last segment of an API path when it is a customer's ULID (/api/v1/admin/customers/01JDK…). */
function trailingUlid(path: string | null | undefined): string | null {
  const match = /\/([0-9A-Za-z]{26})\/?$/.exec(path ?? "");
  return match ? match[1] : null;
}

/** An entity page below `base`, addressed by the numeric id at the end of the link's API path. */
function entity(link: DashboardLink, base: string): string | null {
  const id = trailingId(link.path);
  return id === null ? null : `${base}/${id}`;
}

/** The admin web page of a link, or null when that page is not built yet. */
export function linkHref(link: DashboardLink | null | undefined): string | null {
  return built(linkTarget(link));
}

/** The admin web route a link names, built or not (linkHref keeps only the built ones). */
export function linkTarget(link: DashboardLink | null | undefined): string | null {
  if (!link) return null;
  const params = linkParams(link);
  switch (link.list) {
    case "bookings": {
      const filters: Record<string, string | number | boolean> = {};
      for (const key of BOOKING_LINK_FILTERS) if (params[key] !== undefined) filters[key] = params[key];
      return withQuery(BOOKINGS_PATH, filters);
    }
    case "booking":
      return entity(link, BOOKINGS_PATH);
    case "subscriptions": {
      const filters: Record<string, string | number | boolean> = {};
      for (const key of SUBSCRIPTION_LINK_FILTERS) if (params[key] !== undefined) filters[key] = params[key];
      return withQuery(SUBSCRIPTIONS_PATH, filters);
    }
    case "subscription":
      return entity(link, SUBSCRIPTIONS_PATH);
    case "capacity":
      return withQuery(CAPACITY_PATH, { date: params.date, zone_id: params.zone_id });
    // A09's payment page (/api/v1/admin/payments/{id} → /admin/finance/payments/{id}), where a refund is retried.
    case "payment":
      return entity(link, PAYMENTS_PATH);
    case "invoice":
      return entity(link, INVOICES_PATH);
    case "credit_note":
      return entity(link, CREDIT_NOTES_PATH);
    // A10's case page (/api/v1/admin/complaints/{id} → /admin/quality/{id}); null for the viewer without it.
    case "complaint":
      return entity(link, QUALITY_PATH);
    case "compensations":
      return COMPENSATIONS_PATH;
    case "reconciliation_run":
      return entity(link, RECONCILIATION_PATH);
    case "worker": {
      // A worker's page, on the tab the link names: Documents (a document alert) or Leaves (any other name is ignored).
      const id = trailingId(link.path);
      return id === null ? null : withQuery(`${WORKERS_PATH}/${id}`, { tab: params.tab === "documents" || params.tab === "leaves" ? params.tab : undefined });
    }
    case "vehicles":
      return withQuery(VEHICLES_PATH, { search: params.search });
    case "drivers":
      return withQuery(DRIVERS_PATH, { search: params.search });
    case "incentives":
      return withQuery(INCENTIVES_PATH, { period: typeof params.period === "string" && /^\d{4}-\d{2}$/.test(params.period) ? params.period : undefined });

    // The audit log's subjects (P6-A44). A record without a page of its own opens the page that lists it.
    case "customer": {
      const ulid = trailingUlid(link.path);
      return ulid === null ? null : `${CUSTOMERS_LIST_PATH}/${ulid}`;
    }
    case "staff_user": {
      const id = trailingId(link.path);
      return id === null ? null : withQuery(USERS_PATH, { user: id });
    }
    case "role":
    case "roles":
      return withQuery(USERS_PATH, { tab: "roles" });
    case "setting":
    case "settings":
      return SETTINGS_PATH;
    case "zone":
      return ZONES_PATH;
    case "service":
      return entity(link, SERVICES_PATH);
    // A price is edited on its service's page, which its link does not name.
    case "service_price":
      return SERVICES_PATH;
    case "addon":
      return ADDONS_PATH;
    case "package":
      return PACKAGES_PATH;
    case "policy":
      return POLICIES_PATH;
    case "live_out_plan":
      return LIVE_OUT_PLANS_PATH;
    case "coupon":
      return COUPONS_PATH;
    case "vehicle":
      return VEHICLES_PATH;
    case "driver":
      return DRIVERS_PATH;
    case "round":
      return TRIPS_PATH;
    case "notification_template":
      return entity(link, NOTIFICATION_TEMPLATES_PATH);
    case "content_page":
      return entity(link, LEGAL_PAGES_PATH);
    case "faq":
      return FAQ_PATH;
    case "slot_template":
      return SLOT_TEMPLATES_PATH;
    case "slot_rule":
      return SLOT_RULES_PATH;
    case "blackout_date":
      return BLACKOUT_DATES_PATH;
    case "privacy_requests":
      return PRIVACY_REQUESTS_PATH;
    case "incentive_posting":
      return entity(link, INCENTIVE_POSTINGS_PATH);
    case "incentive_proposal":
    case "incentive_adjustments":
      return INCENTIVE_PROPOSALS_PATH;
    case "incentive_rule":
      return INCENTIVE_RULES_PATH;
    case "attendance":
      return ATTENDANCE_PATH;
    case "billing_refusals":
      return BILLING_REFUSALS_PATH;
    // A cleaner's document and leave are tabs of her page, and these links carry only their own id: no link until the API
    // sends the cleaner's (`worker` with params.tab, asked for in contracts/A6.md).
    case "worker_document":
    case "worker_leave":
    default:
      return null;
  }
}
