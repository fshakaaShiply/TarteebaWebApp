"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Select } from "@/components/admin";
import { fetchQualityWorkers } from "@/lib/admin/quality/endpoints";
import { qualityKeys } from "@/lib/admin/quality/keys";
import { useAdminSession } from "@/lib/admin/session";

/**
 * The worker filter of the inbox and the ratings list: every worker by name from GET /admin/quality/workers (P5-Q131). The
 * list carries each worker's employment status, which is HR data, so it is for complaints.manage holders only: the
 * accountant, who reads the inbox too, gets 403 from the API and is not offered the picker (the filter still works from
 * a link with `worker_id`). A worker who left stays in the list, marked, since a case or a rating can name her.
 */
export function WorkerFilter({ value, onChange }: { value: string; onChange: (workerId: string) => void }) {
  const f = useTranslations("admin.quality.filters");
  const { can } = useAdminSession();
  const allowed = can("complaints.manage");
  const workers = useQuery({ queryKey: qualityKeys.workers(), queryFn: fetchQualityWorkers, staleTime: 5 * 60_000, enabled: allowed });
  if (!allowed) return null;
  const options = (workers.data ?? []).map((w) => ({
    value: String(w.id),
    label: w.employment_status === "active" ? `${w.name} (${w.employee_no})` : `${w.name} (${w.employee_no}) · ${f(`workerStatus.${w.employment_status}`)}`,
  }));
  // A worker named by a link but missing from the list (the list is still loading, or it failed): keep her selected.
  const selected = value !== "" && !options.some((o) => o.value === value) ? [{ value, label: f("workerNo", { id: value }) }] : [];
  return (
    <Select
      label={f("worker")}
      placeholder={workers.isError ? f("workersFailed") : f("allWorkers")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[...options, ...selected]}
      containerClassName="min-w-[200px]"
    />
  );
}
