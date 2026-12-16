"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, EmptyState, TextField } from "@/components/admin";
import { EMPTY_AUDIT_FILTERS, auditApiQuery, auditFiltersToParams, looksLikeReference, searchValid } from "@/lib/admin/audit/query";
import type { AuditRow } from "@/lib/admin/audit/types";
import { fetchAuditLogs } from "@/lib/admin/endpoints";
import { addDaysIso, businessToday } from "@/lib/admin/format";
import { adminKeys } from "@/lib/admin/keys";
import { AuditDetailDrawer } from "../audit/AuditDetailDrawer";
import { AuditTable } from "../audit/AuditTable";

/** The days the card looks back, today included (P6-A54); the empty text says the same number. */
export const RECENT_DAYS = 30;
const ROWS = 10;

/**
 * The design's audit section under the users table (P6-A42, P6-A54): the latest ten entries of every group over the last
 * 30 days, a search that opens the full log, and the way to it. Shown only with `audit.view`: the caller checks it, and
 * the API refuses the log to everyone else anyway.
 */
export function RecentActivityCard() {
  const t = useTranslations("admin.users.recent");
  const router = useRouter();
  const [text, setText] = useState("");
  const [open, setOpen] = useState<AuditRow | null>(null);

  const from = addDaysIso(businessToday(), -(RECENT_DAYS - 1));
  const query = auditApiQuery({ ...EMPTY_AUDIT_FILTERS, from }, ROWS);
  const list = useQuery({ queryKey: adminKeys.auditList(query), queryFn: () => fetchAuditLogs(query) });

  const search = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q === "" || !searchValid(q)) return;
    // A text search without a period covers the API's default 7 days only: it takes the card's own 30. A reference is
    // searched in the whole log.
    router.push(`/admin/audit?${auditFiltersToParams({ ...EMPTY_AUDIT_FILTERS, q, from: looksLikeReference(q) ? "" : from }).toString()}`);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg/7 font-bold text-ink-900">{t("title")}</h2>
          <p className="text-sm text-ink-600">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <form onSubmit={search} role="search" className="flex items-end gap-2">
            <TextField
              label={t("search")}
              placeholder={t("searchPlaceholder")}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={100}
              containerClassName="min-w-[220px]"
            />
            <Button type="submit" variant="secondary" disabled={!searchValid(text) || text.trim() === ""}>
              {t("searchSubmit")}
            </Button>
          </form>
          <Link href="/admin/audit" className="touch-target inline-flex items-center text-sm font-bold text-petrol-700">
            {t("fullLog")}
          </Link>
        </div>
      </div>
      <div data-ready={list.data ? "true" : undefined}>
        <AuditTable
          rows={list.data?.data}
          meta={undefined}
          loading={list.isPending}
          fetching={list.isFetching && !list.isPending}
          error={list.error}
          onRetry={() => void list.refetch()}
          empty={<EmptyState title={t("empty")} />}
          onPageChange={() => undefined}
          onOpen={setOpen}
        />
      </div>
      <AuditDetailDrawer
        id={open?.id ?? null}
        fallbackTitle={open?.action_label ?? ""}
        onClose={() => setOpen(null)}
        onShowRequest={(request) => {
          setOpen(null);
          router.push(`/admin/audit?request_id=${encodeURIComponent(request)}`);
        }}
      />
    </Card>
  );
}
