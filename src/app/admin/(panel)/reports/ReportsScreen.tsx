"use client";

import { RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { Button, ErrorState, LoadingBlock, Notice, PageHeader, PermissionDenied, TabPanel, Tabs, useToast } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { pickText } from "@/lib/admin/catalog/fields";
import { useAdminErrorMessage, useServerFieldMessage } from "@/lib/admin/errors";
import { businessToday, formatDateTime, isolate } from "@/lib/admin/format";
import { useDebouncedValue } from "@/lib/admin/hooks";
import { REPORTS_READ } from "@/lib/admin/nav";
import { drawnKpis, isEmptyReport } from "@/lib/admin/reports/cards";
import { MAX_PERIOD_DAYS, OCCUPANCY_FUTURE_DAYS, REPORT_FILTERS, readableDomains, resolveTab } from "@/lib/admin/reports/domains";
import { useReportFormat } from "@/lib/admin/reports/format";
import { useReport, useReportDefinitions, useRightsChanges } from "@/lib/admin/reports/hooks";
import { effectivePeriod, periodProblem } from "@/lib/admin/reports/period";
import { reportQuery } from "@/lib/admin/reports/url";
import type { DomainDefinition, ReportFilterName } from "@/lib/admin/reports/types";
import { useAdminSession } from "@/lib/admin/session";
import { RequirePermission } from "../../_components/RequirePermission";
import { DomainExport } from "./_components/DomainExport";
import { ReportBody } from "./_components/ReportBody";
import { ReportFilters } from "./_components/ReportFilters";
import { useReportPickers } from "./_components/useReportPickers";
import { useReportUrl } from "./_components/useReportUrl";
import "./reports.print.css";

/** How long the date fields stay still before a report is asked for that period (a year typed digit by digit is not five periods). */
const PERIOD_DEBOUNCE_MS = 400;

/**
 * A12 reports (design reports §6; any reports.view.*). The tabs are the domains the definitions say the person may read, in
 * the design's order; the tab, period, comparison and filters live in the URL. One set of components draws every domain
 * from the same answer shape, with the words of the KPIs coming from the API in both languages. What is printed, and what
 * is said about the figures, is read from the answer on screen: while the next one loads, that is still the last one.
 */
export function ReportsScreen() {
  return (
    <RequirePermission anyOf={REPORTS_READ}>
      <ReportsContent />
    </RequirePermission>
  );
}

function ReportsContent() {
  const t = useTranslations("admin.reports");
  const ui = useTranslations("admin.ui");
  const locale = useLocale();
  const format = useReportFormat();
  const serverMessage = useServerFieldMessage();
  const describe = useAdminErrorMessage();
  const toast = useToast();
  const { me } = useAdminSession();
  const { state, set, reset, filtered } = useReportUrl();
  const [today] = useState(() => businessToday());

  const definitions = useReportDefinitions();
  const readable = useMemo(() => readableDomains(definitions.data), [definitions.data]);
  const domain = resolveTab(readable, state.tab);
  const definition = readable.find((d) => d.domain === domain);

  // The filters this domain takes AND the person can pick from: only those are shown and sent. Any other would be a 422
  // (or narrow the figures out of sight); a value for another tab's filter stays in the URL for the way back.
  const pickers = useReportPickers(state);
  const shown = useMemo(() => (definition?.filters ?? []).filter((name: ReportFilterName) => pickers.available[name]), [definition, pickers.available]);

  const period = effectivePeriod(state, today);
  const problem = domain ? periodProblem(period, domain, today) : null;
  const dFrom = useDebouncedValue(state.from, PERIOD_DEBOUNCE_MS);
  const dTo = useDebouncedValue(state.to, PERIOD_DEBOUNCE_MS);
  const settled = dFrom === state.from && dTo === state.to;
  const query = useMemo(() => reportQuery({ ...state, from: dFrom, to: dTo }, shown), [state, dFrom, dTo, shown]);
  // Only a period the API would take is ever sent: by the query and by the refresh button (a refetch asks even when disabled).
  const askable = problem === null && settled;
  const report = useReport(domain, query, askable && definition !== undefined);
  const renew = () => {
    if (askable) void report.refetch();
  };
  const answer = report.data;
  const placeholder = report.isPlaceholderData;

  // 403 while the page is open: the person's rights changed. The tab goes once the definitions were read again.
  const onLost = useCallback((lost: DomainDefinition) => toast.error(t("errors.accessLost", { report: pickText(lost.label, locale) })), [toast, t, locale]);
  const { refused: forbidden, denied } = useRightsChanges(domain, definitions, report, onLost);

  const [drawn, setDrawn] = useState<string | null>(null);
  const onDrawn = useCallback(() => setDrawn(domain), [domain]);

  const refused = report.error instanceof AdminApiError && report.error.status === 422 ? report.error : null;
  const refusedDate = refused?.fieldErrors.to?.[0] ?? refused?.fieldErrors.from?.[0];
  const periodMessage = problem
    ? t(`errors.${problem.code}`, { days: problem.code === "occupancy_future" ? OCCUPANCY_FUTURE_DAYS : MAX_PERIOD_DAYS })
    : refusedDate
      ? serverMessage(refusedDate, t("errors.refusedBody"))
      : undefined;

  if (definitions.isPending) return <LoadingBlock lines={6} />;
  if (denied) return <PermissionDenied className="rounded-lg bg-surface shadow-card" />;
  if (definitions.isError && !definitions.data) return <ErrorState error={definitions.error} onRetry={() => void definitions.refetch()} title={t("errors.loadTitle")} />;
  if (!domain || !definition) return <PermissionDenied className="rounded-lg bg-surface shadow-card" />;

  // A refused answer is not shown, not even the one from before: the figures in it are no longer this person's to see.
  const current = answer && answer.data.domain === domain && !forbidden ? answer : undefined;
  const renewing = report.isFetching && current !== undefined;
  const empty = current ? isEmptyReport(drawnKpis(current.data.kpis, definition.kpis), current.data) : false;
  const ready = current !== undefined && !placeholder && (empty || drawn === domain);

  const dates = (range: { from: string; to: string }) => ({ from: format.date(range.from), to: format.date(range.to) });
  const compared = current && (current.data.compare ? t("compareWith", dates(current.data.compare)) : t("compareNone"));
  // The filters of the answer (its own echo), by name: not those of the fields, which may already be ahead of it.
  const applied = REPORT_FILTERS.flatMap((name) => {
    const value = current?.data.filters[name] ?? null;
    if (value === null) return [];
    const option = pickers.options[name].find((o) => o.value === String(value));
    return [`${t(`filters.${LABEL[name]}`)}: ${option?.label ?? t("filters.unknownChoice", { id: value })}`];
  });

  return (
    <div data-report-print data-ready={ready ? "true" : undefined} className="flex flex-col gap-4">
      <PageHeader
        className="print:hidden"
        title={t("title")}
        subtitle={current ? t("period", { ...dates(current.data.period), days: current.data.period.days }) : t("subtitle")}
        actions={
          <>
            {current && <DomainExport key={domain} report={current.data} definition={definition} waiting={placeholder} />}
            <Button variant="outline" onClick={renew} disabled={!askable} loading={report.isFetching} icon={<RefreshCw aria-hidden className="size-4" />} className="print:hidden">
              {t("refresh")}
            </Button>
            <Button variant="outline" onClick={() => window.print()} disabled={!current} className="print:hidden">
              {t("print")}
            </Button>
          </>
        }
      />

      <Tabs
        id="reports"
        label={t("tabsLabel")}
        items={readable.map((d) => ({ value: d.domain, label: pickText(d.label, locale) }))}
        value={domain}
        onValueChange={(tab) => set({ tab: tab as typeof domain })}
        className="print:hidden"
      />

      <ReportFilters
        state={state}
        period={period}
        today={today}
        shown={shown}
        options={pickers.options}
        error={periodMessage}
        onChange={set}
        onReset={reset}
        canReset={filtered}
      />

      {current && (
        <div className="hidden flex-col gap-1 print:flex" data-print-header>
          <h1 className="text-xl font-bold">{t("printing.title", { domain: pickText(definition.label, locale) })}</h1>
          <p>
            {t("printing.period")}: {t("period", { ...dates(current.data.period), days: current.data.period.days })}
          </p>
          <p>{compared}</p>
          <p>
            {t("printing.filters")}: {applied.length > 0 ? applied.join(ui("listSeparator")) : t("printing.noFilters")}
          </p>
          <p>{t("printing.generated", { time: formatDateTime(current.meta.generated_at, locale) })}</p>
          <p>{t("printing.version", { version: isolate(current.meta.definitions_version, "ltr") })}</p>
        </div>
      )}

      <TabPanel id="reports" value={domain} className="flex flex-col gap-4">
        {current && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600 print:hidden" data-answer-info>
            <span>{t("madeAt", { time: formatDateTime(current.meta.generated_at, locale) })}</span>
            <span>{compared}</span>
            {renewing && (
              <span role="status" className="font-bold text-ink-900">
                {t("updating")}
              </span>
            )}
          </div>
        )}

        {refused && (
          <Notice tone="danger" title={t("errors.refusedTitle")}>
            {Object.values(refused.fieldErrors).flat().length > 0
              ? Object.values(refused.fieldErrors).flat().map((m, i) => <p key={i}>{serverMessage(m, t("errors.refusedBody"))}</p>)
              : t("errors.refusedBody")}
          </Notice>
        )}

        {report.isError && !refused && !current && <ErrorState error={report.error} onRetry={renew} title={t("errors.loadTitle")} />}
        {report.isError && !refused && current && (
          <Notice
            tone="warning"
            className="print:hidden"
            action={
              <Button variant="secondary" size="sm" onClick={renew} disabled={!askable} loading={report.isFetching}>
                {ui("retry")}
              </Button>
            }
          >
            <p>{t("errors.refreshFailed", { time: formatDateTime(current.meta.generated_at, locale) })}</p>
            <p>{describe(report.error)}</p>
          </Notice>
        )}
        {problem !== null && (
          <Notice tone="neutral" className="print:hidden">
            {current ? t("periodDiffers", dates(current.data.period)) : t("errors.fixPeriod")}
          </Notice>
        )}

        {!current && problem === null && !report.isError && <LoadingBlock lines={6} />}

        {current && (
          <div aria-busy={renewing || placeholder} className={renewing || placeholder ? "opacity-60 transition-opacity print:opacity-100" : undefined}>
            <ReportBody
              key={domain}
              report={current.data}
              meta={current.meta}
              definition={definition}
              showAggregates={me.roles.includes("system_admin")}
              onDrawn={onDrawn}
            />
          </div>
        )}
      </TabPanel>
    </div>
  );
}

const LABEL = { zone_id: "zone", service_id: "service", channel: "channel", worker_id: "worker", driver_id: "driver" } as const;
