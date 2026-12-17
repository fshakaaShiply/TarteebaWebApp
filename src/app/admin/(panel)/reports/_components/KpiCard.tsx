"use client";

import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { pickText } from "@/lib/admin/catalog/fields";
import { barFill, cardState, isRetention } from "@/lib/admin/reports/cards";
import { DASH, useReportFormat } from "@/lib/admin/reports/format";
import type { Kpi, KpiDefinition } from "@/lib/admin/reports/types";
import { DefinitionButton } from "./DefinitionButton";

/**
 * One figure of a report (design §6.1; screen AdminReports): its label and short definition from the API (in the page
 * language, never ours), the value in its unit, the change against the comparison, and a button for the full definition.
 * Every state has words: a figure, "Not recorded", "Not enough data", "Not applicable", and for a retention nobody has
 * reached yet, "Too early". A retention also names how many customers it was measured over. A rate can be above 100 (and
 * negative changes exist): the bar is drawn to 100 at most, the figure is written as it is.
 */
export function KpiCard({ kpi, definition, compared }: { kpi: Kpi; definition: KpiDefinition | undefined; compared: boolean }) {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const format = useReportFormat();
  const label = definition ? pickText(definition.label, locale) : kpi.key;
  const short = definition ? pickText(definition.short, locale) : "";
  const full = definition ? pickText(definition.full, locale) : "";
  const state = cardState(kpi);
  const retention = isRetention(kpi);

  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-surface p-4 shadow-card print:break-inside-avoid print:border print:border-line print:shadow-none" data-kpi={kpi.key}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-sm font-medium text-ink-600">{label}</h3>
        <DefinitionButton label={label} full={full} />
      </div>

      {state === "value" ? (
        <p className="font-latin text-2xl font-bold break-words text-ink-900">
          <bdi dir="ltr">{format.value(kpi.unit, kpi.value)}</bdi>
        </p>
      ) : (
        <>
          <p className="font-latin text-2xl font-bold text-ink-900">
            <bdi dir="ltr">{DASH}</bdi>
          </p>
          <p className="text-sm font-medium text-ink-900">{state === "too_early" ? t("nullReasons.tooEarly") : t(`nullReasons.${state}`)}</p>
        </>
      )}

      {state === "value" && kpi.unit === "percent" && kpi.value !== null && (
        <div aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-neutral-100 print:hidden">
          <div className="h-full rounded-pill bg-petrol-700" style={{ width: `${barFill(kpi.value)}%` }} />
        </div>
      )}

      {kpi.parts && (retention ? true : state === "value") && (
        <p className="text-xs text-ink-600">
          {retention ? (
            t("card.eligible", { count: format.count(kpi.parts.denominator) })
          ) : (
            <bdi dir="ltr">{t("card.partsOf", { numerator: format.count(kpi.parts.numerator), denominator: format.count(kpi.parts.denominator) })}</bdi>
          )}
        </p>
      )}

      {compared && state === "value" && <Change kpi={kpi} />}

      {short && <p className="text-xs/5 text-ink-600">{short}</p>}
    </li>
  );
}

/** The comparison line: the previous figure (null when there is none) and the signed change with an arrow and its words. */
function Change({ kpi }: { kpi: Kpi }) {
  const t = useTranslations("admin.reports.card");
  const format = useReportFormat();
  const text = kpi.change_kind ? format.change(kpi.change_kind, kpi.change) : null;
  const direction = kpi.change === null ? null : kpi.change > 0 ? "up" : kpi.change < 0 ? "down" : "same";
  const Icon = direction === "up" ? ArrowUp : direction === "down" ? ArrowDown : Minus;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-600">
      <span>
        <bdi dir="ltr">{kpi.previous === null ? t("previousMissing") : t("previous", { value: format.value(kpi.unit, kpi.previous) })}</bdi>
      </span>
      {text !== null && direction !== null ? (
        <span className="inline-flex items-center gap-1 font-bold text-ink-900">
          <Icon aria-hidden className="size-3.5" strokeWidth={2} />
          <bdi dir="ltr" className="font-latin">
            {text}
          </bdi>
          <span className="sr-only">{t(direction)}</span>
        </span>
      ) : (
        <span>{t("changeMissing")}</span>
      )}
    </p>
  );
}
