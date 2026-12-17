"use client";

import { useTranslations } from "next-intl";
import { Card, FilterBar, Select, TextField } from "@/components/admin";
import { COMPARE_MODES, DEFAULT_COMPARE } from "@/lib/admin/reports/domains";
import { PERIOD_PRESETS, matchingPreset, presetRange, type Period } from "@/lib/admin/reports/period";
import type { CompareMode, ReportFilterName } from "@/lib/admin/reports/types";
import type { ReportUrlState } from "@/lib/admin/reports/url";
import type { PickerOption } from "./useReportPickers";

const CUSTOM = "custom";
const LABELS = { zone_id: "zone", service_id: "service", channel: "channel", worker_id: "worker", driver_id: "driver" } as const;
const ALL = { zone_id: "allZones", service_id: "allServices", channel: "allChannels", worker_id: "allWorkers", driver_id: "allDrivers" } as const;

/**
 * Period, comparison and the filters this domain takes (and the person can pick). The domain decides which selects exist:
 * a filter it does not take is not drawn and not sent, but its value stays in the URL. The dates may be mistyped while a
 * year is being typed: the page asks only for a period that holds (`error`), and says what is wrong in the field.
 */
export function ReportFilters({
  state,
  period,
  today,
  shown,
  options,
  error,
  onChange,
  onReset,
  canReset,
}: {
  state: ReportUrlState;
  period: Period;
  today: string;
  shown: readonly ReportFilterName[];
  options: Record<ReportFilterName, PickerOption[]>;
  error: string | undefined;
  onChange: (changes: Partial<ReportUrlState>) => void;
  onReset: () => void;
  canReset: boolean;
}) {
  const t = useTranslations("admin.reports");
  const preset = matchingPreset(period, today) ?? CUSTOM;
  const compare: CompareMode = state.compare || DEFAULT_COMPARE;
  return (
    <Card as="div" className="print:hidden">
      <FilterBar onReset={onReset} canReset={canReset}>
        <Select
          label={t("presets.label")}
          value={preset}
          onChange={(e) => {
            if (e.target.value === CUSTOM) return;
            const range = presetRange(e.target.value as (typeof PERIOD_PRESETS)[number], today);
            onChange({ from: range.from, to: range.to });
          }}
          options={[...PERIOD_PRESETS.map((p) => ({ value: p, label: t(`presets.${p}`) })), { value: CUSTOM, label: t("presets.custom") }]}
          containerClassName="min-w-[170px]"
        />
        <TextField
          type="date"
          label={t("filters.from")}
          value={period.from}
          onChange={(e) => onChange({ from: e.target.value })}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[150px]"
        />
        <TextField
          type="date"
          label={t("filters.to")}
          value={period.to}
          onChange={(e) => onChange({ to: e.target.value })}
          error={error}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[150px]"
        />
        <Select
          label={t("filters.compare")}
          value={compare}
          onChange={(e) => onChange({ compare: e.target.value === DEFAULT_COMPARE ? "" : (e.target.value as CompareMode) })}
          options={COMPARE_MODES.map((m) => ({ value: m, label: t(`compare.${m}`) }))}
          containerClassName="min-w-[190px]"
        />
        {shown.map((name) => (
          <Select
            key={name}
            label={t(`filters.${LABELS[name]}`)}
            placeholder={t(`filters.${ALL[name]}`)}
            value={state[name]}
            onChange={(e) => onChange({ [name]: e.target.value })}
            options={options[name]}
            containerClassName="min-w-[170px]"
          />
        ))}
      </FilterBar>
    </Card>
  );
}
