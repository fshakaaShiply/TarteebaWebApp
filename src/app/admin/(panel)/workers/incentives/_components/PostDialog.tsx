"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Checkbox, Dialog, Notice, SignedFileLink } from "@/components/admin";
import { AdminApiError } from "@/lib/admin/client";
import { isolate } from "@/lib/admin/format";
import { keepsIdempotencyKey, useIdempotencyKeys } from "@/lib/admin/idempotency";
import { fetchPostingFile, fetchProposal, postIncentive, postIncentives, type PostInput } from "@/lib/admin/workforce/endpoints";
import { useWorkforceError } from "@/lib/admin/workforce/errors";
import { changedLineKeys, postLines, readIds, readTermsChanged, totalOf } from "@/lib/admin/workforce/incentives";
import { workforceKeys } from "@/lib/admin/workforce/keys";
import { useWorkforceText } from "@/lib/admin/workforce/text";
import type { ExpectedLine, IncentiveAdjustment, IncentivePosting, IncentiveProposal } from "@/lib/admin/workforce/types";
import { useSeenRecord } from "../../../finance/_components/useSeenRecord";
import { LinesTable } from "./BulkDialogs";
import { useIncentiveRefresh } from "./ProposalDialogs";

/**
 * Posts approved incentives and open adjustments of one month as one posting (workforce §3.3, §4.4): final, with its CSV
 * stored for accounting. The dialog lists every line and the total and sends them back (`expected_lines`,
 * `expected_total_fils`), so the money posted is the money confirmed line by line; 409 TERMS_CHANGED puts the new lines on
 * screen with the changes marked and asks again with a new key. The Idempotency-Key is kept while an attempt may be
 * repeated: a 503 POSTING_BUSY (another post of the month holds the lock) or a lost answer is retried with the same key,
 * so a second posting is never made. The adjustments of the month are included (each can be left out for this posting).
 *
 * One proposal's Post (`single`, from its drawer) uses its own route, POST /incentives/{proposal}/post: the proposal's
 * version is the If-Match and the total shown is `expected_total_fils`. The dialog works on a copy of the proposal
 * (useSeenRecord). The route checks the version before the status (PostIncentives), so:
 *   - 409 STALE_VERSION: the proposal moved. The dialog reads it again (the page's row, or GET /incentives/proposals/{id}
 *     when the page's list no longer holds it) and asks again only when the new copy is still approved; a copy that is
 *     now posted, proposed or rejected says so and Post stays off.
 *   - 409 INVALID_STATE {status, to}: the version matched, so reading again shows nothing new. It is final: the dialog
 *     says what the proposal is now and Post stays off.
 *   - an answer that never came (lost, 5xx): the outcome is unknown and the key is held, so Post stays on whatever the
 *     list shows now. Sending the same request again replays a posting that was made, and never makes a second one.
 * The month's bulk route stays for the posting of the whole month, which mixes proposals and adjustments in one file.
 */
