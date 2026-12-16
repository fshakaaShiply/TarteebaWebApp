"use client";

import clsx from "clsx";
import { ShieldCheck, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button, FieldShell, FilterBar, Notice, SearchField, Select, TextField, controlClasses } from "@/components/admin";
import { CodeField } from "./CodeField";
import {
  SECURITY_GROUP,
  TEXT_SEARCH_MAX_DAYS,
  groupActions,
  isBoundedTextSearch,
  isRecordCode,
  isRequestCode,
  periodLimitDays,
  pickerBounds,
  rangeValid,
  searchValid,
  type AuditFilters as Filters,
} from "@/lib/admin/audit/query";
import type { AuditFilterOptions } from "@/lib/admin/audit/types";

type Props = {
  filters: Filters;
  set: (changes: Partial<Omit<Filters, "page">>) => void;
  reset: () => void;
  filtered: boolean;
  options: AuditFilterOptions | undefined;
  optionsError: boolean;
  onRetryOptions: () => void;
};

/**
 * The filters of the audit log (P6 admin design §6.1): search (a reference, a person or an action), a date range, the
 * person, the group with a "Security log" chip, the action (grouped by group, the virtual actions of P6-X36 included), the record
 * type and record, and one request. Everything lives in the page URL. When the search is plain text and no record or
 * request is chosen, the date pickers offer at most 31 days (lead ruling L-W1-01). The record waits for its type: the API
 * reads an id without one as no filter at all.
 */
