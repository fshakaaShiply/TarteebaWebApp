import type { Definitions, DomainDefinition, Kpi, KpiDefinition, Report, ReportDomain, ReportResponse } from "@/lib/admin/reports/types";

/*
 * Shapes of GET /admin/reports/definitions and GET /admin/reports/{domain} (P6 R1..R5: one answer shape for all eight
 * domains), for the A12 tests. The labels are the API's, in both languages: the web never translates them.
 */

export const GENERATED_AT = "2026-10-23T15:59:00+00:00";

const text = (en: string, ar: string) => ({ en, ar });

export type KpiSpec = { key: string; unit: Kpi["unit"]; en: string; ar: string; visible?: boolean };

export function kpiDefinition(spec: KpiSpec): KpiDefinition {
  return {
    key: spec.key,
    label: text(spec.en, spec.ar),
    short: text(`Short: ${spec.en}`, `باختصار: ${spec.ar}`),
    full: text(`Full definition of ${spec.en}.`, `التعريف الكامل لـ ${spec.ar}.`),
    unit: spec.unit,
    requires: [],
    visible: spec.visible ?? true,
    source: "test",
  } as KpiDefinition;
}

export function kpi(key: string, unit: Kpi["unit"], value: number | null, over: Partial<Kpi> = {}): Kpi {
  return { key, value, previous: null, change: null, change_kind: null, unit, parts: null, null_reason: null, ...over };
}

const FILTERS: Record<ReportDomain, string[]> = {
  sales: ["zone_id", "service_id", "channel"],
  occupancy: ["zone_id", "worker_id"],
  customers: ["zone_id", "service_id", "channel"],
  quality: ["zone_id", "service_id", "worker_id"],
  punctuality: ["zone_id", "service_id", "worker_id"],
  staff: ["zone_id", "worker_id"],
  transport: ["zone_id", "driver_id"],
  subscriptions: ["zone_id", "service_id", "channel"],
};

const LABELS: Record<ReportDomain, [string, string]> = {
  sales: ["Sales", "المبيعات"],
  occupancy: ["Occupancy", "الإشغال"],
  customers: ["Customers", "العملاء"],
  quality: ["Quality", "الجودة"],
  punctuality: ["Punctuality", "الالتزام بالمواعيد"],
  staff: ["Staff", "العاملات"],
  transport: ["Transport", "النقل"],
  subscriptions: ["Subscriptions", "الاشتراكات"],
};

const KPI_SPECS: Record<ReportDomain, KpiSpec[]> = {
  sales: [
    { key: "gross_sales_fils", unit: "fils", en: "Gross sales", ar: "إجمالي المبيعات" },
    { key: "completed_bookings", unit: "count", en: "Completed bookings", ar: "الحجوزات المكتملة" },
  ],
  occupancy: [{ key: "occupancy_percent", unit: "percent", en: "Occupancy", ar: "نسبة الإشغال" }],
  customers: [
    { key: "new_customers", unit: "count", en: "New customers", ar: "عملاء جدد" },
    { key: "retention_30_percent", unit: "percent", en: "30-day retention", ar: "الاحتفاظ بعد 30 يومًا" },
  ],
  quality: [{ key: "average_rating_x100", unit: "x100", en: "Average rating", ar: "متوسط التقييم" }],
  punctuality: [{ key: "on_time_percent", unit: "percent", en: "On time", ar: "في الموعد" }],
  staff: [{ key: "active_workers", unit: "count", en: "Active cleaners", ar: "العاملات النشطات" }],
  transport: [{ key: "rounds", unit: "count", en: "Rounds", ar: "الجولات" }],
  subscriptions: [
    { key: "active_subscriptions", unit: "count", en: "Active subscriptions", ar: "اشتراكات نشطة" },
    { key: "mrr_fils", unit: "fils", en: "Monthly recurring revenue", ar: "الإيراد الشهري المتكرر" },
  ],
};

export function domainDefinition(domain: ReportDomain, over: Partial<DomainDefinition> = {}): DomainDefinition {
  const [en, ar] = LABELS[domain];
  return {
    domain,
    label: text(en, ar),
    readable: true,
    read_permissions: [domain === "sales" || domain === "subscriptions" ? "reports.view.finance" : domain === "staff" ? "reports.view.staff" : "reports.view.operations"],
    filters: FILTERS[domain],
    groups: domain === "staff" ? ["by_worker"] : ["series", "by_zone"],
    default_group: domain === "staff" ? "by_worker" : "series",
    kpis: KPI_SPECS[domain].map(kpiDefinition),
    ...over,
  } as DomainDefinition;
}

export function definitions(over: Partial<Record<ReportDomain, Partial<DomainDefinition>>> = {}): Definitions {
  const domains = (Object.keys(LABELS) as ReportDomain[]).map((d) => domainDefinition(d, over[d]));
  return { version: "2026-10-01", domains } as Definitions;
}

export function answer(domain: ReportDomain, over: Partial<Report> = {}, meta: Partial<ReportResponse["meta"]> = {}): ReportResponse {
  const kpis = KPI_SPECS[domain].map((s) => kpi(s.key, s.unit, s.unit === "fils" ? 482400 : s.unit === "percent" ? 78 : 120));
  const keys = KPI_SPECS[domain].map((s) => s.key);
  return {
    data: {
      domain,
      period: { from: "2026-10-01", to: "2026-10-23", days: 23, timezone: "Asia/Dubai" },
      compare: { mode: "previous_period", from: "2026-09-08", to: "2026-09-30" },
      filters: { zone_id: null, service_id: null, channel: null, worker_id: null, driver_id: null },
      kpis,
      series: {
        bucket: "day",
        keys,
        points: [
          { start: "2026-10-01", end: "2026-10-01", values: Object.fromEntries(keys.map((k, i) => [k, 100 + i])) },
          { start: "2026-10-02", end: "2026-10-02", values: Object.fromEntries(keys.map((k, i) => [k, 120 + i])) },
        ],
      },
      breakdowns: {},
      notes: [],
      ...over,
    },
    meta: { generated_at: GENERATED_AT, currency: "AED", definitions_version: "2026-10-01", ...meta },
  } as ReportResponse;
}

/** A breakdown with the given columns and rows (values by column key); `total` null means the API sent none. */
export function breakdown(
  group: string,
  columns: { key: string; en: string; ar: string; unit: Kpi["unit"] }[],
  rows: { key: string | number; en: string; ar: string; values: Record<string, number | null> }[],
  total: Record<string, number | null> | null,
) {
  return {
    group,
    columns: columns.map((c) => ({ key: c.key, label: text(c.en, c.ar), unit: c.unit })),
    rows: rows.map((r) => ({ key: r.key, label: text(r.en, r.ar), values: r.values })),
    total: total ? { values: total } : null,
  };
}
