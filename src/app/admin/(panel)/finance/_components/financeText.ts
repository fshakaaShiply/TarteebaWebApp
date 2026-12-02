"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import type { StatusTone } from "@/components/admin";
import { pickText } from "@/lib/admin/catalog/fields";
import { businessToday, formatDateTime, formatIsoDate } from "@/lib/admin/format";
import type { InvoiceStatus, RefundStatus, Translatable } from "@/lib/admin/types";
import { formatAed } from "@/lib/money";

/*
 * Copy and colours for A09 (spec §27.5 status colours, §16 copy rules). Payment and refund states are the provider's:
 * the API sends their labels in both languages and the page shows them as they are (a refund "processing" is never
 * shown as refunded). Our own labels (admin.finance.enums.*) are for filters and anything without an API label.
 */

export const refundTone: Record<RefundStatus, StatusTone> = {
  requested: "neutral",
  processing: "neutral",
  succeeded: "success",
  failed: "danger",
};

export const invoiceTone: Record<InvoiceStatus, StatusTone> = {
  issued: "success",
  credited_partial: "neutral",
  credited_full: "neutral",
};

export function useFinanceText() {
  const t = useTranslations("admin.finance.enums");
  const locale = useLocale();
  return useMemo(() => {
    const label = (group: string, value: string, apiLabel?: Translatable | string | null, otherwise?: string) => {
      if (typeof apiLabel === "string" && apiLabel !== "") return apiLabel;
      if (apiLabel && typeof apiLabel === "object") {
        const text = pickText(apiLabel, locale);
        if (text) return text;
      }
      const key = `${group}.${value}`;
      if (t.has(key)) return t(key);
      return otherwise && t.has(`${group}.${otherwise}`) ? t(`${group}.${otherwise}`) : value;
    };
    return {
      locale,
      name: (value: Translatable | null | undefined) => (value ? pickText(value, locale) : ""),
      payment: (value: string, apiLabel?: Translatable | null) => label("payment", value, apiLabel),
      refund: (value: string, apiLabel?: Translatable | null) => label("refund", value, apiLabel),
      /** Billing's label: one language on the document resources, both on a payment's `invoice`. */
      invoice: (value: string, apiLabel?: Translatable | string | null) => label("invoice", value, apiLabel),
      payable: (value: string) => label("payable", value),
      /**
       * A refund reason: always the API's bilingual label (refund rows, credit notes, GET /admin/refund-reasons; the API
       * reads an unknown or missing code as "Other"), never a code. "—" only if a label is missing.
       */
      reason: (apiLabel: Translatable | null | undefined) => (apiLabel ? pickText(apiLabel, locale) : "") || "—",
      /**
       * Why a payment was handed to a person (`review_reason`): the API's own label in both languages, else ours for the
       * code, so a reason such as `refund_exceeds_capture` (R-47) is never shown as a raw code. A code that names a status
       * (`success_reported_for_{status}_payment`) reads as the general sentence.
       */
      paymentReview: (code: string | null | undefined, apiLabel?: Translatable | null) =>
        code ? label("paymentReview", /^success_reported_for_.+_payment$/.test(code) ? "success_reported" : code, apiLabel, "other") : "",
      /** Why a refund was flagged (`review.reason`): the same rule, with the refund reasons' own sentences. */
      refundReview: (code: string | null | undefined, apiLabel?: Translatable | null) => (code ? label("refundReview", code, apiLabel, "other") : ""),
      document: (value: string) => label("document", value),
      problem: (value: string) => label("problem", value),
      source: (value: string) => label("eventSource", value),
      requester: (value: string) => label("requester", value),
      /**
       * Finance amounts always carry two decimals, "AED 120.00" / "120.00 د.إ" (P2-35, D-13 Latin digits), so a
       * column never mixes "120" with "114.29" and the page reads like the printed invoice.
       */
      money: (fils: number | null | undefined) => (fils === null || fils === undefined ? "—" : formatAed(fils, locale, { fixed: true })),
      /** A local date "YYYY-MM-DD" as it is (no time zone to apply). */
      date: (iso: string | null | undefined) => formatIsoDate(iso, locale, "short"),
      /**
       * The Dubai date an instant falls on ("2027-11-16T22:30:00+00:00" → Wed 17 Nov 2027), for timestamps shown as a day
       * (a credit's expiry). `date` would print such a value as it came.
       */
      instantDate: (iso: string | null | undefined) => {
        const at = iso ? new Date(iso) : null;
        return at && !Number.isNaN(at.getTime()) ? formatIsoDate(businessToday(at), locale, "short") : "";
      },
      dateTime: (iso: string | null | undefined) => formatDateTime(iso, locale),
      /** A bilingual text from the API in the page language, else the other one. */
      either: (value: { ar: string | null; en: string | null } | null | undefined) =>
        value ? (locale === "en" ? value.en || value.ar : value.ar || value.en) || "" : "",
    };
  }, [t, locale]);
}

export type FinanceText = ReturnType<typeof useFinanceText>;
