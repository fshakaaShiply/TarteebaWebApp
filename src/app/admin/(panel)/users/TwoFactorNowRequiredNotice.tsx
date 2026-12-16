"use client";

import { useTranslations } from "next-intl";
import { Button, Notice } from "@/components/admin";

/**
 * P6-X34: a save answered `meta.two_factor_now_required: true`, so someone now has to turn on two-step verification and meets
 * it at their next admin request. Stays until it is dismissed, so it is not lost with a toast.
 */
export function TwoFactorNowRequiredNotice({ scope, onDismiss }: { scope: "role" | "person"; onDismiss: () => void }) {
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
      {t(scope)}
    </Notice>
  );
}
