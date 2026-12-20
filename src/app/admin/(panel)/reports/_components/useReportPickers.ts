"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { fetchAllWorkers } from "@/lib/admin/endpoints";
import { isolate } from "@/lib/admin/format";
import { adminKeys } from "@/lib/admin/keys";
import { REPORT_CHANNELS } from "@/lib/admin/reports/domains";
import type { ReportFilterName } from "@/lib/admin/reports/types";
import type { ReportUrlState } from "@/lib/admin/reports/url";
import { useAdminSession } from "@/lib/admin/session";
import { useBookingText } from "../../bookings/_components/bookingText";
import { DRIVER_PICK_LIST_PERMISSIONS, PICK_LIST_PERMISSIONS, useChoiceOptions, useDriverPickList, useServiceChoices, useZoneChoices } from "../../_ops/options";

export type PickerOption = { value: string; label: string };

/**
 * The choices of the five report filters, each by name. A filter the person cannot pick from (no right to read its list) is
 * not offered, and so is never sent: it would narrow the figures out of sight. A value from a link that is not in its list
 * still shows (as "#id"), so the figures never look unfiltered.
 */
export function useReportPickers(selected: ReportUrlState) {
  const t = useTranslations("admin.reports.filters");
  const { can, canAny } = useAdminSession();
  const text = useBookingText();
  const choiceOptions = useChoiceOptions();
  const zones = useZoneChoices();
  const services = useServiceChoices();
  const canWorkers = can("workers.view");
  const workers = useQuery({ queryKey: adminKeys.workerOptions(), queryFn: fetchAllWorkers, staleTime: 60_000, enabled: canWorkers });
  const canDrivers = canAny(DRIVER_PICK_LIST_PERMISSIONS);
  const drivers = useDriverPickList();

  return useMemo(() => {
    const withSelected = (options: PickerOption[], value: string) =>
      value && !options.some((o) => o.value === value) ? [...options, { value, label: t("unknownChoice", { id: value }) }] : options;
    const available: Record<ReportFilterName, boolean> = {
      zone_id: canAny(PICK_LIST_PERMISSIONS),
      service_id: canAny(PICK_LIST_PERMISSIONS),
      channel: true,
      worker_id: canWorkers,
      driver_id: canDrivers,
    };
    const options: Record<ReportFilterName, PickerOption[]> = {
      zone_id: withSelected(choiceOptions(zones.data), selected.zone_id),
      service_id: withSelected(choiceOptions(services.data), selected.service_id),
      channel: REPORT_CHANNELS.map((c) => ({ value: c, label: text.source(c) })),
      worker_id: withSelected(
        [...(workers.data ?? [])].sort((a, b) => a.display_name.localeCompare(b.display_name)).map((w) => ({ value: String(w.id), label: isolate(w.display_name) })),
        selected.worker_id,
      ),
      driver_id: withSelected((drivers.data ?? []).map((d) => ({ value: String(d.id), label: isolate(d.name) })), selected.driver_id),
    };
    return { available, options };
  }, [t, canAny, canWorkers, canDrivers, choiceOptions, zones.data, services.data, workers.data, drivers.data, text, selected.zone_id, selected.service_id, selected.worker_id, selected.driver_id]);
}
