"use client";

import clsx from "clsx";
import { Minus, Pencil, Plus, Equal } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";
import { Notice } from "@/components/admin";
import type { AuditChange, AuditChangeKind, AuditValueData } from "@/lib/admin/audit/types";
import { listItemLabels } from "@/lib/admin/audit/values";
import { AuditValue } from "./AuditValue";

const KIND_STYLE: Record<AuditChangeKind, { icon: typeof Plus; chip: string }> = {
  added: { icon: Plus, chip: "bg-sage-100 text-success-700" },
  removed: { icon: Minus, chip: "bg-danger-50 text-danger-700" },
  changed: { icon: Pencil, chip: "bg-info-50 text-info-700" },
  unchanged: { icon: Equal, chip: "bg-neutral-100 text-ink-600" },
};

/**
 * The differences of one entry, field by field (P6-A12). Each change says what happened in words and with an icon as well
 * as a colour (added, removed, changed). Unchanged fields come hidden, with a switch to show them. The field label comes
 * from the API; a field it has no label for arrives with its raw path as the label, shown here as code, left to right.
 */
export function DiffViewer({ changes, truncated }: { changes: readonly AuditChange[]; truncated: boolean }) {
  const t = useTranslations("admin.audit.drawer");
  const [showUnchanged, setShowUnchanged] = useState(false);
  const unchanged = changes.filter((c) => c.kind === "unchanged");
  const visible = showUnchanged ? changes : changes.filter((c) => c.kind !== "unchanged");

  if (changes.length === 0) return <p className="text-sm text-ink-600">{t("noChanges")}</p>;

  return (
    <div className="flex flex-col gap-3">
      {truncated && <Notice tone="warning">{t("truncated")}</Notice>}
      {visible.length === 0 && <p className="text-sm text-ink-600">{t("onlyUnchanged")}</p>}
      {visible.length > 0 && (
        <ul className="flex flex-col gap-3">
          {visible.map((change) => (
            <ChangeItem key={change.path} change={change} />
          ))}
        </ul>
      )}
      {unchanged.length > 0 && (
        // The name says what a press does, so no aria-pressed: "Hide …, pressed" would say the opposite of the screen.
        <button type="button" onClick={() => setShowUnchanged((v) => !v)} className="touch-target w-fit text-start text-sm font-bold text-petrol-700">
          {showUnchanged ? t("hideUnchanged") : t("showUnchanged", { count: unchanged.length })}
        </button>
      )}
    </div>
  );
}

function ChangeItem({ change }: { change: AuditChange }) {
  const t = useTranslations("admin.audit.drawer");
  const { icon: Icon, chip } = KIND_STYLE[change.kind];
  const rawLabel = change.label === change.path;
  const added = change.added ?? [];
  const removed = change.removed ?? [];
  return (
    <li className="flex flex-col gap-2 rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rawLabel ? (
          <code dir="ltr" className="font-latin text-sm font-bold text-ink-900">
            {change.label}
          </code>
        ) : (
          <span className="font-bold text-ink-900">{change.label}</span>
        )}
        <span className={clsx("inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[13px]/5 font-medium", chip)}>
          <Icon aria-hidden className="size-3.5" />
          {t(`kind.${change.kind}`)}
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs font-medium text-ink-600">{t("before")}</dt>
          <dd className="min-w-0 text-ink-900">
            <AuditValue value={change.before} />
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs font-medium text-ink-600">{t("after")}</dt>
          <dd className="min-w-0 text-ink-900">
            <AuditValue value={change.after} />
          </dd>
        </div>
      </dl>
      {(added.length > 0 || removed.length > 0) && (
        <p className="flex flex-col gap-0.5 text-xs">
          {added.length > 0 && <span className="text-success-700">{t.rich("added", { items: () => <ListItems items={added} of={change.after} /> })}</span>}
          {removed.length > 0 && <span className="text-danger-700">{t.rich("removed", { items: () => <ListItems items={removed} of={change.before} /> })}</span>}
        </p>
      )}
    </li>
  );
}

/** Items of a list change in the API's words, taken from the value that holds them; one without words shows as code. */
function ListItems({ items, of }: { items: NonNullable<AuditChange["added"]>; of: AuditValueData | null }) {
  const separator = useTranslations("admin.ui")("listSeparator");
  const labels = listItemLabels(of, separator);
  return items.map((item, i) => {
    const code = String(item);
    const label = labels.get(code);
    return (
      <Fragment key={`${i}-${code}`}>
        {i > 0 && separator}
        {item === null ? (
          "—"
        ) : label && label !== code ? (
          <bdi>{label}</bdi>
        ) : (
          <bdi dir="ltr" className="font-latin">
            {code}
          </bdi>
        )}
      </Fragment>
    );
  });
}
