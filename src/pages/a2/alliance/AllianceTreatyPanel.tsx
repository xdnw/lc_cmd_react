import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, RefreshCw, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useSession } from "@/components/api/SessionContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { AnchoredInspection, AnchoredInspectionClose } from "@/components/ui/anchored-inspection";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import GridEntityIdentity from "@/components/ui/grid-entity-identity";
import { CURRENT_TREATIES, TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { usePermission } from "@/utils/PermUtil";
import type { Argument } from "@/utils/Command";
import { cancelCounterparty, readAllianceTreaties, readTreatyPartners, treatyActor, treatyActors, treatyDuration,
    treatyIdentityArgs, pendingTreatyArgs, readPendingTreatyResult, type PartnerRelation, type TreatyPartner } from "./allianceTreaties";

const DIAGRAM: ["treaty", "list"] = ["treaty", "list"];
const SEND: ["treaty", "send"] = ["treaty", "send"];
const APPROVE: ["treaty", "approve"] = ["treaty", "approve"];
const CANCEL: ["treaty", "cancel"] = ["treaty", "cancel"];
const STALE_MS = 30_000;
const MAX_INITIAL_PARTNERS = 8;
type TreatyOperation = "send" | "approve" | "cancel";
type TreatyAction = { operation: TreatyOperation; target?: TreatyPartner };
type Actor = NonNullable<ReturnType<typeof treatyActor>>;
const unknownPartner = (id: number): TreatyPartner => ({ id, name: `Alliance #${id}` });
const titleFor = { send: "Send treaty", approve: "Approve offer", cancel: "Cancel treaties" };

function TreatyCommand({ action, actor, scopeVersion, onReadback }: {
    action: TreatyAction; actor: Actor; scopeVersion: number; onReadback: () => void;
}) {
    const { session, scopeVersion: now, scopePending, scopeUnavailable } = useSession();
    const actorRegistered = treatyActors(session).some(candidate => candidate.id === actor.id);
    const path = action.operation === "send" ? SEND : action.operation === "approve" ? APPROVE : CANCEL;
    const targetArg = action.operation === "send" ? "receivers" : "senders";
    const targetId = action.target?.id;
    const target = targetId === undefined ? undefined : `AA:${targetId}`;
    const initialValues = useMemo(() => ({ actingAlliance: `AA:${actor.id}`, ...(target ? { [targetArg]: target } : {}) }), [actor.id, target, targetArg]);
    const visibleArgument = useCallback((arg: Argument) => arg.name !== "actingAlliance" && (!target || arg.name !== targetArg), [target, targetArg]);
    const exactScope = useCallback((values: Record<string, string | string[]>) => {
        const matches = (value: string | string[] | undefined, id: number) =>
            typeof value === "string" && (value.toLowerCase() === `aa:${id}` || value === String(id));
        if (!matches(values.actingAlliance, actor.id)) return "The acting alliance changed. Reopen the action.";
        if (targetId !== undefined && !matches(values[targetArg], targetId)) return "The selected alliance changed. Reopen the action.";
    }, [actor.id, targetId, targetArg]);
    const changed = scopePending || scopeUnavailable || now !== scopeVersion || !actorRegistered;
    const description = action.operation === "cancel"
        ? `Cancel all treaties and any pending offers between ${actor.name} and ${action.target?.name}.`
        : action.operation === "send" ? `From ${actor.name}` : `Receiving alliance: ${actor.name}`;
    return <>
        {changed && <p role="alert" className="text-sm text-destructive">The acting alliance changed. Reopen this action.</p>}
        <CommandDialogForm commandPath={path} initialValues={initialValues} description={description}
            showCommandTitle={false} filterArguments={visibleArgument} draftError={exactScope}
            runLabel={action.operation === "cancel" ? "Confirm cancellation" : titleFor[action.operation]} confirmLabel={action.operation === "cancel" ? undefined : "Confirm"}
            runDisabled={changed} onReadback={onReadback} readbackAllResults />
    </>;
}

function RelationRow({ relation, partner, alliance, canCancel, actionColumn, onCancel }: {
    relation: PartnerRelation; partner: TreatyPartner; alliance: TreatyPartner;
    canCancel: boolean; actionColumn: boolean; onCancel: (relation: PartnerRelation, partner: TreatyPartner) => void;
}) {
    const cancel = useCallback(() => onCancel(relation, partner), [onCancel, relation, partner]);
    const inspection = <AnchoredInspection subjectKey={`${alliance.id}:${partner.id}`} label={`Treaties with ${partner.name}`}
        trigger={<button type="button" className="flex w-full min-w-0 items-center gap-1 rounded-sm text-left hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-9">
            {partner.flag && <img src={partner.flag} alt="" className="h-4 w-6 shrink-0 rounded-[2px] object-contain" />}
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{partner.name}</span>
            <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>}>
        <div className="min-w-48 max-w-72 space-y-2">
            <div>
                <div className="font-semibold break-words">{partner.name}</div>
                <div className="text-xs text-muted-foreground">{partner.acronym ? `${partner.acronym} · ` : ""}AA:{partner.id}</div>
            </div>
            {relation.treaties.map(treaty => {
                const from = treaty.fromId === alliance.id ? alliance.name : partner.name;
                const to = treaty.toId === alliance.id ? alliance.name : partner.name;
                return <div key={`${treaty.fromId}:${treaty.toId}:${treaty.type}:${treaty.turns}`} className="border-t pt-1.5">
                    <div className="flex items-baseline justify-between gap-2"><strong>{treaty.type}</strong><span className="tabular-nums">{treaty.turns === -1 ? "Permanent" : `${treaty.turns} turns remaining`}</span></div>
                    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs">
                        <dt className="text-muted-foreground">Sender</dt><dd className="break-words">{from}</dd>
                        <dt className="text-muted-foreground">Recipient</dt><dd className="break-words">{to}</dd>
                    </dl>
                </div>;
            })}
            <div className="flex flex-wrap gap-1">
                <Button variant="outline" size="sm" asChild className="pointer-coarse:min-h-9">
                    <Link to={`/alliance/${partner.id}`}>Alliance profile</Link>
                </Button>
                <Button variant="ghost" size="sm" asChild className="pointer-coarse:min-h-9"><a href={`https://politicsandwar.com/alliance/id=${partner.id}`} target="_blank" rel="noreferrer">P&amp;W <ExternalLink className="size-3" /></a></Button>
                {canCancel && <AnchoredInspectionClose asChild>
                    <Button variant="ghost" size="sm" onClick={cancel} className="text-destructive pointer-coarse:min-h-9">Cancel treaties…</Button>
                </AnchoredInspectionClose>}
            </div>
        </div>
    </AnchoredInspection>;
    return <div className={cn("grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-x-2 border-t px-2.5 py-1", actionColumn ? "@min-[32rem]/table:grid-cols-[minmax(0,1fr)_11rem_3.5rem]" : "@min-[32rem]/table:grid-cols-[minmax(0,1fr)_11rem]")}>
        <div className="min-w-0">
            <GridEntityIdentity kind="alliance" id={partner.id} name={partner.name} inspect={inspection} gameLinkInInspection />
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 py-0.5 text-right text-sm @min-[32rem]/table:grid-cols-[minmax(0,1fr)_4.5rem] @min-[32rem]/table:text-left">
            {relation.treaties.map(treaty => <div key={`${treaty.fromId}:${treaty.toId}:${treaty.type}:${treaty.turns}`} className="grid grid-cols-1 gap-0 @min-[32rem]/table:contents">
                <span className="break-words font-medium" title={treaty.type}>{treaty.type}
                    {treaty.type.toLowerCase() === "protectorate" && <span className="ml-1 text-xs font-normal text-muted-foreground" title={treaty.fromId === alliance.id ? "Sent by this alliance" : "Received by this alliance"}>{treaty.fromId === alliance.id ? "↑" : "↓"}</span>}
                </span>
                <span className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground @min-[32rem]/table:text-sm">{treatyDuration(treaty.turns)}</span>
            </div>)}
        </div>
        {actionColumn && <div className="hidden @min-[32rem]/table:flex @min-[32rem]/table:justify-end">
            {canCancel && <Button variant="ghost" size="sm" onClick={cancel}
                className="text-muted-foreground hover:text-destructive pointer-coarse:min-h-9"
                aria-label={`Cancel treaties between ${alliance.name} and ${partner.name}`}>Cancel…</Button>}
        </div>}
    </div>;
}


function PendingTreatyInspection({ actor, showActorName, revision, canCancel, onAction }: {
    actor: Actor; showActorName: boolean; revision: string; canCancel: boolean;
    onAction: (action: TreatyAction) => void;
}) {
    const { showDialog } = useDialog();
    const [issuedRevision, setIssuedRevision] = useState<string>();
    const values = useMemo(() => pendingTreatyArgs(actor.id), [actor.id]);
    const { run, clear, isPending, latestResult, messages, runId, generation } = useCommandExecution({
        command: "treaty list", values, onStart: () => setIssuedRevision(revision),
    });
    const decoded = latestResult && readPendingTreatyResult(latestResult, actor.id);
    const stale = issuedRevision !== undefined && issuedRevision !== revision;
    return <>
        <Button type="button" variant="outline" size="sm" onClick={run} disabled={isPending}
            aria-label={`${issuedRevision === undefined ? "Check" : "Recheck"} pending offers for ${actor.name}`}
            className="max-w-full pointer-coarse:min-h-9">
            <span className="truncate">{issuedRevision === undefined ? "Check pending" : "Recheck pending"}{showActorName ? ` · ${actor.name}` : ""}</span>
        </Button>
        {issuedRevision !== undefined && <div className="basis-full min-w-0 border-t pt-1 mt-0.5" role="region" aria-label={`Pending offers for ${actor.name}`}>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <h3 className="flex-1 font-medium text-foreground">Pending offers · {actor.name}</h3>
                {stale && <span>Recheck required</span>}
                <Button variant="ghost" size="iconSm" disabled={isPending} aria-label="Hide pending offers" title="Hide pending offers"
                    onClick={() => { clear(); setIssuedRevision(undefined); }} className="pointer-coarse:size-9"><X className="size-3.5" /></Button>
            </div>
            {isPending && <p role="status" className="py-1 text-sm text-muted-foreground">Checking offers…</p>}
            {!isPending && decoded?.kind === "inconclusive" &&
                <p role="status" className="py-1 text-sm text-muted-foreground">No pending offers returned. Live availability could not be confirmed.</p>}
            {!isPending && decoded?.kind === "offers" && <div className="divide-y">
                {decoded.offers.map((offer, index) => {
                    const incoming = offer.to.id === actor.id;
                    const partner = incoming ? offer.from : offer.to;
                    return <div key={`${offer.from.id}:${offer.to.id}:${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1">
                        <div className="min-w-0 flex-1">
                            <Link to={`/alliance/${partner.id}`} className="break-words font-medium hover:underline text-sm">{partner.name}</Link>
                            <div className="text-xs text-muted-foreground">{incoming ? "Incoming" : "Outgoing"} · {offer.type}{offer.expires ? ` · ${offer.expires}` : ""}</div>
                        </div>
                        {incoming && <Button variant="outline" size="sm" disabled={stale}
                            onClick={() => onAction({ operation: "approve", target: partner })}
                            aria-label={`Approve offer from ${partner.name}`} className="pointer-coarse:min-h-9">Approve…</Button>}
                        {canCancel && <Button variant="ghost" size="sm" disabled={stale}
                            onClick={() => onAction({ operation: "cancel", target: partner })}
                            aria-label={`Cancel treaties with ${partner.name}`} className="pointer-coarse:min-h-9">Cancel…</Button>}
                    </div>;
                })}
            </div>}
            {!isPending && decoded?.kind === "output" && <>
                <p className="py-1 text-xs text-muted-foreground">Pending offer availability not confirmed.</p>
                <RenderResponse key={runId} jsonArr={messages} result={latestResult} generation={generation}
                    showDialog={showDialog} commandsDisabled />
            </>}
        </div>}
    </>;
}

export default function AllianceTreaties({ alliance, active }: { alliance: TreatyPartner; active: boolean }) {
    const { session, scopeVersion, scopePending, scopeUnavailable } = useSession();
    const client = useQueryClient();
    const { showDialog } = useDialog();
    const actors = useMemo(() => treatyActors(session), [session]);
    const [selection, setSelection] = useState<{ scopeVersion: number; id: number }>();
    const actor = treatyActor(actors, alliance.id, session?.alliance, selection?.scopeVersion === scopeVersion ? selection.id : undefined);
    const canCheck = Boolean(active && actors.length && !scopePending && !scopeUnavailable);
    const send = usePermission(SEND, { enabled: canCheck });
    const approve = usePermission(APPROVE, { enabled: canCheck });
    const cancel = usePermission(CANCEL, { enabled: canCheck });
    const canSend = canCheck && send.permission?.success === true && !send.error;
    const canApprove = canCheck && approve.permission?.success === true && !approve.error;
    const canCancel = canCheck && cancel.permission?.success === true && !cancel.error;
    const [showAll, setShowAll] = useState(false);
    const toggleAll = useCallback(() => setShowAll(previous => !previous), []);
    const query = useQuery({ ...bulkQueryOptions(CURRENT_TREATIES.endpoint, {}, false, STALE_MS), enabled: active });
    const decoded = useMemo(() => {
        if (!query.data?.data) return null;
        try { return readAllianceTreaties(query.data.data, alliance.id); }
        catch { return null; }
    }, [query.data?.data, alliance.id]);
    const identityArgs = useMemo(() => treatyIdentityArgs(decoded?.partners ?? []), [decoded]);
    const identity = useQuery({
        ...bulkQueryOptions(TABLE.endpoint, identityArgs, false, 300_000),
        enabled: active && !scopePending && Boolean(identityArgs.selection_str),
    });
    const names = useMemo(() => {
        if (!identity.data?.data || !decoded) return null;
        try { return readTreatyPartners(identity.data.data, new Set(decoded.partners.map(p => p.partnerId))); }
        catch { return null; }
    }, [identity.data?.data, decoded]);
    const relations = useMemo(() => (decoded?.partners ?? []).map(relation => ({
        relation, partner: names?.get(relation.partnerId) ?? unknownPartner(relation.partnerId),
    })).sort((a, b) => a.partner.name.localeCompare(b.partner.name, undefined, { sensitivity: "base" })),
    [decoded, names]);
    const [pendingRevision, setPendingRevision] = useState(0);
    const readback = useCallback(() => {
        setPendingRevision(previous => previous + 1);
        void client.invalidateQueries({ queryKey: [CURRENT_TREATIES.endpoint.name] });
    }, [client]);
    const refresh = useCallback(() => {
        void query.refetch();
        if (identityArgs.selection_str) void identity.refetch();
    }, [query.refetch, identity.refetch, identityArgs.selection_str]);
    const openAction = useCallback((action: TreatyAction) => {
        if (!actor || !canCheck) return;
        const permitted = action.operation === "send" ? canSend : action.operation === "approve" ? canApprove : canCancel;
        if (!permitted) return;
        const title = titleFor[action.operation] + (action.target ? ` ${action.operation === "send" ? "to" : action.operation === "approve" ? "from" : "with"} ${action.target.name}` : "");
        showDialog(title, <TreatyCommand action={action} actor={actor} scopeVersion={scopeVersion} onReadback={readback} />,
            { openInNewTab: true, focusNewTab: true, replaceActive: false });
    }, [actor, canCheck, canSend, canApprove, canCancel, showDialog, scopeVersion, readback]);
    const onSend = useCallback(() => openAction({ operation: "send", target: actor?.id !== alliance.id ? alliance : undefined }), [openAction, actor?.id, alliance]);
    const onApprove = useCallback(() => openAction({ operation: "approve", target: actor?.id !== alliance.id ? alliance : undefined }), [openAction, actor?.id, alliance]);
    const onCancel = useCallback((relation: PartnerRelation, partner: TreatyPartner) => {
        const other = actor ? cancelCounterparty(actor.id, alliance.id, relation.partnerId) : null;
        if (other !== null) openAction({ operation: "cancel", target: other === alliance.id ? alliance : partner });
    }, [actor, alliance, openAction]);
    const failed = query.isError || Boolean(query.data && !decoded);
    const identityFailed = Boolean(identityArgs.selection_str && (identity.isError || (identity.data && !names)));
    const identityLoading = relations.length > 0 && !names && !identityFailed;
    const actionColumn = Boolean(!failed && !identityLoading && canCancel && actor && relations.some(({ relation }) => cancelCounterparty(actor.id, alliance.id, relation.partnerId) !== null));
    const count = decoded?.partners.reduce((sum, relation) => sum + relation.treaties.length, 0);
    return <section aria-label="Current treaties" className="@container/table min-w-0 self-start rounded-md border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-1.5">
            <h2 className="text-sm font-semibold">Treaties {count !== undefined && <span className="ml-1 font-normal tabular-nums text-muted-foreground">{count} active</span>}</h2>
            <div className="flex flex-wrap items-center gap-1">
                <CommandLauncherButton commandPath={DIAGRAM} initialValues={{ alliances: `AA:${alliance.id}` }}
                    variant="ghost" size="sm" className="pointer-coarse:min-h-9">Diagram</CommandLauncherButton>
                <Button variant="ghost" size="sm" asChild className="pointer-coarse:min-h-9">
                    <a href="https://treaty.locutus.link" target="_blank" rel="noreferrer">History <ExternalLink className="size-3" /></a>
                </Button>
                <Button variant="ghost" size="iconSm" onClick={refresh} disabled={query.isFetching || identity.isFetching}
                    aria-label="Refresh treaties" title="Refresh treaties" className="pointer-coarse:size-9"><RefreshCw className="size-3.5" /></Button>
            </div>
        </div>
        {(canSend || canApprove || (canCancel && actors.length > 1)) && <div className="flex flex-wrap items-center gap-1.5 border-t px-2.5 py-1.5">
            {actors.length > 1 && <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0">Act as</span>
                <Select aria-label="Act as" value={actor?.id ?? ""} onChange={event => setSelection({ scopeVersion, id: Number(event.target.value) })}
                    className="max-w-48 truncate text-sm text-foreground">
                    {!actor && <option value="" disabled>Choose alliance</option>}
                    {actors.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
                </Select>
            </label>}
            {canSend && <Button disabled={!actor} variant="outline" size="sm" onClick={onSend} className="pointer-coarse:min-h-9">Send treaty…</Button>}
            {canApprove && <Button disabled={!actor} variant="ghost" size="sm" onClick={onApprove} className="pointer-coarse:min-h-9">Approve offer…</Button>}
            {canApprove && actor && <PendingTreatyInspection key={`${scopeVersion}:${actor.id}:${alliance.id}`} actor={actor} showActorName={actors.length === 1 && actor.id !== alliance.id}
                revision={`${pendingRevision}:${query.dataUpdatedAt}:${query.fetchStatus}:${query.isError}`} canCancel={canCancel} onAction={openAction} />}
        </div>}
        {!decoded && <p className="border-t px-2.5 py-2 text-sm text-muted-foreground" role={failed ? "alert" : "status"}>
            {failed ? "Could not load treaties." : "Loading treaties…"}
        </p>}
        {decoded && failed && <p role="alert" className="border-t px-2.5 py-1 text-xs text-muted-foreground">Refresh failed. Showing previous treaties.</p>}
        {decoded && decoded.omitted > 0 && <p role="alert" className="border-t px-2.5 py-1 text-xs text-muted-foreground">Some treaties could not be read.</p>}
        {decoded && !relations.length && !decoded.omitted && <p className="border-t px-2.5 py-2 text-sm text-muted-foreground">No active treaties</p>}
        {identityLoading && <p role="status" className="border-t px-2.5 py-2 text-sm text-muted-foreground">Loading partners…</p>}
        {relations.length > 0 && !identityLoading && <>
            <div className={cn("grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] gap-x-2 border-t px-2.5 py-1 text-xs text-muted-foreground", actionColumn ? "@min-[32rem]/table:grid-cols-[minmax(0,1fr)_11rem_3.5rem]" : "@min-[32rem]/table:grid-cols-[minmax(0,1fr)_11rem]")}>
                <span>Partner</span><span className="text-right @min-[32rem]/table:hidden">Treaty · remaining</span><span className="hidden grid-cols-[minmax(0,1fr)_4.5rem] gap-2 @min-[32rem]/table:grid"><span>Type</span><span className="text-right">Remaining</span></span>
            </div>
            {identityFailed && <p role="alert" className="border-t px-2.5 py-1 text-xs text-muted-foreground">Partner names unavailable.</p>}
            {relations.slice(0, showAll ? undefined : MAX_INITIAL_PARTNERS).map(({ relation, partner }) =>
                <RelationRow key={partner.id} relation={relation} partner={partner} alliance={alliance}
                    canCancel={Boolean(actionColumn && actor && cancelCounterparty(actor.id, alliance.id, partner.id) !== null)} actionColumn={actionColumn} onCancel={onCancel} />)}
            {relations.length > MAX_INITIAL_PARTNERS && <div className="border-t px-2.5 py-1">
                <Button variant="ghost" size="sm" onClick={toggleAll} className="pointer-coarse:min-h-9">{showAll ? "Show fewer" : `Show all ${relations.length} partners`}</Button>
            </div>}
        </>}
    </section>;
}
