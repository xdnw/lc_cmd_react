import { useAlliancePolicyAction } from "@/pages/coalitions/CoalitionPolicyButton";
import { useSession } from "@/components/api/SessionContext";
import { ContextualSubjectActionsButton } from "@/components/cmd/NationContextActionButtons";
import { TABLE } from "../../../lib/endpoints";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CM } from "../../../utils/Command";
import { getPwUrl } from "../../../lib/pwutil";
import { Button } from "@/components/ui/button";
import { Bell, Ellipsis, ExternalLink, RefreshCw, Shield, FileText } from "lucide-react";
import { commafy } from "../../../utils/StringUtil";
import EndpointWrapper from "@/components/api/bulkwrapper";
import LazyIcon from "@/components/ui/LazyIcon";
import React, { useState, useMemo, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useDialog } from "@/components/layout/DialogContext";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import BankAlertsButton from "@/components/cmd/BankAlertsButton";
import { alliancePopulationHref } from "./alliancePopulationRoute";
import { ALLIANCE_POPULATION_FILTERS as FILTERS } from "../nations/rosterModel";
import { profileComparisonState } from "@/lib/profileComparisonRoute";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProfileCompareButton } from "../ProfileComparison";
import AllianceWars from "./AllianceWarComparison";
import AllianceTreaties from "./AllianceTreatyPanel";
import { AllianceMetricOverview } from "./AllianceMetricOverview";

import { WebTable } from "@/lib/apitypes";

const builder = CM.placeholders('DBAlliance')
    .aliased()
    .add({ cmd: 'getname', alias: 'name' })
    .add({ cmd: 'getid', alias: 'id' })
    .add({ cmd: 'getrank', alias: 'rank' })
    .add({ cmd: 'getacronym', alias: 'acronym' })
    .add({ cmd: 'getflag', alias: 'flag' })
    .add({ cmd: 'getforum_link', alias: 'forumLink' })
    .add({ cmd: 'getdiscord_link', alias: 'discordLink' })
    .add({ cmd: 'getwiki_link', alias: 'wikiLink' })
    .add({ cmd: 'getdatecreated', alias: 'dateCreated' })
    .add({ cmd: 'getcolor', alias: 'color' })
    .add({ cmd: 'getscore', alias: 'score' })
    .add({ cmd: 'getestimatedstockpilevalue', alias: 'stockpileValue' })
    .add({ cmd: 'getestimatedstockpile', alias: 'stockpile' })
    .add({ cmd: 'getlootvalue', args: { 'score': '1' }, alias: 'lootValue' })
    .add({ cmd: 'getrevenueconverted', alias: 'revenue' })
    .add({ cmd: 'getcostconverted', alias: 'cost' })
    .add({ cmd: 'countmembers', alias: 'memberCount' })
    .add({ cmd: 'countnations', args: { "filter": FILTERS.applicants }, alias: 'applicantCount' })
    .add({ cmd: 'countnations', args: { "filter": FILTERS.taxable }, alias: 'taxableCount' })
    .add({ cmd: 'getnumtreasures', alias: 'treasures' })
    .add({ cmd: 'countnations', args: { "filter": FILTERS.gray }, alias: 'grayCount' })
    .add({ cmd: 'countnations', args: { "filter": FILTERS.activeGray }, alias: 'activeGrayCount' })
    .add({ cmd: 'countnations', args: { "filter": FILTERS.freeOffensiveSlots }, alias: 'c10WithoutRaids' })
    .add({ cmd: 'getcities', alias: 'cities' })
    .add({ cmd: 'getaverage', args: { "attribute": "avgland", 'filter': FILTERS.members }, alias: 'land_avg' })
    .add({ cmd: 'getaverage', args: { "attribute": "avg_infra", 'filter': FILTERS.members }, alias: 'infra_avg' })
    .add({ cmd: 'gettotal', args: { "attribute": "cityvalue", 'filter': FILTERS.members }, alias: 'cityValue' });

// Type for the row adapter created from the column data
type RowAdapter = ReturnType<typeof builder.createRowAdapter>;

const WHO_PATH: ["who"] = ["who"];

function AllianceActionShortcuts({close, inspect, policy, alerts, community}: {
    close: () => void; inspect: () => void; policy?: (() => void) | null; alerts?: () => void;
    community: readonly (readonly [string, unknown])[];
}) {
    const inspectAlliance = useCallback(() => { close(); inspect(); }, [close, inspect]);
    const viewPolicy = useCallback(() => { close(); policy?.(); }, [close, policy]);
    const viewAlerts = useCallback(() => { close(); alerts?.(); }, [close, alerts]);
    return <div className="flex flex-wrap items-center gap-1 pointer-coarse:[&_button]:min-h-9 pointer-coarse:[&_a]:min-h-9">
        <Button size="sm" variant="outline" onClick={inspectAlliance}><FileText className="size-3.5" /> Inspect alliance</Button>
        {policy && <Button size="sm" variant="outline" onClick={viewPolicy}><Shield className="size-3.5" /> Alliance policy</Button>}
        {alerts && <Button size="sm" variant="outline" onClick={viewAlerts}><Bell className="size-3.5" /> Bank alerts</Button>}
        {community.map(([label, href]) => <Button size="sm" variant="ghost" asChild key={label}><a href={String(href)} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> {label}</a></Button>)}
    </div>;
}

