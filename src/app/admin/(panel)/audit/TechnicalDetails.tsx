"use client";

import { useTranslations } from "next-intl";
import { LtrText } from "@/components/admin";
import type { AuditDetail } from "@/lib/admin/audit/types";

/** IP address, device, request id and how many entries one request wrote (P6-A12: the "technical" view). */
export function TechnicalDetails({ technical, onShowRequest }: { technical: AuditDetail["technical"]; onShowRequest: (requestId: string) => void }) {
  const t = useTranslations("admin.audit.drawer");
  const requestId = technical.request_id;
  const same = technical.same_request_count;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-ink-600">{t("ip")}</dt>
      <dd>{technical.ip ? <LtrText>{technical.ip}</LtrText> : <span className="text-ink-600">{t("notRecorded")}</span>}</dd>
      <dt className="text-ink-600">{t("device")}</dt>
      <dd className="min-w-0 break-words">
        {technical.user_agent ? (
          <bdi dir="ltr" className="font-latin text-xs">
            {technical.user_agent}
          </bdi>
        ) : (
          <span className="text-ink-600">{t("notRecorded")}</span>
        )}
      </dd>
      <dt className="text-ink-600">{t("requestId")}</dt>
      <dd className="flex min-w-0 flex-col items-start gap-1">
        {requestId ? <LtrText className="break-all">{requestId}</LtrText> : <span className="text-ink-600">{t("notRecorded")}</span>}
        {requestId && same !== null && same > 1 && (
          <>
            <span className="text-ink-600">{t("sameRequest", { count: same })}</span>
            <button type="button" onClick={() => onShowRequest(requestId)} className="touch-target w-fit text-start font-bold text-petrol-700">
              {t("showSameRequest")}
            </button>
          </>
        )}
      </dd>
    </dl>
  );
}
