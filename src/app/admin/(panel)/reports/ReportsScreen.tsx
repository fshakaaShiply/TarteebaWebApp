"use client";

import { RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ErrorState, LoadingBlock, Notice, PageHeader, PermissionDenied, TabPanel, Tabs } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { pickText } from "@/lib/admin/catalog/fields";
import { useServerFieldMessage } from "@/lib/admin/errors";
import { businessToday, formatDateTime } from "@/lib/admin/format";
import { useDebouncedValue } from "@/lib/admin/hooks";
import { REPORTS_READ } from "@/lib/admin/nav";
import { drawnKpis, isEmptyReport } from "@/lib/admin/reports/cards";
import { MAX_PERIOD_DAYS, OCCUPANCY_FUTURE_DAYS, readableDomains, resolveTab } from "@/lib/admin/reports/domains";
import { useReportFormat } from "@/lib/admin/reports/format";
import { useReport, useReportDefinitions } from "@/lib/admin/reports/hooks";
import { effectivePeriod, periodProblem } from "@/lib/admin/reports/period";
import { reportQuery } from "@/lib/admin/reports/url";
import type { ReportFilterName } from "@/lib/admin/reports/types";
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
 * from the same answer shape, with the words of the KPIs coming from the API in both languages.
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
  const report = useReport(domain, query, problem === null && settled && definitions.isSuccess);
  const answer = report.data;
  const placeholder = report.isPlaceholderData;

  // 403 while the page is open: the person's rights changed. Read the definitions again; the tab goes with them.
  const forbidden = report.error instanceof AdminApiError && report.error.status === 403;
  const { refetch: rereadDefinitions } = definitions;
  useEffect(() => {
    if (forbidden) void rereadDefinitions();
  }, [forbidden, report.errorUpdatedAt, rereadDefinitions]);

  const [drawn, setDrawn] = useState<string | null>(null);
  const onDrawn = useCallback(() => setDrawn(domain), [domain]);

  const refused = report.error instanceof AdminApiError && report.error.status === 422 ? report.error : null;
  const refusedDate = refused?.fieldErrors.to?.[0] ?? refused?.fieldErrors.from?.[0];
  const periodMessage = problem
    ? t(`errors.${problem.code}`, { days: problem.code === "occupancy_future" ? OCCUPANCY_FUTURE_DAYS : MAX_PERIOD_DAYS })
    : refusedDate
      ? serverMessage(refusedDate, t("errors.refusedBody"))
      : undefined;

  const printed = shown.flatMap((name) => {
    const value = state[name];
    const option = pickers.options[name].find((o) => o.value === value);
    return value && option ? [`${t(`filters.${LABEL[name]}`)}: ${option.label}`] : [];
  });

  if (definitions.isPending) return <LoadingBlock lines={6} />;
  if (definitions.isError && !definitions.data) return <ErrorState error={definitions.error} onRetry={() => void definitions.refetch()} title={t("errors.loadTitle")} />;
  if (!domain || !definition) return <PermissionDenied className="rounded-lg bg-surface shadow-card" />;

  const current = answer && answer.data.domain === domain ? answer : undefined;
  const renewing = report.isFetching && current !== undefined;
  const empty = current ? isEmptyReport(drawnKpis(current.data.kpis, definition.kpis)) : false;
  const ready = current !== undefined && !placeholder && (empty || drawn === domain);

  return (
    <div data-report-print data-ready={ready ? "true" : undefined} className="flex flex-col gap-4">
      <PageHeader
        title={t("title")}
        subtitle={current ? t("period", { from: format.date(current.data.period.from), to: format.date(current.data.period.to), days: current.data.period.days }) : t("subtitle")}
        actions={
          <>
            {current && !placeholder && <DomainExport key={domain} report={current.data} definition={definition} />}
            <Button variant="outline" onClick={() => void report.refetch()} loading={report.isFetching} icon={<RefreshCw aria-hidden className="size-4" />} className="print:hidden">
              {t("refresh")}
            </Button>
            <Button variant="outline" onClick={() => window.print()} className="print:hidden">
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

      <div className="hidden flex-col gap-1 print:flex" data-print-header>
        <h1 className="text-xl font-bold">{t("printing.title", { domain: pickText(definition.label, locale) })}</h1>
        <p>{t("printing.period")}: {t("period", { from: format.date(period.from), to: format.date(period.to), days: current?.data.period.days ?? 0 })}</p>
        <p>
          {t("printing.filters")}: {printed.length > 0 ? printed.join(ui("listSeparator") + " ") : t("printing.noFilters")}
        </p>
        {current && <p>{t("printing.generated", { time: formatDateTime(current.meta.generated_at, locale) })}</p>}
        {current && <p>{t("printing.version", { version: current.meta.definitions_version })}</p>}
      </div>

      <TabPanel id="reports" value={domain} className="flex flex-col gap-4">
        {current && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600 print:hidden" data-answer-info>
            <span>{t("madeAt", { time: formatDateTime(current.meta.generated_at, locale) })}</span>
            <span>{current.data.compare ? t("compareWith", { from: format.date(current.data.compare.from), to: format.date(current.data.compare.to) }) : t("compareNone")}</span>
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

        {report.isError && !refused && !current && <ErrorState error={report.error} onRetry={() => void report.refetch()} title={t("errors.loadTitle")} />}
        {report.isError && !refused && current && (
          <Notice tone="warning" action={<Button variant="secondary" size="sm" onClick={() => void report.refetch()}>{ui("retry")}</Button>}>
            {t("errors.refreshFailed", { time: formatDateTime(current.meta.generated_at, locale) })}
          </Notice>
        )}

        {!current && problem === null && !report.isError && <LoadingBlock lines={6} />}

        {current && (
          <div aria-busy={renewing || placeholder} className={renewing || placeholder ? "opacity-60 transition-opacity" : undefined}>
            {placeholder && (
              <Notice tone="neutral" className="mb-3">
                {t("periodDiffers", { from: format.date(current.data.period.from), to: format.date(current.data.period.to) })}
              </Notice>
            )}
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
