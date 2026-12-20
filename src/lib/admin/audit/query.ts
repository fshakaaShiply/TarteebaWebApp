import { addDaysIso, businessToday, daysBetween, isIsoDate } from "../format";
import type { AuditActionOption } from "./types";

/*
 * The audit log's filters in the page URL (P6-A42 and §6.1 of the admin design): a filtered log can be bookmarked and
 * other pages link here with `subject_type` and `subject_id` (the "Activity" links), `actor_type` and `actor_id`, `q`
 * or `request_id`. The names are the API's own query parameters. Values of a URL are checked for their shape only (a
 * record type or an action the API does not know answers 422 and the screen says so); a malformed value is ignored,
 * never sent. So is a `subject_id` without its `subject_type`: the API filters by nothing then, and the whole log would
 * read as that record's history.
 */

/** A text search covers at most this many days unless a record or a request anchors it (API A3-14, lead ruling L-W1-01). */
export const TEXT_SEARCH_MAX_DAYS = 31;
/** The longest period of any list or export (API `audit.list.max_period_days`). */
export const MAX_PERIOD_DAYS = 366;
export const AUDIT_PER_PAGE = 25;
/** The window the API opens when no period is given (it answers it in `meta.from` / `meta.to`). */
export const DEFAULT_WINDOW_DAYS = 7;

export const ACTOR_TYPES = ["staff", "driver", "customer", "system"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];
/** The group of the security log chip (P6-REQ-33). */
export const SECURITY_GROUP = "security";

export type AuditFilters = {
  from: string;
  to: string;
  q: string;
  actor_type: "" | ActorType;
  actor_id: string;
  group: string;
  action: string[];
  subject_type: string;
  subject_id: string;
  request_id: string;
  page: number;
};

export const EMPTY_AUDIT_FILTERS: AuditFilters = {
  from: "",
  to: "",
  q: "",
  actor_type: "",
  actor_id: "",
  group: "",
  action: [],
  subject_type: "",
  subject_id: "",
  request_id: "",
  page: 1,
};

type ParamsLike = { get(name: string): string | null; getAll(name: string): string[] };

const SHAPES = {
  group: /^[a-z][a-z_]{1,29}$/,
  action: /^[a-z][a-z0-9_.]{1,79}$/,
  subject_type: /^[a-z][a-z0-9_]{1,59}$/,
  // An id, a ULID, a reference (TRB-…, C-000123) or a setting key (auth.staff_idle_timeout_minutes).
  subject_id: /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/,
  actor_id: /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/,
  request_id: /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/,
} as const;

const MAX_ACTIONS = 20;

function shaped(shape: RegExp, raw: string | null): string {
  return raw !== null && shape.test(raw) ? raw : "";
}

/** A typed or pasted code without the invisible direction marks and the spaces a copied reference brings along. */
export function cleanCode(raw: string): string {
  return raw.replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").trim();
}

/** Whether a text can be a record's id, reference or key, or a request id (the shapes the page's URL accepts). */
export function isRecordCode(text: string): boolean {
  return SHAPES.subject_id.test(text);
}
export function isRequestCode(text: string): boolean {
  return SHAPES.request_id.test(text);
}

