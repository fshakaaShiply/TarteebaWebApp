// Admin navigation (spec §17): every module A01–A13 in order. Items the user lacks every permission for are hidden;
// modules not built yet stay visible but disabled ("coming in a later phase"). Hiding is for clarity only: the API
// enforces every permission (spec §5).

export type NavLeaf = {
  id: string;
  /** Message key under admin.nav */
  labelKey: string;
  href: string;
  /** Visible when the user holds any of these; empty = every signed-in staff user. */
  anyOf: readonly string[];
  /** And, when set, every one of these (a page of another module the entry opens). */
  allOf?: readonly string[];
  built: boolean;
};

export type NavModule = NavLeaf & {
  /** Spec module code, e.g. "A11". */
  code: string;
  children?: readonly NavLeaf[];
};

export const TWO_FACTOR_PATH = "/admin/security/two-factor";
export const OVERVIEW_PATH = "/admin/overview";
/** Users without the overview's permissions see a welcome note there instead of the figures. */
export const OVERVIEW_PLACEHOLDER_PATH = OVERVIEW_PATH;
export const CAPACITY_PATH = "/admin/capacity";
export const SCHEDULE_PATH = "/admin/schedule";
export const TRIPS_PATH = "/admin/trips";
export const DRIVER_REPORTS_PATH = "/admin/trips/reports";
export const OVERVIEW_PERMISSIONS = ["bookings.view", "schedule.view"] as const;
/** Rounds and driver reports are readable with either; changes need trips.manage (Fleet routes/admin.php). */
export const TRIPS_READ = ["trips.manage", "schedule.view"] as const;

/** The A09 landing page: the period's KPI cards (GET /admin/finance/summary, DOCUMENTS_READ). */
export const FINANCE_SUMMARY_PATH = "/admin/finance";
export const PAYMENTS_PATH = "/admin/finance/payments";
export const REFUNDS_PATH = "/admin/finance/refunds";
export const INVOICES_PATH = "/admin/finance/invoices";
export const CREDIT_NOTES_PATH = "/admin/finance/credit-notes";
export const BILLING_REFUSALS_PATH = "/admin/finance/billing-refusals";
/** Phase 5: settlement reconciliation runs (and a run's page at /{id}) and the exports page. */
export const RECONCILIATION_PATH = "/admin/finance/reconciliation";
export const EXPORTS_PATH = "/admin/finance/exports";
export const RECONCILIATION_READ = ["reconciliation.run", "payments.view"] as const;
export const NOTIFICATION_TEMPLATES_PATH = "/admin/settings/notifications";
/** GET /admin/refunds (Payment routes/admin.php). */
export const REFUNDS_READ = ["refunds.create", "payments.view"] as const;
/** Invoices, credit notes and refused documents are readable with either (Billing routes/admin.php). */
export const DOCUMENTS_READ = ["invoices.manage", "payments.view"] as const;
/**
 * The A03 list of customer cancellations waiting for review (bookings.view): finance resolves them with a refund
 * (POST /admin/bookings/{id}/cancel-review/resolve, refunds.create), so A09 links to it.
 */
export const CANCEL_REVIEWS_PATH = "/admin/bookings?cancel_review=1";

/** A08 reads with either permission (design §8.4: subscriptions.view is read only, subscriptions.manage writes). */
export const SUBSCRIPTIONS_READ = ["subscriptions.view", "subscriptions.manage"] as const;
/**
 * A08. The overview opens its filtered lists through lib/admin/dashboard.ts: the requests card by the API's own link
 * (status=pending_confirmation and the zone), the cancellation review queue by subscriptionCancelReviewsHref.
 */
export const SUBSCRIPTIONS_PATH = "/admin/subscriptions";

/**
 * A10 reads with either permission (Quality routes/admin.php): complaints.manage works the cases, compensation.approve is the
 * accountant, who reads cases and decides compensations. The ratings need complaints.manage.
 */
export const QUALITY_READ = ["complaints.manage", "compensation.approve"] as const;
export const QUALITY_PATH = "/admin/quality";
export const QUALITY_RATINGS_PATH = "/admin/quality/ratings";
export const QUALITY_COMPENSATIONS_PATH = "/admin/quality/compensations";

