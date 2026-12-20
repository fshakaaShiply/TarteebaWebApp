"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, EmptyState, Notice, PageHeader } from "@/components/admin";
import { useAuditFilterOptions, useAuditList, useAuditUrlFilters } from "@/lib/admin/audit/hooks";
import { isPeriodTooLong, useAuditError } from "@/lib/admin/audit/errors";
import type { AuditRow } from "@/lib/admin/audit/types";
import { formatIsoDate } from "@/lib/admin/format";
import { useDebouncedValue } from "@/lib/admin/hooks";
import { linkHref } from "@/lib/admin/links";
import { RequirePermission } from "../../_components/RequirePermission";
import { AuditDetailDrawer } from "./AuditDetailDrawer";
import { AuditExport } from "./AuditExport";
import { AuditFilters } from "./AuditFilters";
import { AuditTable } from "./AuditTable";

/**
 * A13 audit log (spec §17, P6 admin design §6.1; audit.view): who changed what and when, with filters in the URL, one
 * entry's differences in a drawer, and an export that is itself recorded in the log. Labels come from the API.
 */
export function AuditScreen() {
  return (
    <RequirePermission anyOf={["audit.view"]}>
      <AuditPage />
    </RequirePermission>
  );
}

function AuditPage() {
  const t = useTranslations("admin.audit");
  const locale = useLocale();
  const describe = useAuditError();
  const { filters, set, replace, setPage, reset, filtered } = useAuditUrlFilters();
  const options = useAuditFilterOptions();

  // Text boxes write the URL at every key; the list follows them after a pause.
  const q = useDebouncedValue(filters.q, 300);
  const subjectId = useDebouncedValue(filters.subject_id, 300);
  const requestId = useDebouncedValue(filters.request_id, 300);
  const list = useAuditList({ ...filters, q, subject_id: subjectId, request_id: requestId });

  const meta = list.data?.meta;
  useEffect(() => {
    if (meta && !list.isPlaceholderData && meta.current_page > Math.max(1, meta.last_page) && filters.page > 1) setPage(Math.max(1, meta.last_page));
  }, [meta, list.isPlaceholderData, filters.page, setPage]);

  const [open, setOpen] = useState<AuditRow | null>(null);
  const periodError = list.isError && isPeriodTooLong(list.error);
  const resolved = meta?.resolved ?? null;
  const referenceMissing = resolved?.q_kind === "reference" && resolved.subject === null;
  const showing = meta ? (meta.from && meta.to ? t("showing", { from: formatIsoDate(meta.from, locale, "short"), to: formatIsoDate(meta.to, locale, "short") }) : t("showingAll")) : null;

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={<AuditExport filters={filters} metaFrom={meta?.from} metaTo={meta?.to} />}
      />
      <Card>
        <AuditFilters
          filters={filters}
          set={set}
          reset={reset}
          filtered={filtered}
          options={options.data}
          optionsError={options.isError}
          onRetryOptions={() => void options.refetch()}
        />
        {periodError && (
          <Notice tone="warning" title={t("periodError")}>
            {describe(list.error)}
          </Notice>
        )}
        {!periodError && !referenceMissing && showing && <p className="text-xs text-ink-600">{showing}</p>}
        {!periodError && resolved?.q_kind === "reference" && resolved.subject && (
          <Notice tone="info">
            {t("resolved", { label: resolved.subject.label })}{" "}
            {linkHref(resolved.subject.link) && (
              <Link href={linkHref(resolved.subject.link) as string} className="font-bold">
                {resolved.subject.label}
              </Link>
            )}
          </Notice>
        )}
        {!periodError && (
          // The data region: PF7 times the screen until its first answer has rendered here (performance §3.11).
          <div data-ready={list.data ? "true" : undefined}>
          <AuditTable
            rows={list.data?.data}
            meta={meta}
            loading={list.isPending && list.fetchStatus !== "idle"}
            fetching={list.isFetching && !list.isPending}
            error={list.error}
            onRetry={() => void list.refetch()}
            empty={
              referenceMissing ? (
                <EmptyState title={t("referenceNotFound")} body={t("referenceNotFoundBody")} />
              ) : (
                <EmptyState title={filtered ? t("empty") : t("emptyPlain")} body={filtered ? t("emptyBody") : undefined} />
              )
            }
            onPageChange={setPage}
            onOpen={setOpen}
          />
          </div>
        )}
      </Card>
      <AuditDetailDrawer
        id={open?.id ?? null}
        fallbackTitle={open?.action_label ?? ""}
        onClose={() => setOpen(null)}
        onShowRequest={(request) => {
          setOpen(null);
          replace({ request_id: request });
        }}
      />
    </>
  );
}
