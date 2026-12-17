import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useSession } from "@/components/api/SessionContext";
import { RenderResponse, shouldReadback, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";

import {
  assignmentAlliance, assignmentTargets, bracketRates, currentBracketLabel, parseCurrentBrackets,
  CURRENT_BRACKET_ARGS, CURRENT_MEMBER_COLUMNS, type CurrentTaxMember,
} from "./currentTaxBrackets";
import { buildEntitySelection } from "./taxExpensesState";

const ASSIGN_COMMAND: ["nation", "set", "taxbracket"] = ["nation", "set", "taxbracket"];
const EMPTY_IDS: number[] = [];

export function useCurrentTaxBrackets() {
  const { session, scopePending, scopeUnavailable } = useSession();
  const allianceIds = session?.guild_alliances ?? EMPTY_IDS;
  const query = useQuery({
    ...bulkQueryOptions(TABLE.endpoint, CURRENT_BRACKET_ARGS),
    enabled: Boolean(session?.guild && !scopePending && !scopeUnavailable),
  });
  const brackets = useMemo(() => parseCurrentBrackets(query.data?.data, allianceIds), [query.data?.data, allianceIds]);
  const byId = useMemo(() => new Map(brackets.map(bracket => [bracket.id, bracket])), [brackets]);
  const alliances = useMemo(() => new Map(allianceIds.map((id, index) => [
    id, session?.guild_alliances_names?.[index] || `Alliance #${id}`,
  ])), [allianceIds, session?.guild_alliances_names]);
  return { brackets, byId, alliances, allianceIds, query };
}

export type CurrentTaxCatalog = ReturnType<typeof useCurrentTaxBrackets>;

type MemberReview = { generation: number; members: readonly (CurrentTaxMember | null)[] };
function memberSignature(members: readonly (CurrentTaxMember | null)[]) {
  return JSON.stringify(members.map(member => member ? [member.id, member.allianceId, member.position, member.taxId] : null));
}

export function TaxBracketAssignmentButton({
  members, catalog, disabled, compact,
}: {
  members: readonly (CurrentTaxMember | null)[];
  catalog: CurrentTaxCatalog;
  disabled?: boolean;
  compact?: boolean;
}) {
  const generation = useScopeGeneration();
  const [review, setReview] = useState<MemberReview | null>(null);
  const [pending, setPending] = useState(false);
  const open = review !== null && review.generation === generation;
  const handleOpenChange = useCallback((next: boolean) => {
    if (next && !disabled && members.length && !isScopeTransitioning()) {
      setReview({ generation: getScopeGeneration(), members: [...members] });
      setPending(false);
    } else if (!next && !pending) {
      setReview(null);
    }
  }, [disabled, members, pending]);
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className={compact ? "h-7" : undefined} disabled={disabled || !members.length}>
          Change bracket
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-auto" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Change tax bracket</DialogTitle></DialogHeader>
        {open && review && <AssignmentReview review={review} currentMembers={members} catalog={catalog}
          sourceUnavailable={Boolean(disabled)} onPendingChange={setPending} />}
      </DialogContent>
    </Dialog>
  );
}