/** A07: the customer list and profile (customers.view); the privacy request queue is its own permission (customers.privacy_requests). */
export const CUSTOMERS_LIST_PATH = "/admin/customers";
export const PRIVACY_REQUESTS_PATH = "/admin/customers/privacy-requests";
/** A11 content: the legal pages (terms, privacy, cancellation) and the FAQ, edited with settings.manage. */
export const LEGAL_PAGES_PATH = "/admin/settings/pages";
export const FAQ_PATH = "/admin/settings/faq";

/** Phase 5 (W4): the A05 pages (workers.view lists; attendance.manage records; incentives.approve decides), the A04 waitlist and A09 postings. */
export const WORKERS_PATH = "/admin/workers";
export const ATTENDANCE_PATH = "/admin/workers/attendance";
export const INCENTIVE_PROPOSALS_PATH = "/admin/workers/incentives";
export const INCENTIVE_RULES_PATH = "/admin/workers/incentives/rules";
export const INCENTIVE_POSTINGS_PATH = "/admin/finance/incentive-postings";
export const WAITLIST_PATH = "/admin/waitlist";
export const AUDIT_PATH = "/admin/audit";
export const REPORTS_PATH = "/admin/reports";
/** A12: each domain has its own read permission; the page shows the tabs of those the person holds (GET /admin/reports/definitions). */
export const REPORTS_READ = ["reports.view.operations", "reports.view.finance", "reports.view.staff"] as const;
/** The postings are readable by HR (who posts) and by the accountant who downloads the file (Workforce routes/admin.php). */
export const INCENTIVES_READ = ["incentives.approve", "incentives.view"] as const;

const CATALOG = ["catalog.manage"] as const;

