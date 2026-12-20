"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Notice } from "@/components/admin";
import { useUsersError } from "@/lib/admin/users/errors";

/**
 * A save met a newer version (409 STALE_VERSION): nothing was saved. `onReload` reads the record again and throws when that
 * fails: the notice then stays, with the reason, so nobody is told that the latest version is loaded when it is not.
 * With `keepsInput` there is no draft to lose (a suspension's reason stays, a deletion has none): the text does not
 * speak of one.
 */
export function StaleNotice({
  onReload,
  subject = "user",
  keepsInput = false,
}: {
  onReload: () => Promise<void>;
  subject?: "user" | "role";
  keepsInput?: boolean;
}) {
  const t = useTranslations("admin.users.stale");
  const describe = useUsersError();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);

  const reload = async () => {
    setLoading(true);
    setFailure(null);
    try {
      await onReload();
    } catch (error) {
      setFailure(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Notice
      tone="warning"
      title={t(`${subject}Title`)}
      action={
        <Button variant="outline" size="sm" className="self-start" loading={loading} onClick={() => void reload()} icon={<RefreshCw aria-hidden className="size-4" />}>
          {t("reload")}
        </Button>
      }
    >
      <p>{t(`${subject}${keepsInput ? "Retry" : "Body"}`)}</p>
      {failure !== null && (
        <p role="alert" className="font-bold">
          {describe(failure)}
        </p>
      )}
    </Notice>
  );
}
