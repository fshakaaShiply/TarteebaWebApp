"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, Notice } from "@/components/admin";

/** A save met a newer version (409 STALE_VERSION): nothing was saved, and the reload says what it throws away. */
export function StaleNotice({ onReload, subject = "user" }: { onReload: () => void; subject?: "user" | "role" }) {
  const t = useTranslations("admin.users.stale");
  return (
    <Notice
      tone="warning"
      title={t(`${subject}Title`)}
      action={
        <Button variant="outline" size="sm" className="self-start" onClick={onReload} icon={<RefreshCw aria-hidden className="size-4" />}>
          {t("reload")}
        </Button>
      }
    >
      {t(`${subject}Body`)}
    </Notice>
  );
}