export function PostDialog({
  period,
  proposals,
  adjustments,
  single = false,
  live = null,
  onClose,
}: {
  period: string;
  proposals: IncentiveProposal[];
  adjustments: IncentiveAdjustment[];
  /** One proposal's Post (from its drawer): that proposal only, and the dialog says the month's adjustments stay open. */
  single?: boolean;
  /** With `single`: the proposal as the page holds it now (null once it left the page's list: the dialog then reads it). */
  live?: IncentiveProposal | null;
  onClose: () => void;
}) {
  const t = useTranslations("admin.incentives.post");
  const describe = useWorkforceError();
  const wt = useWorkforceText();
  const refresh = useIncentiveRefresh();
  const keys = useIdempotencyKeys();
  const [included, setIncluded] = useState<ReadonlySet<number>>(() => new Set(adjustments.map((a) => a.id)));
  // After a TERMS_CHANGED the lines are the API's; until then they are what the screen showed.
  const [override, setOverride] = useState<ExpectedLine[] | null>(null);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const [posted, setPosted] = useState<IncentivePosting | null>(null);
  const first = proposals[0];
  // The page's list follows its filter, page and sort: a proposal that left it (posted, reopened, moved on) is read here.
  const own = useQuery({
    queryKey: workforceKeys.proposal(first?.id ?? 0),
    queryFn: () => fetchProposal(first.id),
    enabled: single && live === null && first !== undefined,
  });
  const latest = single ? (live ?? own.data ?? null) : null;
  const seen = useSeenRecord(latest ?? first);
  // One proposal's post acts on the copy the dialog holds (its version is the If-Match); the month's on what the page passed.
  const shown = single ? [seen.record] : proposals;

  const chosenAdjustments = adjustments.filter((a) => included.has(a.id));
  const lines = override ?? postLines(shown, chosenAdjustments);
  const names = new Map<number, string>();
  for (const p of shown) names.set(p.id, p.worker.display_name);
  // Adjustment lines share ids with proposals in the table's key space only through `kind`, so name them apart.
  const lineNames = (kind: ExpectedLine["kind"]) => (kind === "adjustment" ? new Map(adjustments.map((a) => [a.id, a.worker.display_name] as const)) : names);

  const body = (): PostInput => ({
    period,
    proposal_ids: lines.filter((l) => l.kind !== "adjustment").map((l) => l.id),
    adjustment_ids: lines.filter((l) => l.kind === "adjustment").map((l) => l.id),
    expected_lines: lines,
    expected_total_fils: totalOf(lines),
  });

  const post = useMutation({
    mutationFn: () => {
      if (single) {
        const input = { expected_total_fils: totalOf(lines) };
        seen.seen();
        return postIncentive(seen.record.id, input, seen.record.version, keys.keyFor({ id: seen.record.id, version: seen.record.version, ...input }));
      }
      const input = body();
      return postIncentives(input, keys.keyFor(input));
    },
    onSuccess: (posting) => {
      keys.settle();
      refresh();
      setPosted(posting);
    },
    onError: (error) => {
      keys.settle(error);
      refresh();
      if (single && error instanceof AdminApiError && error.code === "STALE_VERSION") {
        // The proposal moved (edited, reopened, posted elsewhere): read it again and show what is there now.
        seen.moved();
        setOverride(null);
        setChanged(new Set());
        return;
      }
      const terms = readTermsChanged(error);
      if (terms) {
        setChanged(changedLineKeys(lines, terms.lines));
        setOverride(terms.lines);
      }
    },
  });
  const terms = post.error ? readTermsChanged(post.error) : null;
  const busy = post.error instanceof AdminApiError && post.error.code === "POSTING_BUSY";
  // The last attempt may have been stored (lost answer, 5xx): its key is held, and sending it again replays the outcome.
  const unknownOutcome = post.error !== null && keepsIdempotencyKey(post.error);
  const refused = single && post.error instanceof AdminApiError && post.error.code === "INVALID_STATE" ? post.error : null;
  const badIds = post.error instanceof AdminApiError && (post.error.code === "PERIOD_MISMATCH" || post.error.code === "INVALID_STATE") ? readIds(post.error) : [];
  // What stops one proposal's post: the API's INVALID_STATE (final, its version matched) or a renewed copy not approved.
  const blocked: string | null = !single || unknownOutcome ? null : refused ? (typeof refused.details.status === "string" ? refused.details.status : "") : seen.record.status !== "approved" ? seen.record.status : null;
  const stale = single && blocked === null && (seen.waiting || seen.renewed);
  const postedIn = blocked === "posted" ? ((seen.record.status === "posted" ? seen.record.posting : null) ?? (latest?.status === "posted" ? latest.posting : null)) : null;

  if (posted) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()} title={t("postedTitle")} footer={<Button onClick={onClose}>{t("close")}</Button>}>
        <Notice tone="success">{t("postedBody", { reference: isolate(posted.reference, "ltr"), count: posted.lines_count, total: wt.moneyText(posted.total_fils) })}</Notice>
        <div className="flex flex-wrap items-start gap-3">
          <SignedFileLink load={() => fetchPostingFile(posted.id)} label={t("downloadFile")} download />
          <Link href={`/admin/finance/incentive-postings/${posted.id}`} className="touch-target text-sm font-bold">
            {t("openPosting")}
          </Link>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !post.isPending && onClose()}
      title={t("title", { month: wt.month(period) })}
      description={t("body")}
      size="lg"
      dismissible={!post.isPending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={post.isPending}>
            {t("cancel")}
          </Button>
          <Button onClick={() => post.mutate()} loading={post.isPending} disabled={lines.length === 0 || blocked !== null || (single && seen.waiting)}>
            {busy ? t("tryAgain") : terms ? t("confirmNew") : t("confirm")}
          </Button>
        </>
      }
    >
      {blocked !== null ? (
        <Notice tone="danger">
          {blocked === "posted" && postedIn ? t("notPostable.postedIn", { reference: isolate(postedIn.reference, "ltr") }) : t(`notPostable.${NOT_POSTABLE.includes(blocked) ? blocked : "other"}`)}
          {postedIn && (
            <>
              {" "}
              <Link href={`/admin/finance/incentive-postings/${postedIn.id}`} className="font-bold">
                {t("openPosting")}
              </Link>
            </>
          )}
        </Notice>
      ) : (
        <Notice tone="warning">{t("final")}</Notice>
      )}
      {single && blocked === null && <p className="text-sm text-ink-600">{t("singleNote")}</p>}
      {stale && <Notice tone="warning">{seen.renewed ? t("movedRenewed") : t("movedWaiting")}</Notice>}
      {stale && seen.waiting && own.error && <Notice tone="danger">{describe(own.error)}</Notice>}
      {terms && (
        <Notice tone="warning" title={t("termsChangedTitle")}>
          {t("termsChanged", { total: wt.moneyText(terms.total) })}
        </Notice>
      )}
      {adjustments.length > 0 && !override && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-bold text-ink-900">{t("adjustmentsTitle")}</legend>
          {adjustments.map((a) => (
            <Checkbox
              key={a.id}
              label={t("adjustmentLabel", { name: isolate(a.worker.display_name), amount: wt.moneyText(a.amount_fils) })}
              description={a.reason}
              checked={included.has(a.id)}
              onChange={(ev) =>
                setIncluded((previous) => {
                  const next = new Set(previous);
                  if (ev.target.checked) next.add(a.id);
                  else next.delete(a.id);
                  return next;
                })
              }
              disabled={post.isPending}
            />
          ))}
        </fieldset>
      )}
      {/* A proposal that cannot be posted has no line to post: its amount is not offered for confirmation. */}
      {blocked === null && <PostLines lines={lines} names={lineNames} changed={changed} />}
      {busy && <Notice tone="warning">{describe(post.error)}</Notice>}
      {badIds.length > 0 && (
        <Notice tone="danger">
          {describe(post.error)} {t("badIds", { count: badIds.length })}
        </Notice>
      )}
      {post.error && !terms && !busy && badIds.length === 0 && !stale && !refused && (
        <Notice tone="danger">
          {describe(post.error)}
          {unknownOutcome && ` ${t("unknownOutcome")}`}
        </Notice>
      )}
    </Dialog>
  );
}

