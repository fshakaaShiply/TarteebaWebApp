import type { CompareMode, Definitions, DomainDefinition, KpiUnit, ReportDomain, ReportFilterName, ReportSeries } from "./types";

/** The tabs in the design's order (screen AdminReports): the definitions say which ones the person may read. */
export const REPORT_DOMAINS = ["sales", "occupancy", "customers", "quality", "punctuality", "staff", "transport", "subscriptions"] as const satisfies readonly ReportDomain[];

// A domain the schema has and this list lacks would never get a tab: the compiler refuses it.
const _allDomainsListed: Exclude<ReportDomain, (typeof REPORT_DOMAINS)[number]> extends never ? true : never = true;
void _allDomainsListed;

export const REPORT_FILTERS = ["zone_id", "service_id", "channel", "worker_id", "driver_id"] as const satisfies readonly ReportFilterName[];
const _allFiltersListed: Exclude<ReportFilterName, (typeof REPORT_FILTERS)[number]> extends never ? true : never = true;
void _allFiltersListed;

/** `channel` of the API (the `source` of a booking or subscription). */
export const REPORT_CHANNELS = ["app", "web", "phone", "whatsapp", "admin"] as const;
export const COMPARE_MODES = ["previous_period", "previous_year", "none"] as const satisfies readonly CompareMode[];
export const DEFAULT_COMPARE: CompareMode = "previous_period";

/** reporting.reports.max_period_days and occupancy_future_days of the API (design §3.1): the page refuses what the API would. */
export const MAX_PERIOD_DAYS = 366;
export const OCCUPANCY_FUTURE_DAYS = 60;

export function isReportDomain(value: unknown): value is ReportDomain {
  return typeof value === "string" && (REPORT_DOMAINS as readonly string[]).includes(value);
}

/** The domains the person may read, in the design's order (a domain the list does not know is left out). */
export function readableDomains(definitions: Definitions | undefined): DomainDefinition[] {
  if (!definitions) return [];
  return REPORT_DOMAINS.flatMap((domain) => definitions.domains.filter((d) => d.domain === domain && d.readable));
}

/** The tab to show: the asked one when it is readable, else the first readable one (null when there is none). */
export function resolveTab(readable: readonly Pick<DomainDefinition, "domain">[], tab: string): ReportDomain | null {
  const found = readable.find((d) => d.domain === tab);
  return (found ?? readable[0])?.domain ?? null;
}

/**
 * The series keys each domain charts: the keys the hand-over files of R2, R3, R4 and R5 name (R2.md §6, R4.md §6, R3.md §1,
 * R5.md §1), and no other. Staff has no series, so no chart. A key the answer does not carry (a figure the person may not see,
 * or the cancellation keys under a worker filter) is left out when the chart is built.
 */
export const CHART_KEYS: Readonly<Record<ReportDomain, readonly string[]>> = {
  sales: ["gross_sales_fils", "refunds_fils", "net_sales_incl_vat_fils", "net_sales_ex_vat_fils", "vat_fils", "discounts_fils", "completed_bookings"],
  occupancy: ["occupancy_percent"],
  customers: ["new_customers", "returning_customers", "active_customers"],
  quality: ["average_rating_x100", "complaint_rate_percent"],
  punctuality: ["on_time_percent", "average_delay_minutes", "cancellations_total"],
  staff: [],
  transport: ["rounds", "seat_use_percent"],
  subscriptions: ["active_subscriptions", "mrr_fils"],
};

export type ChartGroup = { unit: KpiUnit; keys: string[] };

/**
 * The charted keys of an answer, grouped by unit in the order of their first key: one chart (one labelled axis) per unit, so
 * counts, money, percents and minutes never share an axis. `units` maps a key to its unit (the definitions, else the cards).
 */
export function chartGroups(domain: ReportDomain, series: ReportSeries | null, units: Readonly<Record<string, KpiUnit>>): ChartGroup[] {
  if (!series || series.points.length === 0) return [];
  const groups: ChartGroup[] = [];
  for (const name of CHART_KEYS[domain]) {
    if (!series.keys.includes(name)) continue;
    const unit = units[name];
    if (!unit) continue;
    const group = groups.find((g) => g.unit === unit);
    if (group) group.keys.push(name);
    else groups.push({ unit, keys: [name] });
  }
  return groups;
}
