"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { linkHref } from "@/lib/admin/links";
import type { AuditLink, AuditValueData } from "@/lib/admin/audit/types";
import { negativeAmount } from "@/lib/admin/audit/values";

/** A person or a record named by the API: a link when its page exists and the viewer may open it, else plain text. */
export function MaybeLink({ link, children, className }: { link: AuditLink | undefined; children: React.ReactNode; className?: string }) {
  const href = linkHref(link);
  return href ? (
    <Link href={href} className={className ?? "font-medium"}>
      {children}
    </Link>
  ) : (
    <>{children}</>
  );
}

/**
 * One side of a change, as the API formatted it (`text`, `format`, `link`). The web adds no words of its own to a
 * value: money, dates, enum labels and references arrive ready. Only the direction is ours: ISO dates and times, masked
 * values and JSON read left to right inside an Arabic page (bidi isolation); words and amounts ("240.00 د.إ", as A09
 * shows them) keep their own direction, with a negative number isolated so that its sign stays before it.
 */
export function AuditValue({ value }: { value: AuditValueData | null }) {
  const t = useTranslations("admin.audit");
  if (value === null) return <span className="text-ink-600">{t("noValue")}</span>;
  const text = value.text;
  if (text === null || text === "") {
    return value.format === "erased" ? <span className="text-ink-600">{t("drawer.reasonErased")}</span> : <span className="text-ink-600">{t("noValue")}</span>;
  }
  switch (value.format) {
    case "money":
      return (
        <bdi className="font-latin break-words">
          <Amount text={text} />
        </bdi>
      );
    case "date":
    case "datetime":
    case "masked":
      return (
        <bdi dir="ltr" className="font-latin break-words">
          {text}
        </bdi>
      );
    case "json":
      return (
        <code dir="ltr" className="block max-w-full font-latin text-xs break-words whitespace-pre-wrap">
          {text}
        </code>
      );
    case "reference":
      return (
        <MaybeLink link={value.link}>
          <bdi className="break-words">{text}</bdi>
        </MaybeLink>
      );
    default:
      // text, enum, bool, list, erased
      return <bdi className="break-words">{text}</bdi>;
  }
}

function Amount({ text }: { text: string }) {
  const negative = negativeAmount(text);
  if (negative === null) return text;
  return (
    <>
      {negative.before}
      <bdi dir="ltr">{negative.number}</bdi>
      {negative.after}
    </>
  );
}
