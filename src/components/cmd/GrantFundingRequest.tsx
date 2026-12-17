import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useHref } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { formatResourceMapText } from "@/components/ui/resourceMap";
import { getScopeGeneration, useScopeGeneration } from "@/lib/sessionScope";
import { fundingRequestReason, requestedAmounts, submittedRequestId } from "./grantFundingRequestModel";
import { isWaitPlaceholder, RenderResponse, useCommandExecution } from "./useCommandExecution";
import type { ResourceAmounts } from "./personalEconomyResults";

type FundingRequest = { nationId: number; nationName: string; guild: string; generation: number; goal: string; amount: ResourceAmounts; shortfall?: ResourceAmounts };

const choices = [
    { value: "shortfall", label: "Shortfall" },
    { value: "full", label: "Full cost" },
] as const;

function RequestForm({ request }: { request: FundingRequest }) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const generation = useScopeGeneration();
    const { showDialog } = useDialog();
    const query = useQueryClient();
    const [choice, choose] = useState<"shortfall" | "full">(request.shortfall ? "shortfall" : "full");
    const [note, setNote] = useState("");
    const amt = choice === "shortfall" ? request.shortfall! : request.amount;
    const active = !scopePending && !scopeUnavailable && !!session?.guild && session.guild === request.guild
        && Number(session.nation) === request.nationId && session.nation_valid !== false
        && generation === request.generation;
    const result = useCommandExecution({
        command: "grant request create",
        values: {
            receiver: "nation:" + request.nationId,
            estimate_amount: formatResourceMapText(amt),
            reason: fundingRequestReason(request.goal, choice === "shortfall", note),
        },
        onComplete: () => { void query.invalidateQueries({ queryKey: ["grant_requests"] }); },
    });
    const id = submittedRequestId(result.latestResult);
    const href = useHref("/grant_requests" + (id ? "?request=" + id : ""));
    // A returned error may be corrected, but any other completion without a
    // confirmed request ID requires checking the queue before another attempt.
    const failed = result.latestResult?.status === "error" && !result.latestResult.interruption
        && result.latestResult.messages.every(frame => isWaitPlaceholder(frame) || frame.error != null || frame.success === false);
    const submittedOrUnconfirmed = !!result.latestResult && !failed;
    const requestedResources = <ResourceBreakdownPanel title="Requested resources" layout="strip"
        entries={Object.entries(amt).map(([key, value]) => ({ key, label: key[0].toUpperCase() + key.slice(1), value }))} resourceIcons />;
    if (!active) return <p role="alert" className="text-sm">Server or nation changed. Reopen the request.</p>;

    return <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <strong className="text-sm">{request.goal}</strong>
            <span className="text-xs text-muted-foreground">{request.nationName}</span>
        </div>
        {submittedOrUnconfirmed ? <>
            {request.shortfall && <span className="text-xs text-muted-foreground">{choice === "shortfall" ? "Stockpile shortfall" : "Full cost"}</span>}
            {requestedResources}
            {note.trim() && <p className="text-sm break-words whitespace-pre-wrap">{note}</p>}
        </> : <fieldset disabled={result.isPending} className="min-w-0 space-y-2">
            {request.shortfall && <CompactSegmentedControl ariaLabel="Requested amount" value={choice} options={choices} onChange={choose} />}
            {requestedResources}
            <Textarea aria-label="Note for officers" placeholder="Add a note for officers (optional)" value={note}
                rows={2} className="min-h-0 resize-y" onChange={e => setNote(e.currentTarget.value)} />
            <Button size="sm" disabled={result.isPending} onClick={() => {
                if (getScopeGeneration() === request.generation) result.run();
            }}>{result.isPending ? "Sending…" : "Send request"}</Button>
        </fieldset>}
        <RenderResponse key={result.runId} jsonArr={result.messages} result={result.latestResult} generation={result.generation}
            pending={result.isPending} showDialog={showDialog} commandsDisabled />
        {result.latestResult && <div className="flex items-center flex-wrap gap-2">
            {!id && !failed && <p role="alert" className="text-xs text-muted-foreground">Check your requests before trying again.</p>}
            <a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" href={href} target="_blank" rel="noreferrer">
                Grant requests <ExternalLink className="size-3" />
            </a>
        </div>}
    </div>;
}

/** Request a fixed amount for the linked nation, not a promise that the
 * grant template applies or that its send/account policy will be used. */
export default function GrantFundingRequest({ nationId, goal, amount, shortfall, disabled = false, label = "Request funds" }: {
    nationId: number; goal: string; amount: ResourceAmounts; shortfall?: ResourceAmounts; disabled?: boolean; label?: string;
}) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const { showDialog } = useDialog();
    const generation = useScopeGeneration();
    const total = requestedAmounts(amount);
    const missing = shortfall && requestedAmounts(shortfall);
    if (!total || scopePending || scopeUnavailable || !session?.guild || Number(session.nation) !== nationId ||
        session.nation_valid === false || !session.nation_name || !goal.trim()) return null;
    // Capture the exact quote and optionally a fresh stockpile shortfall at
    // click time. A later recalculation cannot alter the submitted draft.
    const request: FundingRequest = {
        nationId, nationName: session.nation_name, guild: session.guild, generation, goal, amount: total,
        ...(missing && (Object.keys(missing).length !== Object.keys(total).length ||
            Object.entries(total).some(([key, value]) => value !== missing[key])) && { shortfall: missing }),
    };
    return <Button size="sm" variant="ghost" disabled={disabled} onClick={() =>
        showDialog("Request funds", <RequestForm request={request} />, { openInNewTab: true })}>{label}</Button>;
}
