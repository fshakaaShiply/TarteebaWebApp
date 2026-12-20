"use client";

import clsx from "clsx";
import { useId, useState } from "react";
import { controlClasses } from "@/components/admin";
import { cleanCode } from "@/lib/admin/audit/query";

type Props = {
  label: string;
  placeholder?: string;
  /** A line between the label and the box, like SearchField's: the box then lines up with the others of the filter bar. */
  hint?: string;
  disabled?: boolean;
  maxLength: number;
  /** The value the page's URL holds. */
  value: string;
  /** Whether a text can be such a code at all. */
  accepts: (text: string) => boolean;
  /** Said under the box when the text in it cannot be one. */
  refused: string;
  onChange: (value: string) => void;
};

/**
 * A filter box for an id, a reference or a key. The URL holds only well-shaped values, so a text that is not one (a slash,
 * a letter typed with the Arabic keyboard on) stays in the box with an error and is not applied: the last applied value
 * still filters the list, and nothing the person typed disappears. The invisible direction marks of a pasted reference are
 * dropped. A change of the URL from elsewhere replaces whatever the box holds.
 */
export function CodeField({ label, placeholder, hint, disabled, maxLength, value, accepts, refused, onChange }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<{ text: string; over: string } | null>(null);
  const kept = !disabled && draft !== null && draft.over === value ? draft.text : null;

  const change = (raw: string) => {
    const text = cleanCode(raw);
    if (text === "" || accepts(text)) {
      setDraft(null);
      if (text !== value) onChange(text);
    } else setDraft({ text, over: value });
  };

  const describedBy = [kept !== null ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ");
  return (
    <div className="flex w-[220px] flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink-900">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="-mt-1 text-xs text-ink-600">
          {hint}
        </p>
      )}
      <input
        id={id}
        type="text"
        value={kept ?? value}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        onChange={(e) => change(e.target.value)}
        aria-invalid={kept !== null || undefined}
        aria-describedby={describedBy || undefined}
        dir="ltr"
        className={clsx(controlClasses, "h-11 font-latin text-start")}
      />
      {kept !== null && (
        <p id={`${id}-error`} className="text-xs font-medium text-danger-700">
          {refused}
        </p>
      )}
    </div>
  );
}
