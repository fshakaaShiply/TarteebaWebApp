"use client";

import { useLocale, useTranslations } from "next-intl";
import { DataTable, LtrText, type Column } from "@/components/admin";
import type { AuditMeta, AuditRow } from "@/lib/admin/audit/types";
import { formatDateTime } from "@/lib/admin/format";
import { MaybeLink } from "./AuditValue";

type Props = {
  rows: readonly AuditRow[] | undefined;
  meta: AuditMeta | undefined;
  loading: boolean;
  fetching: boolean;
  error: unknown;
  onRetry: () => void;
  empty: React.ReactNode;
  onPageChange: (page: number) => void;
  onOpen: (row: AuditRow) => void;
};

/** The log as a table (design AdminUsers: time, person, action, record, before, after); the action opens the entry. */
export function AuditTable({ rows, meta, loading, fetching, error, onRetry, empty, onPageChange, onOpen }: Props) {
  const t = useTranslations("admin.audit");
  const locale = useLocale();
  const time = (row: AuditRow) => formatDateTime(row.created_at, locale);

  const columns: Column<AuditRow>[] = [
    {
      id: "time",
      header: t("columns.time"),
      cell: (r) => (
        // Arabic dates are words ("23 أكتوبر 2026، 16:31"): they keep the text's own direction, like every other screen.
        <bdi className="whitespace-nowrap">{time(r)}</bdi>
      ),
    },
    {
      id: "person",
      header: t("columns.person"),
      cell: (r) => (
        <MaybeLink link={r.actor.link}>
          <bdi>{r.actor.label}</bdi>
        </MaybeLink>
      ),
    },
    {
      id: "action",
      header: t("columns.action"),
      cell: (r) => (
        <span className="flex flex-col items-start gap-0.5">
          <button
            type="button"
            onClick={() => onOpen(r)}
            aria-label={t("openEntry", { action: r.action_label, time: time(r) })}
            className="touch-target text-start font-bold text-petrol-700 hover:underline"
          >
            {r.action_label}
          </button>
          {r.group_label && <span className="text-xs text-ink-600">{r.group_label}</span>}
        </span>
      ),
    },
    {
      id: "record",
      header: t("columns.record"),
      cell: (r) =>
        r.subject ? (
          <span className="flex flex-col">
            <span className="text-xs text-ink-600">{r.subject.type_label}</span>
            <MaybeLink link={r.subject.link}>
              <bdi className="break-words">{r.subject.label}</bdi>
            </MaybeLink>
            {r.subject.reference && r.subject.reference !== r.subject.label && <LtrText className="text-xs text-ink-600">{r.subject.reference}</LtrText>}
            {r.subject.missing && <span className="text-xs text-ink-600">{t("missingRecord")}</span>}
          </span>
        ) : (
          "—"
        ),
    },
    { id: "before", header: t("columns.before"), cell: (r) => <Summary text={r.summary.before} /> },
    { id: "after", header: t("columns.after"), cell: (r) => <Summary text={r.summary.after} /> },
  ];

  return (
    <DataTable
      caption={t("caption")}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      loading={loading}
      fetching={fetching}
      error={error}
      onRetry={onRetry}
      empty={empty}
      pagination={meta ? { meta, onPageChange } : undefined}
      minWidth={1000}
    />
  );
}

function Summary({ text }: { text: string | null }) {
  return text ? <bdi className="text-sm break-words">{text}</bdi> : <span className="text-ink-600">—</span>;
}