function AllianceProfileActions({ row, id }: { row: RowAdapter; id: number }) {
    const [open, setOpen] = useState(false);
    const [alertsOpen, setAlertsOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const { session, scopePending, scopeUnavailable } = useSession();
    const policy = useAlliancePolicyAction({ id, name: String(row.name) });
    const canAlert = Boolean(session?.user_valid && session.guild && !scopePending && !scopeUnavailable);
    const community = useMemo(() => ([["Forum", row.forumLink], ["Wiki", row.wikiLink]] as const).filter(([, href]) => Boolean(href)), [row.forumLink, row.wikiLink]);
    const restoreFocus = useCallback(() => requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true })), []);
    const { showDialog } = useDialog();
    const values = useMemo(() => ({ nationOrAlliances: `AA:${id}` }), [id]);
    const { run, isPending, messages, latestResult, runId, generation } = useCommandExecution({ command: "who", values });
    // The quick report is a read, not a launcher for the administrative and
    // Discord-modal buttons mixed into the /who response. The full runner
    // remains available with the same bound subject.
    const report = useMemo(() => messages.filter(message => typeof message.action !== "string")
        .map(message => ({ ...message, buttons: undefined })), [messages]);
    const handleOpen = useCallback((next: boolean) => {
        setOpen(next);
        if (next) run();
        else requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }, [run]);
    const closeReport = useCallback(() => setOpen(false), []);
    const openReport = useCallback(() => handleOpen(true), [handleOpen]);
    const openAlerts = useCallback(() => setAlertsOpen(true), []);
    const changeAlerts = useCallback((next: boolean) => { setAlertsOpen(next); if (!next) restoreFocus(); }, [restoreFocus]);
    const renderShortcuts = useCallback((close: () => void) => <AllianceActionShortcuts close={close} inspect={openReport} policy={policy} alerts={canAlert ? openAlerts : undefined} community={community} />, [openReport, policy, canAlert, openAlerts, community]);
    return (
        <>
            <ContextualSubjectActionsButton context={{ kind: "alliance", id, name: String(row.name) }} showLabel triggerRef={triggerRef}
                omitFromCommonPaths={["who"]} contextActions={renderShortcuts} />
            <BankAlertsButton subject={{ kind: "alliance", id }} hideTrigger open={alertsOpen} onOpenChange={changeAlerts} />
            <Dialog open={open} onOpenChange={handleOpen}>
            <DialogContent aria-describedby={undefined} className="max-w-xl max-h-[85dvh] overflow-y-auto">
                <DialogTitle>Alliance information</DialogTitle>
                <RenderResponse key={runId} jsonArr={report} result={latestResult} pending={isPending}
                    generation={generation} showDialog={showDialog} />
                {!isPending && latestResult?.status === "error" && (
                    <Button variant="outline" onClick={run}>Try again</Button>
                )}
                <div className="flex flex-wrap items-center gap-1.5 border-t pt-3 [@media(pointer:coarse)]:[&_button]:min-h-10 [@media(pointer:coarse)]:[&_a]:min-h-10">
                    <Button size="sm" asChild>
                        <Link to={alliancePopulationHref(id, FILTERS.members)} state={profileComparisonState({ kind: "alliance", id, name: String(row.name) })} onClick={closeReport}>Members</Link>
                    </Button>
                    <Button variant="ghost" size="sm" asChild>
                        <a href={getPwUrl(`alliance/id=${id}`)} target="_blank" rel="noreferrer">Politics &amp; War <LazyIcon name="ExternalLink" /></a>
                    </Button>
                    <CommandLauncherButton variant="ghost" size="sm" commandPath={WHO_PATH} initialValues={values}
                        onClick={closeReport}>Command options</CommandLauncherButton>
                </div>
            </DialogContent>
            </Dialog>
        </>
    );
}

