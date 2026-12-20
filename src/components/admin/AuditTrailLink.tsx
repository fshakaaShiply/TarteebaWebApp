"use client";

import clsx from "clsx";
import { History } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { auditTrailHref } from "@/lib/admin/audit/query";
import { useOptionalAdminSession } from "@/lib/admin/session";

/**
 * "Change history" on a record's page (P6-A43): opens the audit log filtered to this record, with its related records
 * (a booking's visits, payments and refunds; a customer's addresses, devices and wallet). `subjectType` is the API's
 * short record key (booking, customer, worker, subscription, payment, complaint, setting, staff_user) and `subjectId`
 * its id, ULID, reference or setting key. Hidden without audit.view: the API refuses the log to everyone else anyway.
 * `name` is the record's own name, so the link reads "Change history of TRB-0001" to a screen reader.
 */
export function AuditTrailLink({ subjectType, subjectId, name, className }: { subjectType: string; subjectId: string | number; name?: string; className?: string }) {
  const t = useTranslations("admin.audit.trail");
  const session = useOptionalAdminSession();
  if (!session?.can("audit.view")) return null;
  return (
    <Link
      href={auditTrailHref(subjectType, subjectId)}
      aria-label={name ? t("label", { name }) : undefined}
      className={clsx("touch-target inline-flex w-fit items-center gap-1.5 text-sm font-bold text-petrol-700", className)}
    >
      <History aria-hidden className="size-4" />
      {t("link")}
    </Link>
  );
}
