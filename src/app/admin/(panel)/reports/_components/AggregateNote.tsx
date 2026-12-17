"use client";

import { useLocale, useTranslations } from "next-intl";
import { Notice } from "@/components/admin";
import { pickText } from "@/lib/admin/catalog/fields";
import { dateRanges } from "@/lib/admin/reports/dates";
import type { DomainDefinition, ReportMeta } from "@/lib/admin/reports/types";
import { useDateList } from "./useDateList";

/** The results of the nightly check (design §2.3, `report_checks.status`); the contract types it as a string. */
const CHECK_STATUSES = ["ok", "mismatch", "error"] as const;
type CheckStatus = (typeof CHECK_STATUSES)[number];
const isCheckStatus = (value: string): value is CheckStatus => (CHECK_STATUSES as readonly string[]).includes(value);

/**
 * Where the stored daily figures stand (built through, approximate days, the last check): for system administrators only
 * (design §4.2; the page also checks the role, the API sends it to nobody else). Each table is named as its report is, and
 * the days are folded into ranges: after the first backfill every day before the deploy is approximate.
 */
export function AggregateNote({ aggregates, definition }: { aggregates: NonNullable<ReportMeta["aggregates"]>; definition: DomainDefinition | undefined }) {
  const t = useTranslations("admin.reports.aggregates");
  const locale = useLocale();
  const { date, list } = useDateList();
  const entries = Object.entries(aggregates);
  if (entries.length === 0) return null;
  return (
    <Notice tone="neutral" title={t("title")} role="none">
      <ul className="flex flex-col gap-1" data-aggregates>
        {entries.map(([name, a]) => {
          const approximate = a.approximate_dates ?? [];
          const status = a.last_check?.status ?? "";
          return (
            <li key={name} className="flex flex-col gap-0.5">
              <span>
                <bdi>{(definition?.domain === name && pickText(definition.label, locale)) || name}</bdi>
                {": "}
                {a.built_through ? t("builtThrough", { date: date(a.built_through) }) : t("notBuilt")}
              </span>
              {a.last_check ? <span>{t("lastCheck", { date: date(a.last_check.date), status: isCheckStatus(status) ? t(`status.${status}`) : status })}</span> : <span>{t("noCheck")}</span>}
              {approximate.length > 0 && <span>{t("approximate", { count: new Set(approximate).size, dates: list(dateRanges(approximate)) })}</span>}
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}