function AssignmentReview({ review, currentMembers, catalog, onPendingChange, sourceUnavailable }: {
  review: MemberReview;
  currentMembers: readonly (CurrentTaxMember | null)[];
  catalog: CurrentTaxCatalog;
  onPendingChange: (pending: boolean) => void;
  sourceUnavailable: boolean;
}) {
  const [targetId, setTargetId] = useState("");
  const [started, setStarted] = useState(false);
  const submitted = useRef(false);
  const queryClient = useQueryClient();
  const { showDialog } = useDialog();
  const { scopePending, scopeUnavailable } = useSession();
  const permission = usePermission(ASSIGN_COMMAND, { showDialogOnError: false });
  const allianceId = assignmentAlliance(review.members, catalog.allianceIds);
  const targets = assignmentTargets(review.members, catalog.brackets, catalog.allianceIds);
  const target = targets.find(bracket => String(bracket.id) === targetId);
  const reviewedMembers = review.members.filter((member): member is CurrentTaxMember => member !== null);
  const changed = memberSignature(review.members) !== memberSignature(currentMembers);
  const values = useMemo(() => ({
    nations: buildEntitySelection(reviewedMembers.map(member => member.id)),
    bracket: targetId,
  }), [reviewedMembers, targetId]);
  const refresh = useCallback(() => {
    // Preserve the historical expense dataset. Its membership/totals are not the
    // independent current game readback. Refresh current member/option queries only.
    void queryClient.invalidateQueries({
      predicate: query => {
        const [endpoint, args] = query.queryKey as [string, { type?: string; columns?: string[] } | undefined];
        return endpoint === TABLE.endpoint.name && (args?.type === "TaxBracket" ||
          (args?.type === "DBNation" && args.columns?.includes(CURRENT_MEMBER_COLUMNS[0]) === true));
      },
    });
  }, [queryClient]);
  const { run, isPending, messages, latestResult, generation } = useCommandExecution({
    command: ASSIGN_COMMAND.join(" "), values,
    onStart: () => { submitted.current = true; setStarted(true); onPendingChange(true); },
    onComplete: result => {
      onPendingChange(false);
      if (shouldReadback(result)) refresh();
    },
  });
  const canAssign = Boolean(target && allianceId && permission.permission?.success
    && !scopePending && !scopeUnavailable && !sourceUnavailable && !changed && !started && !catalog.query.error && !catalog.query.isFetching);
  const handleAssign = useCallback(() => {
    if (!canAssign || submitted.current || review.generation !== getScopeGeneration() || isScopeTransitioning()) return;
    run();
  }, [canAssign, review.generation, run]);
  const handleTarget = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => setTargetId(event.target.value), []);
  const currentById = new Map(currentMembers.filter((member): member is CurrentTaxMember => member !== null).map(member => [member.id, member]));

  if (!started && allianceId === null) {
    return <p role="alert" className="text-sm text-muted-foreground">{review.members.some(member => !member) ? "Current membership unavailable for the full selection." : "Select current members of one registered alliance."}</p>;
  }
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex justify-between gap-2 text-xs font-medium text-muted-foreground">
          <span>{review.members.length} {review.members.length === 1 ? "nation" : "nations"} · {catalog.alliances.get(allianceId ?? 0)}</span>
          <span>Current bracket</span>
        </div>
        <ul className="max-h-52 divide-y divide-border/60 overflow-y-auto border-y border-border/60">
          {reviewedMembers.map(member => (
            <li key={member.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <span className="min-w-0 break-words">{member.name}</span>
              <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                {currentBracketLabel(started ? currentById.get(member.id) ?? null : member, catalog.byId)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Tax bracket</span>
        <select aria-label="Tax bracket" className="block w-full min-w-0 rounded-sm border border-input bg-background px-2 py-1.5 text-sm"
          value={targetId} onChange={handleTarget} disabled={started || catalog.query.isPending}>
          <option value="">Choose bracket…</option>
          {targets.map(bracket => <option key={bracket.id} value={bracket.id}>
            {bracket.name} · {bracketRates(bracket)} (#{bracket.id})
          </option>)}
        </select>
      </label>
      {!started && catalog.query.error && <p role="alert" className="text-sm text-destructive">Unable to load current brackets.</p>}
      {!started && !catalog.query.isPending && !catalog.query.error && targets.length === 0 &&
        <p className="text-sm text-muted-foreground">No other brackets available for this selection.</p>}
      {!started && changed && <p role="alert" className="text-sm text-destructive">Current members changed. Close and review again.</p>}
      {!started && permission.error && <p role="alert" className="text-sm text-destructive">{permission.error}</p>}
      {!started && !permission.error && permission.permission?.success === false &&
        <p role="alert" className="text-sm text-destructive">You do not have permission to assign brackets.</p>}
      {!started && <Button size="sm" disabled={!canAssign} onClick={handleAssign}>Assign bracket</Button>}
      {started && (
        <div className="border-t border-border/60 pt-2">
          <RenderResponse jsonArr={messages} result={latestResult} pending={isPending} generation={generation}
            showDialog={showDialog} commandsDisabled />
        </div>
      )}
    </div>
  );
}
