"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Dialog, Notice, Select, TextField } from "@/components/admin";
import { exportPeriod, isBoundedTextSearch, periodLimitDays, pickerBounds, periodExceedsLimit, rangeValid, TEXT_SEARCH_MAX_DAYS, type AuditFilters } from "@/lib/admin/audit/query";
import { EXPORT_REPORTS, exportFilters, useExport, type ExportFormat } from "@/lib/admin/exports";
import { businessToday } from "@/lib/admin/format";
import { useAdminSession } from "@/lib/admin/session";

/**
 * Export of the audit log (reports.export; the API also needs audit.view). The file holds what the filters on screen
 * match, in a period of up to 366 days (31 for a text search with no record or request chosen: the same rule as the
 * list). The dialog says what the API does: every download is itself written to the log (`audit_log.exported`).
 */
export function AuditExport({ filters, metaFrom, metaTo }: { filters: AuditFilters; metaFrom: string | null | undefined; metaTo: string | null | undefined }) {
  const t = useTranslations("admin.audit.export");
  const { can } = useAdminSession();
  const [open, setOpen] = useState(false);
  if (!can("reports.export")) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} icon={<Download aria-hidden className="size-4" />}>
        {t("button")}
      </Button>
      {open && <ExportDialog filters={filters} metaFrom={metaFrom} metaTo={metaTo} onClose={() => setOpen(false)} />}
    </>
  );
}

function ExportDialog({ filters, metaFrom, metaTo, onClose }: { filters: AuditFilters; metaFrom: string | null | undefined; metaTo: string | null | undefined; onClose: () => void }) {
  const t = useTranslations("admin.audit.export");
  const { start, busy } = useExport();
  const initial = exportPeriod(filters, metaFrom, metaTo, businessToday());
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  // The period of the file, under the rules of the filters on screen.
  const scoped = { ...filters, from, to };
  const bounds = pickerBounds(scoped);
  const textBound = isBoundedTextSearch(filters);
  const complete = from !== "" && to !== "";
  const valid = complete && rangeValid(scoped) && !periodExceedsLimit(scoped);

  const submit = () => {
    if (!valid) return;
    void start({
      report: "audit_logs",
      format,
      filters: exportFilters({
        from,
        to,
        q: filters.q.trim().length >= 2 ? filters.q.trim() : undefined,
        actor_type: filters.actor_type,
        actor_id: filters.actor_id,
        group: filters.group,
        action: filters.action,
        subject_type: filters.subject_type,
        subject_id: filters.subject_id,
        request_id: filters.request_id,
      }),
    });
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={t("title")}
      description={t("intro")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={submit} disabled={!valid} loading={busy}>
            {t("confirm")}
          </Button>
        </>
      }
    >
      <Notice tone="info">{t("recorded")}</Notice>
      <div className="flex flex-wrap gap-3">
        <TextField
          type="date"
          label={t("from")}
          value={from}
          min={bounds.fromMin}
          max={bounds.fromMax}
          onChange={(e) => setFrom(e.target.value)}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[160px] flex-1"
        />
        <TextField
          type="date"
          label={t("to")}
          value={to}
          min={bounds.toMin}
          max={bounds.toMax}
          onChange={(e) => setTo(e.target.value)}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[160px] flex-1"
          error={complete && !rangeValid(scoped) ? t("rangeInvalid") : undefined}
        />
      </div>
      {!complete && <p className="text-xs font-medium text-warning-700">{t("periodRequired")}</p>}
      {complete && rangeValid(scoped) && periodExceedsLimit(scoped) && (
        <p role="alert" className="text-xs font-medium text-danger-700">
          {t("periodTooLong", { days: periodLimitDays(scoped) })}
        </p>
      )}
      {textBound && <p className="text-xs text-ink-600">{t("periodTextLimit", { days: TEXT_SEARCH_MAX_DAYS })}</p>}
      <Select
        label={t("format")}
        value={format}
        onChange={(e) => setFormat(e.target.value as ExportFormat)}
        options={EXPORT_REPORTS.audit_logs.map((f) => ({ value: f, label: t(`formats.${f}`) }))}
      />
    </Dialog>
  );
}