export function AuditFilters({ filters, set, reset, filtered, options, optionsError, onRetryOptions }: Props) {
  const t = useTranslations("admin.audit.filters");
  const actionId = useId();
  const bounds = pickerBounds(filters);
  const textBound = isBoundedTextSearch(filters);
  // A driver is a staff member too, and the API's list of people holds both.
  const ofStaff = filters.actor_type === "" || filters.actor_type === "staff" || filters.actor_type === "driver";
  const staffId = ofStaff ? filters.actor_id : "";
  // "Clear filters" also empties the boxes whose text was never applied.
  const [resets, setResets] = useState(0);
  const securityOn = filters.group === SECURITY_GROUP;

  const people = (options?.staff ?? []).map((s) => ({ value: String(s.id), label: s.name }));
  if (staffId !== "" && !people.some((p) => p.value === staffId)) people.push({ value: staffId, label: staffId });

  const groupOptions = (options?.groups ?? []).map((g) => ({ value: g.key, label: g.label }));
  if (filters.group !== "" && !groupOptions.some((g) => g.value === filters.group)) groupOptions.push({ value: filters.group, label: filters.group });

  const typeOptions = (options?.subject_types ?? []).map((s) => ({ value: s.key, label: s.label }));
  if (filters.subject_type !== "" && !typeOptions.some((s) => s.value === filters.subject_type)) typeOptions.push({ value: filters.subject_type, label: filters.subject_type });

  const groupLabels = new Map((options?.groups ?? []).map((g) => [g.key, g.label]));
  const actionGroups = groupActions(options?.actions ?? [], groupLabels);
  const known = new Set((options?.actions ?? []).map((a) => a.code));
  const unknownActions = filters.action.filter((a) => !known.has(a));
  const singleAction = filters.action.length === 1 ? filters.action[0] : "";

  // A link can carry an actor type, or a person that is not a staff member: no box holds them, so they show as removable chips.
  const chips: { key: "actorType" | "actorId"; value: string; clear: () => void }[] = [];
  if (filters.actor_type !== "") chips.push({ key: "actorType", value: filters.actor_type, clear: () => set(ofStaff ? { actor_type: "" } : { actor_type: "", actor_id: "" }) });
  if (!ofStaff && filters.actor_id !== "") chips.push({ key: "actorId", value: filters.actor_id, clear: () => set({ actor_id: "" }) });

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        canReset={filtered}
        onReset={() => {
          setResets((n) => n + 1);
          reset();
        }}
      >
        <SearchField
          label={t("search")}
          placeholder={t("searchPlaceholder")}
          hint={t("searchHint")}
          value={filters.q}
          onChange={(q) => set({ q })}
          className="max-w-[320px]"
        />
        <Select
          label={t("person")}
          placeholder={t("allPeople")}
          value={staffId}
          // The id alone: the API writes what a driver does as actor_type "driver", and an id without a type finds both.
          onChange={(e) => set({ actor_type: "", actor_id: e.target.value })}
          options={people}
          containerClassName="min-w-[180px]"
        />
        <TextField
          type="date"
          label={t("from")}
          value={filters.from}
          min={bounds.fromMin}
          max={bounds.fromMax}
          onChange={(e) => set({ from: e.target.value })}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[160px]"
        />
        <TextField
          type="date"
          label={t("to")}
          value={filters.to}
          min={bounds.toMin}
          max={bounds.toMax}
          onChange={(e) => set({ to: e.target.value })}
          dir="ltr"
          className="font-latin text-start"
          containerClassName="min-w-[160px]"
          error={rangeValid(filters) ? undefined : t("rangeInvalid")}
        />
        <Select
          label={t("group")}
          placeholder={t("allGroups")}
          value={filters.group}
          onChange={(e) => set({ group: e.target.value })}
          options={groupOptions}
          containerClassName="min-w-[170px]"
        />
        <FieldShell id={actionId} label={t("action")} className="min-w-[220px]">
          <select
            id={actionId}
            value={singleAction}
            onChange={(e) => set({ action: e.target.value === "" ? [] : [e.target.value] })}
            className={clsx(controlClasses, "h-11 pe-8")}
          >
            <option value="">{filters.action.length > 1 ? t("actionsSelected", { count: filters.action.length }) : t("allActions")}</option>
            {actionGroups.map((bucket) => (
              <optgroup key={bucket.group} label={bucket.label}>
                {bucket.actions.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.label}
                  </option>
                ))}
              </optgroup>
            ))}
            {unknownActions.length > 0 && filters.action.length === 1 && <option value={unknownActions[0]}>{unknownActions[0]}</option>}
          </select>
        </FieldShell>
        <Select
          label={t("subjectType")}
          placeholder={t("allSubjectTypes")}
          value={filters.subject_type}
          onChange={(e) => set(e.target.value === "" ? { subject_type: "", subject_id: "" } : { subject_type: e.target.value })}
          options={typeOptions}
          containerClassName="min-w-[170px]"
        />
        <CodeField
          key={`record-${resets}`}
          label={t("subjectId")}
          placeholder={t("subjectIdPlaceholder")}
          hint={filters.subject_type === "" ? t("subjectIdHint") : undefined}
          disabled={filters.subject_type === ""}
          value={filters.subject_id}
          accepts={isRecordCode}
          maxLength={120}
          refused={t("codeRefused")}
          onChange={(subject_id) => set({ subject_id })}
        />
        <CodeField
          key={`request-${resets}`}
          label={t("requestId")}
          placeholder={t("requestIdPlaceholder")}
          value={filters.request_id}
          accepts={isRequestCode}
          maxLength={64}
          refused={t("codeRefused")}
          onChange={(request_id) => set({ request_id })}
        />
        <button
          type="button"
          aria-pressed={securityOn}
          onClick={() => set({ group: securityOn ? "" : SECURITY_GROUP })}
          className={clsx(
            "touch-target inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold",
            securityOn ? "border-petrol-700 bg-petrol-700 text-white" : "border-line-strong bg-surface text-ink-900",
          )}
        >
          <ShieldCheck aria-hidden className="size-4" />
          {t("securityLog")}
        </button>
      </FilterBar>

      {chips.length > 0 && (
        <ul aria-label={t("chips.label")} className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip.key} className="inline-flex items-center gap-1 rounded-full bg-neutral-100 ps-3 pe-1 text-sm text-ink-900">
              <span>
                {t.rich(`chips.${chip.key}`, {
                  value: chip.value,
                  ltr: (chunks) => (
                    <bdi dir="ltr" className="font-latin">
                      {chunks}
                    </bdi>
                  ),
                })}
              </span>
              <button
                type="button"
                onClick={chip.clear}
                aria-label={`${t("chips.clear")}: ${t.markup(`chips.${chip.key}`, { value: chip.value, ltr: (chunks) => chunks })}`}
                className="touch-target grid size-8 place-items-center rounded-full"
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {textBound && <p className="text-xs text-ink-600">{t("periodTextLimit", { days: TEXT_SEARCH_MAX_DAYS })}</p>}
      {filters.to === "" && <p className="text-xs text-ink-600">{t("olderPeriod", { days: periodLimitDays(filters) })}</p>}
      {!searchValid(filters.q) && <p className="text-xs font-medium text-warning-700">{t("searchShort")}</p>}
      {optionsError && (
        <Notice
          tone="warning"
          action={
            <Button variant="secondary" size="sm" className="self-start" onClick={onRetryOptions}>
              {t("optionsRetry")}
            </Button>
          }
        >
          {t("optionsFailed")}
        </Notice>
      )}
    </div>
  );
}