export const ADMIN_NAV: readonly NavModule[] = [
  // A01 is the sign-in itself; its in-panel page is the account security (two-factor) screen.
  { id: "access", code: "A01", labelKey: "access", href: TWO_FACTOR_PATH, anyOf: [], built: true },
  // A02 reads bookings or the schedule (Reporting dashboard routes); A03 needs bookings.view.
  { id: "overview", code: "A02", labelKey: "overview", href: OVERVIEW_PATH, anyOf: OVERVIEW_PERMISSIONS, built: true },
  { id: "bookings", code: "A03", labelKey: "bookings", href: "/admin/bookings", anyOf: ["bookings.view"], built: true },
  {
    // A04 operations: the schedule board (moves need assignments.manage) and the capacity view (spec §14.3 "Capacity").
    id: "operations",
    code: "A04",
    labelKey: "operations",
    href: SCHEDULE_PATH,
    anyOf: ["schedule.view"],
    built: true,
    children: [
      { id: "schedule", labelKey: "schedule", href: SCHEDULE_PATH, anyOf: ["schedule.view"], built: true },
      { id: "capacity", labelKey: "capacity", href: CAPACITY_PATH, anyOf: ["schedule.view"], built: true },
      // Phase 5: the waitlist of customers who asked to hear when a full slot frees up (staff offer a place, waitlist.manage).
      { id: "waitlist", labelKey: "waitlist", href: WAITLIST_PATH, anyOf: ["waitlist.manage"], built: true },
    ],
  },
  {
    // A05 (Phase 5, P5-W41): the workers list and profiles, the daily attendance sheet and the monthly incentives. The list is
    // a prefix of the other two: activeChildHref marks the longest match, so they keep their own entry.
    id: "workers",
    code: "A05",
    labelKey: "workers",
    href: WORKERS_PATH,
    anyOf: ["workers.view", "attendance.manage", "incentives.approve"],
    built: true,
    children: [
      { id: "workersList", labelKey: "workersList", href: WORKERS_PATH, anyOf: ["workers.view"], built: true },
      { id: "attendance", labelKey: "attendance", href: ATTENDANCE_PATH, anyOf: ["attendance.manage"], built: true },
      { id: "incentives", labelKey: "incentives", href: INCENTIVE_PROPOSALS_PATH, anyOf: ["incentives.approve"], built: true },
    ],
  },
  {
    id: "fleet",
    code: "A06",
    labelKey: "fleet",
    href: "/admin/fleet/vehicles",
    anyOf: ["fleet.manage", "trips.manage", "schedule.view"],
    built: true,
    children: [
      // Schedule viewers read vehicles (seats per zone); editing and drivers need fleet.manage.
      { id: "vehicles", labelKey: "vehicles", href: "/admin/fleet/vehicles", anyOf: ["fleet.manage", "schedule.view"], built: true },
      { id: "drivers", labelKey: "drivers", href: "/admin/fleet/drivers", anyOf: ["fleet.manage"], built: true },
      // The trip planner and the driver reports inbox: trips.manage plans and handles; schedule.view reads (Fleet routes).
      { id: "trips", labelKey: "trips", href: TRIPS_PATH, anyOf: TRIPS_READ, built: true },
      { id: "driverReports", labelKey: "driverReports", href: DRIVER_REPORTS_PATH, anyOf: TRIPS_READ, built: true },
    ],
  },
  {
    id: "customers",
    code: "A07",
    labelKey: "customers",
    href: CUSTOMERS_LIST_PATH,
    anyOf: ["customers.view", "customers.privacy_requests"],
    built: true,
    children: [
      // The list is a prefix of the queue: activeChildHref marks the longest match, so the queue keeps its own entry.
      { id: "customersList", labelKey: "customersList", href: CUSTOMERS_LIST_PATH, anyOf: ["customers.view"], built: true },
      { id: "privacyRequests", labelKey: "privacyRequests", href: PRIVACY_REQUESTS_PATH, anyOf: ["customers.privacy_requests"], built: true },
    ],
  },
  {
    id: "subscriptions",
    code: "A08",
    labelKey: "subscriptions",
    href: SUBSCRIPTIONS_PATH,
    anyOf: SUBSCRIPTIONS_READ,
    built: true,
  },
  {
    // A09: the period's summary cards (read like the documents), transactions and their refunds (payments.view; a refund
    // needs refunds.create), tax invoices and credit notes, and the documents Billing refused to issue. Reconciliation is
    // a later phase.
    id: "finance",
    code: "A09",
    labelKey: "finance",
    href: FINANCE_SUMMARY_PATH,
    anyOf: ["payments.view", "invoices.manage", "refunds.create", "incentives.view", "incentives.approve"],
    built: true,
    children: [
      // A prefix of every other finance page: activeChildHref marks the longest match, so they keep their own entry.
      { id: "financeSummary", labelKey: "financeSummary", href: FINANCE_SUMMARY_PATH, anyOf: DOCUMENTS_READ, built: true },
      { id: "payments", labelKey: "payments", href: PAYMENTS_PATH, anyOf: ["payments.view"], built: true },
      { id: "refunds", labelKey: "refunds", href: REFUNDS_PATH, anyOf: REFUNDS_READ, built: true },
      { id: "cancelReviews", labelKey: "cancelReviews", href: CANCEL_REVIEWS_PATH, anyOf: ["refunds.create"], allOf: ["bookings.view"], built: true },
      { id: "invoices", labelKey: "invoices", href: INVOICES_PATH, anyOf: DOCUMENTS_READ, built: true },
      { id: "creditNotes", labelKey: "creditNotes", href: CREDIT_NOTES_PATH, anyOf: DOCUMENTS_READ, built: true },
      { id: "billingRefusals", labelKey: "billingRefusals", href: BILLING_REFUSALS_PATH, anyOf: DOCUMENTS_READ, built: true },
      // Phase 5: the run pages read with either permission (reconciliation.run resolves), exports need reports.export.
      { id: "reconciliation", labelKey: "reconciliation", href: RECONCILIATION_PATH, anyOf: RECONCILIATION_READ, built: true },
      { id: "exports", labelKey: "exports", href: EXPORTS_PATH, anyOf: ["reports.export"], built: true },
      // Phase 5 (W4): the incentive postings HR made, which accounting downloads (incentives.view reads, HR holds both).
      { id: "incentivePostings", labelKey: "incentivePostings", href: INCENTIVE_POSTINGS_PATH, anyOf: INCENTIVES_READ, built: true },
    ],
  },
  {
    id: "quality",
    code: "A10",
    labelKey: "quality",
    href: QUALITY_PATH,
    anyOf: QUALITY_READ,
    built: true,
    children: [
      // The inbox is a prefix of the other two: activeChildHref marks the longest match, so they keep their own entry.
      { id: "qualityInbox", labelKey: "qualityInbox", href: QUALITY_PATH, anyOf: QUALITY_READ, built: true },
      { id: "qualityRatings", labelKey: "qualityRatings", href: QUALITY_RATINGS_PATH, anyOf: ["complaints.manage"], built: true },
      { id: "qualityCompensations", labelKey: "qualityCompensations", href: QUALITY_COMPENSATIONS_PATH, anyOf: QUALITY_READ, built: true },
    ],
  },
  {
    id: "catalog",
    code: "A11",
    labelKey: "catalog",
    href: "/admin/catalog/services",
    anyOf: ["catalog.manage", "settings.manage"],
    built: true,
    children: [
      { id: "services", labelKey: "services", href: "/admin/catalog/services", anyOf: CATALOG, built: true },
      { id: "packages", labelKey: "packages", href: "/admin/catalog/packages", anyOf: CATALOG, built: true },
      { id: "liveOut", labelKey: "liveOut", href: "/admin/catalog/live-out", anyOf: CATALOG, built: true },
      { id: "addons", labelKey: "addons", href: "/admin/catalog/addons", anyOf: CATALOG, built: true },
      { id: "coupons", labelKey: "coupons", href: "/admin/catalog/coupons", anyOf: CATALOG, built: true },
      { id: "policies", labelKey: "policies", href: "/admin/catalog/policies", anyOf: CATALOG, built: true },
      // Zones use catalog.manage (decision P1-05), and so do the scheduling tables (Scheduling routes/admin.php).
      { id: "zones", labelKey: "zones", href: "/admin/zones", anyOf: CATALOG, built: true },
      { id: "slotTemplates", labelKey: "slotTemplates", href: "/admin/scheduling/slots", anyOf: CATALOG, built: true },
      { id: "slotRules", labelKey: "slotRules", href: "/admin/scheduling/rules", anyOf: CATALOG, built: true },
      { id: "blackoutDates", labelKey: "blackoutDates", href: "/admin/scheduling/blackout-dates", anyOf: CATALOG, built: true },
      // Notification templates are edited with settings.manage (Notification routes/admin.php).
      { id: "notificationTemplates", labelKey: "notificationTemplates", href: NOTIFICATION_TEMPLATES_PATH, anyOf: ["settings.manage"], built: true },
      // Phase 5: the legal pages (versioned) and the FAQ the customers read (settings.manage, Settings routes/admin.php).
      { id: "legalPages", labelKey: "legalPages", href: LEGAL_PAGES_PATH, anyOf: ["settings.manage"], built: true },
      { id: "faq", labelKey: "faq", href: FAQ_PATH, anyOf: ["settings.manage"], built: true },
      { id: "settings", labelKey: "settings", href: "/admin/settings", anyOf: ["settings.manage"], built: true },
    ],
  },
  {
    id: "reports",
    code: "A12",
    labelKey: "reports",
    href: REPORTS_PATH,
    anyOf: REPORTS_READ,
    built: true,
  },
  {
    id: "users",
    code: "A13",
    labelKey: "users",
    href: "/admin/users",
    anyOf: ["users.manage", "audit.view"],
    built: true,
    children: [
      { id: "staffUsers", labelKey: "staffUsers", href: "/admin/users", anyOf: ["users.manage"], built: true },
      { id: "audit", labelKey: "audit", href: AUDIT_PATH, anyOf: ["audit.view"], built: true },
    ],
  },
];

