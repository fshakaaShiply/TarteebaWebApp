"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useToast } from "@/components/admin/Toast";
import { AdminApiError } from "./client";
import { useAdminErrorMessage } from "./errors";
import { isPeriodTooLong, useAuditError } from "./audit/errors";
import { useFinanceError } from "./finance/errors";
import { createExport, fetchExport, fetchExportUrl } from "./finance/endpoints";
import type { Ok, Schemas } from "./schemaTypes";

/*
 * Exports (finance §5.4, A1b §3): the page asks for a file with POST /admin/exports (202, queued), the API writes it in
 * the background, and the file is read through a 15-minute signed link. The browser polls the export every 2 seconds as
 * a background poll (X-Background-Poll, so an idle tab still times out) for up to 3 minutes, then fetches the link and
 * navigates to it. The link is never kept: a later "Download" asks for a fresh one. Needs reports.export, and the API
 * also checks the permission to read the data itself (403 FORBIDDEN).
 */

export type ExportFormat = Schemas["ExportFormat"];
export type ExportStatus = Schemas["ExportStatus"];

/** GET /admin/exports/{export} (typed by A7b): the same record the list and POST /admin/exports answer. */
export type ExportRecord = Ok<"admin.reporting.exports.show">["data"];

/** GET /admin/exports/{export}/url: the 15-minute signed link to the file. */
export type ExportUrl = Ok<"admin.reporting.exports.url">["data"];

export const EXPORT_STATUSES = ["queued", "running", "ready", "failed", "expired"] as const satisfies readonly ExportStatus[];
export const EXPORT_FAILURES = ["too_large", "internal_error", "worker_lost"] as const satisfies readonly NonNullable<ExportRecord["failure_code"]>[];

/**
 * The reports and the formats each offers (A1b §3.2; the A12 `kpi_<domain>` keys are the eight reports of P6-R44: Excel and CSV,
 * no PDF, the browser prints the page); the page shows only what the report supports.
 */
export const EXPORT_REPORTS = {
  payments: ["xlsx", "csv"],
  refunds: ["xlsx", "csv"],
  invoices: ["xlsx", "csv"],
  invoice_lines: ["xlsx", "csv"],
  credit_notes: ["xlsx", "csv"],
  vat_summary: ["xlsx", "csv", "pdf"],
  reconciliation_runs: ["xlsx", "csv"],
  reconciliation_items: ["xlsx", "csv"],
  wallet_transactions: ["xlsx", "csv"],
  // A13 (A6): the audit log, for system admins; the download is itself recorded in the log.
  audit_logs: ["xlsx", "csv"],
  // A12 (W1): one export per report domain, the table chosen by `group` (P6-R44).
  kpi_sales: ["xlsx", "csv"],
  kpi_occupancy: ["xlsx", "csv"],
  kpi_customers: ["xlsx", "csv"],
  kpi_quality: ["xlsx", "csv"],
  kpi_punctuality: ["xlsx", "csv"],
  kpi_staff: ["xlsx", "csv"],
  kpi_transport: ["xlsx", "csv"],
  kpi_subscriptions: ["xlsx", "csv"],
} as const satisfies Record<string, readonly ExportFormat[]>;

export type ExportReportKey = keyof typeof EXPORT_REPORTS;

export const EXPORT_POLL_MS = 2_000;
export const EXPORT_POLL_MAX_MS = 3 * 60_000;

/** Filters left unset are not sent (the API validates the rest and stores them with its own defaults). */
export function exportFilters(filters: Record<string, string | number | boolean | null | undefined | readonly string[]>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value === true ? 1 : value;
  }
  return out;
}

export type PollDeps = {
  read?: (id: number) => Promise<ExportRecord>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxMs?: number;
  intervalMs?: number;
  signal?: { aborted: boolean };
};

export class ExportStillRunning extends Error {
  constructor(readonly record: ExportRecord) {
    super("export still running");
    this.name = "ExportStillRunning";
  }
}

/** Reads the export until it is ready, failed or expired; throws ExportStillRunning when the time is up. */
export async function waitForExport(first: ExportRecord, deps: PollDeps = {}): Promise<ExportRecord> {
  const read = deps.read ?? ((id: number) => fetchExport(id, { background: true }));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const started = now();
  let record = first;
  while (record.status === "queued" || record.status === "running") {
    if (deps.signal?.aborted) throw new ExportStillRunning(record);
    if (now() - started >= (deps.maxMs ?? EXPORT_POLL_MAX_MS)) throw new ExportStillRunning(record);
    await sleep(deps.intervalMs ?? EXPORT_POLL_MS);
    record = await read(record.id);
  }
  return record;
}

/** Fetches a fresh signed link and opens it: the browser downloads the file. */
export async function downloadExport(id: number, navigate: (url: string) => void = (url) => window.location.assign(url)): Promise<ExportUrl> {
  const link = await fetchExportUrl(id);
  navigate(link.url);
  return link;
}

export type ExportRequest = { report: ExportReportKey; format: ExportFormat; filters?: Record<string, unknown> };

/** A refused export (422): the API's own sentence, in the request language: a report's filters and period are its to judge (A12, R6). */
function refusal(error: AdminApiError): string | null {
  if (error.code !== "VALIDATION_FAILED") return null;
  const sentences = Object.values(error.fieldErrors).flat().filter(Boolean);
  if (sentences.length > 0) return sentences.join(" ");
  return error.message && error.message !== error.code ? error.message : null;
}

/**
 * Starts an export and follows it to the download, with a toast for each step. One export runs at a time per button;
 * `busy` is true from the click until the file has been handed to the browser (or the wait gave up).
 */
export function useExport() {
  const t = useTranslations("admin.exports");
  const toast = useToast();
  const describe = useAdminErrorMessage();
  const financeError = useFinanceError();
  // The audit log's export answers AUDIT_PERIOD_TOO_LONG (a text search over 31 days): the API's own sentence.
  const auditError = useAuditError();
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const start = useCallback(
    async (request: ExportRequest) => {
      setBusy(true);
      try {
        const queued = await createExport({ report: request.report, format: request.format, filters: request.filters ?? {} });
        toast.info(t("preparing"));
        const done = await waitForExport(queued, { signal: { get aborted() { return !alive.current; } } });
        if (done.status === "ready") {
          await downloadExport(done.id);
          toast.success(t("ready", { file: done.file_name ?? "" }));
        } else if (done.status === "failed") {
          toast.error(t(`failure.${done.failure_code ?? "internal_error"}`));
        } else {
          toast.error(t("expired"));
        }
      } catch (error) {
        if (error instanceof ExportStillRunning) toast.info(t("stillRunning"));
        else toast.error(error instanceof AdminApiError ? (isPeriodTooLong(error) ? auditError(error) : refusal(error) ?? financeError(error)) : describe(error));
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [t, toast, describe, financeError, auditError],
  );

  return { start, busy };
}