/** The statuses `notPostable` words (IncentiveStatus but approved); anything else reads as `other`. */
const NOT_POSTABLE: readonly string[] = ["posted", "proposed", "rejected"];

/** The lines of a post, the incentives first and the adjustments after: each kind is named from its own list (their ids overlap). */
function PostLines({ lines, names, changed }: { lines: readonly ExpectedLine[]; names: (kind: ExpectedLine["kind"]) => ReadonlyMap<number, string>; changed: ReadonlySet<string> }) {
  const t = useTranslations("admin.incentives.lines");
  const wt = useWorkforceText();
  const incentives = lines.filter((l) => l.kind !== "adjustment");
  const adjustments = lines.filter((l) => l.kind === "adjustment");
  return (
    <div className="flex flex-col gap-3">
      {incentives.length > 0 && <LinesTable lines={incentives} names={names("incentive")} changed={changed} showTotal={false} />}
      {adjustments.length > 0 && <LinesTable lines={adjustments} names={names("adjustment")} changed={changed} showTotal={false} />}
      <p className="flex justify-between gap-2 border-t border-line-strong pt-2 text-sm font-bold text-ink-900">
        <span>{t("total", { count: lines.length })}</span>
        <span className="font-latin" dir="ltr">
          {wt.money(totalOf(lines))}
        </span>
      </p>
    </div>
  );
}
