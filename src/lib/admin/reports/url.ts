import { isIsoDate } from "../format";
import { COMPARE_MODES, DEFAULT_COMPARE, REPORT_CHANNELS, isReportDomain } from "./domains";
import type { CompareMode, ReportDomain, ReportFilterName, ReportQuery } from "./types";

/*
 * What the A12 page keeps in its address: the tab (`tab`), the period (`from`, `to`), the comparison (`compare`) and the five
 * filters under the API's own names. Every filter lives here whatever the tab: a filter the next tab does not take is not
 * sent to it (the API would answer 422 `prohibited`), but it stays in the address, so it is still there when the person
 * comes back (P6-R05 with the way back). A value in a pasted link that is not one of ours is ignored, never sent.
 */

export type ReportUrlState = {
  tab: ReportDomain | "";
  from: string;
  to: string;
  /** "" = the default (previous period). */
  compare: CompareMode | "";
  zone_id: string;
  service_id: string;
  channel: string;
  worker_id: string;
  driver_id: string;
};

export const EMPTY_REPORT_URL: ReportUrlState = { tab: "", from: "", to: "", compare: "", zone_id: "", service_id: "", channel: "", worker_id: "", driver_id: "" };

type ParamsLike = { get(name: string): string | null };

const ID = /^[1-9]\d{0,9}$/;
const id = (raw: string | null) => (raw !== null && ID.test(raw) ? raw : "");

export function readReportUrl(params: ParamsLike): ReportUrlState {
  const tab = params.get("tab");
  const from = params.get("from");
  const to = params.get("to");
  const compare = params.get("compare");
  const channel = params.get("channel");
  return {
    tab: isReportDomain(tab) ? tab : "",
    from: isIsoDate(from) ? from : "",
    to: isIsoDate(to) ? to : "",
    // The default is not written, so it is not read back as a choice either.
    compare: (COMPARE_MODES as readonly string[]).includes(compare ?? "") && compare !== DEFAULT_COMPARE ? (compare as CompareMode) : "",
    zone_id: id(params.get("zone_id")),
    service_id: id(params.get("service_id")),
    channel: (REPORT_CHANNELS as readonly string[]).includes(channel ?? "") ? (channel as string) : "",
    worker_id: id(params.get("worker_id")),
    driver_id: id(params.get("driver_id")),
  };
}

const KEYS = ["tab", "from", "to", "compare", "zone_id", "service_id", "channel", "worker_id", "driver_id"] as const satisfies readonly (keyof ReportUrlState)[];

/** The query string of a state (empty values left out), without the "?". */
export function reportUrlSearch(state: ReportUrlState): string {
  const out = new URLSearchParams();
  for (const key of KEYS) if (state[key] !== "") out.set(key, state[key]);
  return out.toString();
}

/** Whether the state holds a choice of the person (anything but the tab). */
export function hasReportFilters(state: ReportUrlState): boolean {
  return KEYS.some((key) => key !== "tab" && state[key] !== "");
}

/**
 * The query of the domain's call: the period and the comparison, and of the filters only those `shown` (the domain takes
 * them and the person can pick them). Anything else would answer 422, or narrow the figures out of sight.
 */
export function reportQuery(state: ReportUrlState, shown: readonly ReportFilterName[]): ReportQuery {
  const query: ReportQuery = {};
  if (state.from) query.from = state.from;
  if (state.to) query.to = state.to;
  if (state.compare) query.compare = state.compare;
  for (const name of shown) {
    const value = state[name];
    if (value === "") continue;
    if (name === "channel") query.channel = value as NonNullable<ReportQuery["channel"]>;
    else query[name] = Number(value);
  }
  return query;
}
