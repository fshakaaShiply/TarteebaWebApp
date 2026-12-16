"use client";

import { Download, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Dialog, Notice, Select, TextField } from "@/components/admin";
import { auditExportFilters, exportPeriod, isBoundedTextSearch, periodLimitDays, pickerBounds, periodExceedsLimit, rangeValid, TEXT_SEARCH_MAX_DAYS, type AuditFilters } from "@/lib/admin/audit/query";
import { EXPORT_REPORTS, useExport, type ExportFormat, type ExportRequest } from "@/lib/admin/exports";
import { businessToday } from "@/lib/admin/format";
import { useAdminSession } from "@/lib/admin/session";

/**
 * Export of the audit log (reports.export; the API also needs audit.view). The file holds what the filters on screen
 * match, in a period of up to 366 days (31 for a text search with no record or request chosen: the same rule as the
 * list). The dialog says what the API does: every download is itself written to the log (`audit_log.exported`).
 *
 * The export is followed from here, not from the dialog: the dialog closes on the confirm, the file is queued and ready
 * only later. One export runs at a time, since each is recorded. The button then stays focusable (aria-disabled), so the
 * closing dialog can give the focus back to it.
 */
export function AuditExport({ filters, metaFrom, metaTo }: { filters: AuditFilters; metaFrom: string | null | undefined; metaTo: string | null | undefined }) {
  const t = useTranslations("admin.audit.export");
  const { can } = useAdminSession();
  const { start, busy } = useExport();
  const [open, setOpen] = useState(false);
  if (!can("reports.export")) return null;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => !busy && setOpen(true)}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        icon={busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />}
      >
        {t("button")}
      </Button>
      {open && (
        <ExportDialog
          filters={filters}
          metaFrom={metaFrom}
          metaTo={metaTo}
          onClose={() => setOpen(false)}
          onConfirm={(request) => {
            setOpen(false);
            void start(request);
          }}
        />
      )}
    </>
  );
}

type DialogProps = {
  filters: AuditFilters;
  metaFrom: string | null | undefined;
  metaTo: string | null | undefined;
  onClose: () => void;
  onConfirm: (request: ExportRequest) => void;
};

function ExportDialog({ filters, metaFrom, metaTo, onClose, onConfirm }: DialogProps) {
  const t = useTranslations("admin.audit.export");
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
          <Button onClick={() => onConfirm({ report: "audit_logs", format, filters: auditExportFilters(scoped) })} disabled={!valid}>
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