function AllianceHeader({ row, id, refresh, fetching }: { row: RowAdapter; id: number; refresh: () => void; fetching: boolean }) {
    const { scopeVersion } = useSession();
    const rank = row.rank == null || row.rank === "" ? null : Number(row.rank);
    const score = row.score == null || row.score === "" ? null : Number(row.score);
    const summary = [rank !== null && Number.isFinite(rank) && rank > 0 ? `#${commafy(rank)}` : null,
        score !== null && Number.isFinite(score) && score >= 0 ? `${commafy(score)} score` : null].filter(Boolean).join(" · ");
    const groups = [
        { label: "Members", count: row.memberCount, filter: FILTERS.members },
        { label: "Applicants", count: row.applicantCount, filter: FILTERS.applicants },
        { label: "Taxable", count: row.taxableCount, filter: FILTERS.taxable },
    ];
    return (
        <header className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                <div className="flex min-w-0 flex-1 basis-48 items-center gap-2.5">
                    {row.flag && <img src={row.flag as string} alt="" className="h-10 w-16 shrink-0 rounded-sm object-contain" />}
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                            <h1 className="text-xl font-semibold leading-tight [overflow-wrap:anywhere]">{row.name as string}</h1>
                            {row.acronym && <span className="text-xs text-muted-foreground">{row.acronym as string}</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            {summary && <span>{summary}</span>}
                            {row.discordLink && <a href={String(row.discordLink)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline pointer-coarse:min-h-8">Discord <ExternalLink className="size-3" /></a>}
                        </div>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" asChild><a href={getPwUrl(`alliance/id=${id}`)} target="_blank" rel="noreferrer" className="pointer-coarse:min-h-9">Open in P&amp;W <ExternalLink className="size-3.5" /></a></Button>
                    <ProfileCompareButton key={id} origin={{kind: "alliance", id, name: String(row.name)}} />
                    <AllianceProfileActions key={`${scopeVersion}:${id}`} row={row} id={id} />
                    <Button variant="ghost" size="iconSm" onClick={refresh} disabled={fetching} aria-label="Refresh alliance" title="Refresh alliance" className="pointer-coarse:size-9"><RefreshCw className={`size-4 ${fetching ? "animate-spin" : ""}`} /></Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {groups.map(({ label, count, filter }) => (
                    <Link key={label} to={alliancePopulationHref(id, filter)} state={profileComparisonState({ kind: "alliance", id, name: String(row.name) })}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-sm text-primary hover:underline focus-visible:outline-ring pointer-coarse:min-h-9">
                        <span className="font-semibold tabular-nums">{commafy(count as number)}</span>
                        {label}
                    </Link>
                ))}
            </div>
        </header>
    );
}

const AllianceData = React.memo(({ data, reload, fetching }: { data: WebTable; reload: () => void; fetching: boolean }) => {
    const row = data.cells.length === 2 ? builder.createRowAdapter(data.cells[1] as (string | number)[]) : null;
    const id = Number(row?.id);
    const [params] = useSearchParams();
    const warEntry = params.get("war");
    const [seenEntry, setSeenEntry] = React.useState(warEntry);
    const [warTab, setWarTab] = React.useState<{ allianceId: number; active: boolean } | null>(() =>
        warEntry !== null ? { allianceId: id, active: true } : null);
    if (seenEntry !== warEntry) {
        setSeenEntry(warEntry);
        if (warEntry !== null) setWarTab({ allianceId: id, active: true });
    }
    const handleActivity = React.useCallback((value: string) => {
        setWarTab(previous => value === "wars" ? { allianceId: id, active: true }
            : previous?.allianceId === id ? { allianceId: id, active: false } : previous);
    }, [id]);
    if (!row) return <p className="p-4 text-muted-foreground">No single alliance found.</p>;
    if (!Number.isSafeInteger(id) || id <= 0 || !row.name) return <p className="p-4 text-muted-foreground">Alliance not found.</p>;

    return (
        <div className="min-w-0 space-y-1.5 px-2 py-2 sm:px-3">
            <AllianceHeader row={row} id={id} refresh={reload} fetching={fetching} />
            <Tabs value={warTab?.allianceId === id && warTab.active ? "wars" : "overview"} key={id} preloadStrategy="none" onValueChange={handleActivity}>
                <div className="flex flex-wrap items-end gap-x-2 border-b">
                    <TabsList aria-label="Alliance activity" className="border-b-0">
                        <TabsTrigger value="overview">Overview</TabsTrigger>
                        <TabsTrigger value="wars">Wars</TabsTrigger>
                    </TabsList>
                </div>
                <TabsContent value="overview" forceMount>
            <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.85fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(24rem,0.7fr)]">
                <div className="lg:order-2">
                    <AllianceTreaties key={id} alliance={{ id, name: String(row.name), acronym: row.acronym as string }}
                        active={!(warTab?.allianceId === id && warTab.active)} />
                </div>
                <AllianceMetricOverview row={row} origin={{ kind: "alliance", id, name: String(row.name) }}
                    nationHref={filter => alliancePopulationHref(id, filter)} />
            </div>
                </TabsContent>
                <TabsContent value="wars" forceMount={warTab?.allianceId === id}>
                    <AllianceWars allianceId={id} active={warTab?.allianceId === id && warTab.active} />
                </TabsContent>
            </Tabs>
        </div>
    );
});
export default function Alliance() {
    const type = "Alliance";
    const { alliance } = useParams<{ alliance: string }>();

    return (
        <EndpointWrapper
            endpoint={TABLE}
            args={{
                type: type,
                selection_str: alliance,
                columns: builder.array(),
            }}
        >
            {({ data, reload, isRefetching }) => <AllianceData key={alliance} data={data} reload={reload} fetching={isRefetching} />}
        </EndpointWrapper>
    );
}