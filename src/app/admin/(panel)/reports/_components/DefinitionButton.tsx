"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Dialog, IconButton } from "@/components/admin";

/**
 * The info button of a card: a real button (Enter and Space work, it takes focus), named "How <figure> is worked out". It opens
 * the full definition the API serves in the page language. A dialog rather than a hover popover: its title and text are
 * read out when it opens, focus is kept inside it, Escape closes it and focus goes back to the button (the shared Dialog).
 */
export function DefinitionButton({ label, full }: { label: string; full: string }) {
  const t = useTranslations("admin.reports.card");
  const [open, setOpen] = useState(false);
  if (!full) return null;
  return (
    <>
      <IconButton label={t("definitionOf", { label })} aria-haspopup="dialog" onClick={() => setOpen(true)} className="print:hidden">
        <Info aria-hidden className="size-4 text-ink-600" strokeWidth={1.75} />
      </IconButton>
      <Dialog open={open} onOpenChange={setOpen} title={label} description={full} size="sm" />
    </>
  );
}
