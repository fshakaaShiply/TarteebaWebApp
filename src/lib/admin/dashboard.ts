import { SUBSCRIPTIONS_PATH } from "./nav";
import {
  BOOKINGS_PATH,
  QUALITY_PATH,
  RECONCILIATION_PATH,
  built,
  linkHref,
  linkTarget,
  withQuery,
} from "./links";
import type { DashboardAlert, DashboardLink } from "./types";

/*
 * A02 links (spec §17: every KPI opens a filtered list, every alert links to its entity). The API names the target
 * page and its filters ({list, path, params}); lib/admin/links.ts (P6-A44) turns that into an admin web route, and this
 * file keeps the overview's names for it. The A04 board, rounds and driver reports have no route from here yet: those
 * links are null unless a fallback is given. A Phase 5 page whose web slice has not landed yet (alerts.ts
 * PAGES_NOT_BUILT_YET) is not linked either: the alert is listed without "Open" until its page exists.
 */

export {
  BOOKINGS_PATH,
  CAPACITY_PATH,
  COMPENSATIONS_PATH,
  DRIVERS_PATH,
  INCENTIVES_PATH,
  QUALITY_PATH,
  RECONCILIATION_PATH,
  VEHICLES_PATH,
  WORKERS_PATH,
  linkParams,
  trailingId,
  withQuery,
} from "./links";

/** The admin web page of a dashboard link, or null when that page is not built yet. */
export const dashboardHref: (link: DashboardLink | null | undefined) => string | null = linkHref;

/** The admin web route a dashboard link names, built or not (dashboardHref keeps only the built ones). */
export const dashboardTarget: (link: DashboardLink | null | undefined) => string | null = linkTarget;

/**
 * The subscription a payment_failed or refund_failed alert of a subscription period names (design §8.2 P4-68:
 * `details.subscription {id, reference, link}`), with its A08 page when the viewer may open it (the API's link is null
 * otherwise); null for a booking's payment.
 */
export function alertSubscription(alert: { details?: Record<string, unknown> }): { id: number; reference: string; href: string | null } | null {
  const block = alert.details?.subscription;
  if (!block || typeof block !== "object") return null;
  const { id, reference, link } = block as { id?: unknown; reference?: unknown; link?: unknown };
  if (typeof id !== "number" || typeof reference !== "string") return null;
  const href = link && typeof link === "object" ? dashboardHref(link as DashboardLink) : null;
  return { id, reference, href };
}

/** What the href helpers read of an alert (the schema's alert satisfies it; its link and entity names are narrower). */
type AlertLike = { link: DashboardLink | null; entity: DashboardAlert["entity"] | { type: string; id: number; booking_id?: number } | null; details?: Record<string, unknown> };

/**
 * Where an alert of the overview leads: its own link when that page exists (a failed payment or refund opens the
 * payment), else the subscription a period payment's alert names, else the booking it is about (a visit alert names
 * its booking), else nothing.
 */
export function dashboardAlertHref(alert: AlertLike): string | null {
  const direct = dashboardHref(alert.link);
  if (direct) return direct;
  const series = alertSubscription(alert)?.href;
  if (series) return series;
  const entity = alert.entity;
  if (!entity) return null;
  if (entity.type === "booking" && typeof entity.id === "number") return `${BOOKINGS_PATH}/${entity.id}`;
  if (entity.type === "subscription" && typeof entity.id === "number") return `${SUBSCRIPTIONS_PATH}/${entity.id}`;
  // Phase 5: a case or a run without a link still opens from its entity, once its page is built.
  if (entity.type === "complaint" && typeof entity.id === "number") return built(`${QUALITY_PATH}/${entity.id}`);
  if (entity.type === "reconciliation_run" && typeof entity.id === "number") return built(`${RECONCILIATION_PATH}/${entity.id}`);
  if (typeof entity.booking_id === "number") return `${BOOKINGS_PATH}/${entity.booking_id}`;
  return null;
}

/**
 * A08's queue of subscriptions whose cancellation waits for review (design §9.1 A02: `cancel_review=1`; GET
 * /admin/subscriptions takes cancel_review and zone_id), in the zone the overview's alerts were counted for. Each
 * subscription_cancel_review alert opens one subscription; this opens them all.
 */
export function subscriptionCancelReviewsHref(zoneId: number | null): string {
  return withQuery(SUBSCRIPTIONS_PATH, { cancel_review: true, zone_id: zoneId });
}

/** Hours and minutes for a duration in whole minutes ("2 h 10 min"); negative values are treated as zero. */
export function splitMinutes(minutes: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.floor(minutes));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