export function hasAnyPermission(permissions: readonly string[], anyOf: readonly string[]): boolean {
  return anyOf.length === 0 || anyOf.some((p) => permissions.includes(p));
}

/** `anyOf` (any one, or open to all when empty) and every one of `allOf`. */
function mayOpen(permissions: readonly string[], item: Pick<NavLeaf, "anyOf" | "allOf">): boolean {
  return hasAnyPermission(permissions, item.anyOf) && (item.allOf ?? []).every((p) => permissions.includes(p));
}

/** The navigation this user may see: children filtered first, then modules without a visible child dropped. */
export function filterNav(nav: readonly NavModule[], permissions: readonly string[]): NavModule[] {
  const out: NavModule[] = [];
  for (const item of nav) {
    if (item.children) {
      const children = item.children.filter((c) => mayOpen(permissions, c));
      if (children.length > 0) out.push({ ...item, children });
    } else if (mayOpen(permissions, item)) {
      out.push(item);
    }
  }
  return out;
}

/**
 * Where /admin sends a user: the A02 overview for everyone who reads bookings or the schedule, then catalog for
 * catalog.manage, settings, users, the workers and vehicles pages, the trip planner, the A09 summary (or the refunds
 * list for refunds.create alone), the A08 subscriptions, the A10 inbox, the A07 customers, the A04 waitlist, the A09 incentive postings, the A12 reports and the A13 audit log, else the overview's welcome note.
 */
