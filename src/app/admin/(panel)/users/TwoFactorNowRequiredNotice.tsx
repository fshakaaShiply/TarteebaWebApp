"use client";

import { useTranslations } from "next-intl";
import { Button, Notice } from "@/components/admin";

/**
 * P6-X34: a save answered `meta.two_factor_now_required: true`, so someone now has to turn on two-step verification and meets
 * it at their next admin request. Stays until it is dismissed, so it is not lost with a toast: the caller keeps its
 * state above the form that was saved, and shows it for a person only while they have two-factor off (the API's answer
 * says that it became required, not that the person still has to turn it on).
 */
export function TwoFactorNowRequiredNotice({ role, onDismiss }: { /** The role's label; without one the notice is about one person. */ role?: string; onDismiss: () => void }) {
  const t = useTranslations("admin.users.twoFactorNow");
  return (
    <Notice
      tone="warning"
      title={t("title")}
      action={
        <Button variant="outline" size="sm" className="self-start" onClick={onDismiss}>
          {t("dismiss")}
        </Button>
      }
    >
      {role === undefined ? t("person") : t("role", { name: role })}
    </Notice>
  );
}