/** The filters of the page URL. */
export function auditFiltersFromParams(params: ParamsLike): AuditFilters {
  const actorType = params.get("actor_type");
  const page = Number(params.get("page"));
  const from = params.get("from");
  const to = params.get("to");
  const subjectType = shaped(SHAPES.subject_type, params.get("subject_type"));
  return {
    from: isIsoDate(from) ? from : "",
    to: isIsoDate(to) ? to : "",
    q: (params.get("q") ?? "").slice(0, 100),
    actor_type: (ACTOR_TYPES as readonly string[]).includes(actorType ?? "") ? (actorType as ActorType) : "",
    actor_id: shaped(SHAPES.actor_id, params.get("actor_id")),
    group: shaped(SHAPES.group, params.get("group")),
    action: [...new Set(params.getAll("action").filter((a) => SHAPES.action.test(a)))].slice(0, MAX_ACTIONS),
    subject_type: subjectType,
    subject_id: subjectType === "" ? "" : shaped(SHAPES.subject_id, params.get("subject_id")),
    request_id: shaped(SHAPES.request_id, params.get("request_id")),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** The URL query of these filters (empty ones left out, page 1 implied). */
export function auditFiltersToParams(filters: AuditFilters): URLSearchParams {
  const out = new URLSearchParams();
  for (const key of ["from", "to", "q", "actor_type", "actor_id", "group"] as const) {
    const value = filters[key];
    if (value.trim() !== "") out.set(key, value);
  }
  for (const action of filters.action) out.append("action", action);
  for (const key of ["subject_type", "subject_id", "request_id"] as const) if (filters[key] !== "") out.set(key, filters[key]);
  if (filters.page > 1) out.set("page", String(filters.page));
  return out;
}

export function hasAuditFilters(filters: AuditFilters): boolean {
  return auditFiltersToParams({ ...filters, page: 1 }).toString() !== "";
}

/** The filters the API applies, under its own names and without the empty ones: the same for the list and the export. */
function appliedFilters(filters: AuditFilters): Record<string, unknown> {
  const q = filters.q.trim();
  const out: Record<string, unknown> = {};
  const put = (key: string, value: string) => {
    if (value !== "") out[key] = value;
  };
  put("from", filters.from);
  put("to", filters.to);
  put("actor_type", filters.actor_type);
  put("actor_id", filters.actor_id);
  put("group", filters.group);
  put("subject_type", filters.subject_type);
  // A record is a type and an id: the API ignores an id alone and would answer the whole log.
  if (filters.subject_type !== "") put("subject_id", filters.subject_id);
  put("request_id", filters.request_id);
  // The API refuses a search shorter than two characters (422): it is simply not sent.
  if (q.length >= 2) out.q = q;
  return out;
}

/** The query GET /admin/audit-logs takes (the array parameter is the API's `action[]`). */
export function auditApiQuery(filters: AuditFilters, perPage: number = AUDIT_PER_PAGE): Record<string, unknown> {
  const query = { page: filters.page, per_page: perPage, ...appliedFilters(filters) };
  return filters.action.length > 0 ? { ...query, "action[]": filters.action } : query;
}

/** The `filters` of POST /admin/exports for the audit log: what the list applies, with `action` as a JSON list. */
export function auditExportFilters(filters: AuditFilters): Record<string, unknown> {
  const out = appliedFilters(filters);
  return filters.action.length > 0 ? { ...out, action: filters.action } : out;
}

/** Whether the search box can be sent (empty, or at least two characters). */
export function searchValid(q: string): boolean {
  const text = q.trim();
  return text === "" || text.length >= 2;
}

/** "from" after "to" is refused by the API (422): the list waits until the range is valid. */
export function rangeValid(filters: Pick<AuditFilters, "from" | "to">): boolean {
  return !filters.from || !filters.to || filters.from <= filters.to;
}

/**
 * A search text that names a record rather than people and actions: a reference (TRB-, TC-, INV-, CN-, TRS-, TRL-, C-),
 * a ULID, a UUID or a setting key. The API decides in the end (`meta.resolved.q_kind`); this only keeps the picker from
 * limiting a search that is probably a reference.
 */
export function looksLikeReference(q: string): boolean {
  const text = q.trim();
  if (/^(TRB|TC|INV|CN|TRS|TRL|C)-[A-Za-z0-9][A-Za-z0-9-]*$/i.test(text)) return true;
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(text)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)) return true;
  return /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(text);
}

/** A record (type and id) or a request id anchors the list: the search is then not limited to 31 days. */
export function isAnchored(filters: Pick<AuditFilters, "subject_type" | "subject_id" | "request_id">): boolean {
  return filters.request_id !== "" || (filters.subject_type !== "" && filters.subject_id !== "");
}