export function firstAccessiblePath(permissions: readonly string[]): string {
  if (hasAnyPermission(permissions, OVERVIEW_PERMISSIONS)) return OVERVIEW_PATH;
  if (permissions.includes("catalog.manage")) return "/admin/catalog/services";
  if (permissions.includes("settings.manage")) return "/admin/settings";
  if (permissions.includes("users.manage")) return "/admin/users";
  if (permissions.includes("workers.view")) return WORKERS_PATH;
  if (permissions.includes("attendance.manage")) return ATTENDANCE_PATH;
  if (permissions.includes("incentives.approve")) return INCENTIVE_PROPOSALS_PATH;
  if (permissions.includes("fleet.manage")) return "/admin/fleet/vehicles";
  if (permissions.includes("trips.manage")) return TRIPS_PATH;
  if (hasAnyPermission(permissions, DOCUMENTS_READ)) return FINANCE_SUMMARY_PATH;
  if (permissions.includes("refunds.create")) return REFUNDS_PATH;
  if (hasAnyPermission(permissions, SUBSCRIPTIONS_READ)) return SUBSCRIPTIONS_PATH;
  if (hasAnyPermission(permissions, QUALITY_READ)) return QUALITY_PATH;
  if (permissions.includes("customers.view")) return CUSTOMERS_LIST_PATH;
  if (permissions.includes("customers.privacy_requests")) return PRIVACY_REQUESTS_PATH;
  if (permissions.includes("waitlist.manage")) return WAITLIST_PATH;
  if (hasAnyPermission(permissions, INCENTIVES_READ)) return INCENTIVE_POSTINGS_PATH;
  if (hasAnyPermission(permissions, REPORTS_READ)) return REPORTS_PATH;
  if (permissions.includes("audit.view")) return AUDIT_PATH;
  return OVERVIEW_PLACEHOLDER_PATH;
}

/**
 * How closely an entry's href matches the page (`search`: its query string, with or without "?"), or null when it
 * does not: the page is the href's path or below it, and carries every query parameter the href names with the same
 * value. A longer path scores higher, and so does each query parameter on the same path, so
 * "/admin/bookings?cancel_review=1" beats "/admin/bookings" on that list.
 */
function matchScore(href: string, pathname: string, search: string): number | null {
  const q = href.indexOf("?");
  const path = q < 0 ? href : href.slice(0, q);
  if (pathname !== path && !pathname.startsWith(`${path}/`)) return null;
  const wanted = new URLSearchParams(q < 0 ? "" : href.slice(q + 1));
  const params = new URLSearchParams(search);
  let named = 0;
  for (const [key, value] of wanted) {
    if (params.get(key) !== value) return null;
    named += 1;
  }
  return path.length * 100 + named;
}

export function isActivePath(href: string, pathname: string, search = ""): boolean {
  return matchScore(href, pathname, search) !== null;
}

/**
 * The entry the page belongs to among `children`: the closest match (matchScore), so /admin/trips/reports marks
 * "Driver reports" and not also "Trip planner" (/admin/trips), and the cancellation review list
 * (/admin/bookings?cancel_review=1) its own entry.
 */
export function activeChildHref(children: readonly Pick<NavLeaf, "href">[], pathname: string, search = ""): string | null {
  let best: { href: string; score: number } | null = null;
  for (const child of children) {
    const score = matchScore(child.href, pathname, search);
    if (score !== null && (best === null || score > best.score)) best = { href: child.href, score };
  }
  return best?.href ?? null;
}

/**
 * The one entry of the user's navigation (filterNav) the page belongs to, across every module, so only one carries
 * aria-current: the cancellation review list marks A09's "Cancellation reviews" and not also A03 "Bookings", which
 * stays the page's entry for users without the review entry.
 */
export function activeNavHref(modules: readonly NavModule[], pathname: string, search = ""): string | null {
  return activeChildHref(
    modules.flatMap((m) => m.children ?? [m]),
    pathname,
    search,
  );
}

/**
 * The `next` value after sign-in: only paths inside the admin panel on this origin (no protocol-relative
 * "//host" or backslash tricks), never the auth pages themselves.
 */
export function safeAdminNext(next: string | null | undefined): string | null {
  if (!next || typeof next !== "string") return null;
  if (!next.startsWith("/admin") || next.startsWith("//") || next.includes("\\")) return null;
  if (!/^\/admin(?:[/?#]|$)/.test(next)) return null;
  if (/^\/admin\/(?:login|forgot-password|reset-password)(?:[/?#]|$)/.test(next)) return null;
  return next;
}