/** A text search (not a reference) with no record and no request chosen: the case of the 31-day limit (L-W1-01). */
export function isBoundedTextSearch(filters: Pick<AuditFilters, "q" | "subject_type" | "subject_id" | "request_id">): boolean {
  const q = filters.q.trim();
  return q.length >= 2 && !looksLikeReference(q) && !isAnchored(filters);
}

/** The most days the period may span with these filters. */
export function periodLimitDays(filters: Pick<AuditFilters, "q" | "subject_type" | "subject_id" | "request_id">): number {
  return isBoundedTextSearch(filters) ? TEXT_SEARCH_MAX_DAYS : MAX_PERIOD_DAYS;
}

/**
 * The `min` and `max` of the two date inputs, so that the picker only offers periods the API accepts. Without an end date
 * the API reads up to today, so the start is bounded by today too: an older period starts with its end date.
 */
export function pickerBounds(
  filters: Pick<AuditFilters, "from" | "to" | "q" | "subject_type" | "subject_id" | "request_id">,
  today: string = businessToday(),
): {
  fromMin: string;
  fromMax: string;
  toMin?: string;
  toMax?: string;
} {
  const span = periodLimitDays(filters) - 1;
  const end = filters.to || today;
  return {
    fromMin: addDaysIso(end, -span),
    fromMax: end,
    toMin: filters.from || undefined,
    toMax: filters.from ? addDaysIso(filters.from, span) : undefined,
  };
}

/** True when a chosen period spans more days than these filters allow (the API answers 422 AUDIT_PERIOD_TOO_LONG). */
export function periodExceedsLimit(filters: Pick<AuditFilters, "from" | "to" | "q" | "subject_type" | "subject_id" | "request_id">): boolean {
  return filters.from !== "" && filters.to !== "" && daysBetween(filters.from, filters.to) + 1 > periodLimitDays(filters);
}

/**
 * The period an export starts with: the one the list shows (the API's `meta.from` / `meta.to`), else the last
 * `limit` days up to today (a record's or a request's whole history has no period of its own; the export needs one).
 */
export function exportPeriod(
  filters: Pick<AuditFilters, "from" | "to" | "q" | "subject_type" | "subject_id" | "request_id">,
  metaFrom: string | null | undefined,
  metaTo: string | null | undefined,
  today: string,
): { from: string; to: string } {
  const to = filters.to || metaTo || today;
  const limit = periodLimitDays(filters);
  const from = filters.from || metaFrom || addDaysIso(to, -(limit - 1));
  return { from, to };
}

/** The filters of an "Activity" link: the history of one record, newest first (no period: a record's story is whole). */
export function auditTrailHref(subjectType: string, subjectId: string | number): string {
  const params = new URLSearchParams({ subject_type: subjectType, subject_id: String(subjectId) });
  return `/admin/audit?${params.toString()}`;
}

/** Actions of the filter list grouped by their group label, in the API's order. */
export function groupActions(actions: readonly AuditActionOption[], groupLabels: ReadonlyMap<string, string>): { group: string; label: string; actions: AuditActionOption[] }[] {
  const out: { group: string; label: string; actions: AuditActionOption[] }[] = [];
  for (const action of actions) {
    const group = action.group ?? "";
    let bucket = out.find((b) => b.group === group);
    if (!bucket) {
      bucket = { group, label: groupLabels.get(group) ?? "", actions: [] };
      out.push(bucket);
    }
    bucket.actions.push(action);
  }
  return out;
}

/**
 * The log of what one staff member did ("changes made by this person"). The id goes alone: the API writes the actions of
 * anyone who holds the driver role as actor_type `driver`, and an id without a type finds both.
 */
export function auditActorHref(staffId: number | string): string {
  const params = new URLSearchParams({ actor_id: String(staffId) });
  return `/admin/audit?${params.toString()}`;
}
