import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ExternalLink, Mail, ShieldAlert } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import GrowthCostsButton from "@/components/cmd/GrowthCostsButton";
import { OwnInterviewButton } from "@/components/cmd/InterviewActions";
import MarkupRenderer from "@/components/ui/MarkupRenderer";
import { Button } from "@/components/ui/button";
import { BALANCE, MY_AUDITS, MY_WARS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import type { WebAudit, WebBalance, WebMyWars, WebSession } from "@/lib/apitypes";
import { auditLabel, auditValue, auditSeverityClass, recruitAuditPaths, cityBuildAudits } from "@/components/cmd/auditPresentation";
import { announcementRouteScope, announcementTitlesOptions } from "../announcements/announcementState";
import { bankResources, balanceResources, balanceResourceKeys, formatBankQuantity } from "../balance/withdrawal";
import { ResourceBreakdownPanel } from "@/components/ui/ResourceBreakdownPanel";
import { ResourceVectorCopyButton } from "@/components/ui/resourceMap";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import { AnchoredInspection } from "@/components/ui/anchored-inspection";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { OwnWarsResult, UNIT_ROWS } from "./OwnWars";
import BeigeReminderManagement from "./BeigeReminderManagement";

const GAME = "https://politicsandwar.com";
const route = (path: string) => `${process.env.BASE_PATH}${path}`;
const formatNumber = (value: number) => Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 1 }) : "—";

export default function GuildMember() {
    const { session, isLoading, scopePending, scopeUnavailable, scopeVersion } = useSession();
    if (isLoading || scopePending) return <p className="p-3 text-sm text-muted-foreground" role="status">Loading your nation…</p>;
    if (scopeUnavailable || !session?.nation || session.nation_valid === false || !session.guild) {
        return <p className="p-3 text-sm" role="alert">Confirm your linked nation and select a server to view your activity.</p>;
    }
    return <MemberOverview key={`${scopeVersion}:${session.guild}:${session.nation}`} session={session} nationId={session.nation} />;
}

function MemberOverview({ session, nationId }: { session: WebSession; nationId: number }) {
    // Self-only reads, in parallel through the existing batched query transport.
    const warQuery = useQuery(bulkQueryOptions(MY_WARS.endpoint, {}));
    const auditQuery = useQuery(bulkQueryOptions(MY_AUDITS.endpoint, {}));
    const balanceQuery = useQuery(bulkQueryOptions(BALANCE.endpoint, {}));
    // Match the recipient MESSAGE list; raw unread_count includes other types.
    const announcementsQuery = useQuery(announcementTitlesOptions());
    const wars = warQuery.isError ? undefined : warQuery.data?.data;
    const ownWars = wars?.me?.id === nationId ? wars : undefined;
    const balance = balanceQuery.isError ? undefined : balanceQuery.data?.data;
    const ownBalance = balance?.id === nationId && !balance.is_aa ? balance : undefined;
    const me = ownWars?.me;
    const active = ownWars ? ownWars.offensives.length + ownWars.defensives.length : 0;
    const audits = auditQuery.isError ? undefined : auditQuery.data?.data?.values;
    const unread = announcementsQuery.isError ? undefined : announcementsQuery.data?.data?.values.filter(entry => entry.active);
    const [showMilitary, setShowMilitary] = useState(false);
    const toggleMilitary = useCallback(() => setShowMilitary(value => !value), []);
    const actor = `nation:${nationId}`;
    const nationName = me?.nation || session.nation_name || `Nation #${nationId}`;
    const alliance = me?.alliance || session.alliance_name;

    const announcementScope = announcementRouteScope(session);
    const allianceActivity = <aside className="min-w-0 space-y-3" aria-label="Alliance activity">
        <section aria-label="Announcements">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-b pb-1">
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                    <Mail className={`size-4 shrink-0 ${unread?.length ? "text-primary" : "text-muted-foreground"}`} aria-hidden="true" />Announcements
                </h2>
                <Button size="sm" variant="ghost" asChild>
                    <Link to={route(unread?.length ? "announcements?unread=1" : "announcements")} aria-label="Announcements">{unread?.length ? "Unread list" : "All messages"} <ArrowRight className="size-3.5" /></Link>
                </Button>
            </div>
            {unread ? unread.length ? <>
                <p className="mt-1 text-xs text-muted-foreground">{unread.length} unread message{unread.length === 1 ? "" : "s"}</p>
                <ul className="divide-y">
                    {unread.slice(0, 3).map(entry => <li key={entry.id}>
                        <Link to={route(`announcement/${entry.id}`)} state={{ announcementScope }} prefetch="none"
                            className="flex min-w-0 items-center gap-2 py-1.5 text-sm font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-9">
                            <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                            <span className="min-w-0 flex-1 break-words">{entry.title}</span><ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </Link>
                    </li>)}
                </ul>
                {unread.length > 3 && <Link to={route("announcements?unread=1")} className="text-xs text-primary hover:underline">View {unread.length - 3} more unread</Link>}
            </> : <p className="pt-1.5 text-sm text-muted-foreground">No unread messages</p> : announcementsQuery.isPending ? <p className="pt-1.5 text-sm text-muted-foreground">Loading messages…</p> : <ReadFailure label="Messages unavailable" onRetry={announcementsQuery.refetch} />}
        </section>
        <section aria-label="Alliance checks">
            <h2 className="flex items-center gap-1.5 border-b pb-1 text-sm font-semibold"><ShieldAlert aria-hidden="true" className={`size-4 ${audits?.length ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`} />Alliance checks{audits && audits.length > 0 && <span className="ml-auto text-xs font-medium text-muted-foreground">{audits.length} flagged</span>}</h2>
            {audits ? audits.length > 0 ? <AuditList audits={audits} actor={actor} /> : <p className="pt-1.5 text-sm text-muted-foreground">No audit issues reported</p>
                : auditQuery.isPending ? <p className="pt-1.5 text-sm text-muted-foreground">Checking requirements…</p>
                : <ReadFailure label="Requirements unavailable" onRetry={auditQuery.refetch} />}
        </section>
    </aside>;
    const fundingGrowth = <section key="funding" className="min-w-0 space-y-2" aria-label="Nation economy">
        <div>
            <div className="flex items-center justify-between gap-2 border-b pb-1">
                <h2 className="text-sm font-semibold">Deposit balance</h2>
                <Button size="sm" variant="ghost" asChild><Link to={route("balance/self")}>My bank <ArrowRight className="size-3.5" /></Link></Button>
            </div>
            {ownBalance ? <DepositSummary balance={ownBalance} full={!!ownWars && !active} /> : balanceQuery.isPending ? <p className="text-sm text-muted-foreground">Loading balance…</p> : <ReadFailure label="Deposit balance unavailable" onRetry={balanceQuery.refetch} />}
        </div>
        <div>
            <h2 className="mb-1 border-b pb-1 text-sm font-semibold">Resources & upgrades</h2>
            <div className="flex flex-wrap gap-1.5">
                <CommandLauncherButton commandPath={["nation", "revenue"]} initialValues={{ nations: actor }} size="sm" variant="ghost">Revenue &amp; upkeep <ArrowRight className="size-3.5" /></CommandLauncherButton>
                <CommandLauncherButton commandPath={["nation", "stockpile"]} initialValues={{ nationOrAlliance: actor }} size="sm" variant="ghost">My stockpile <ArrowRight className="size-3.5" /></CommandLauncherButton>
                <GrowthCostsButton nationId={nationId} variant="ghost">Upgrade costs <ArrowRight className="size-3.5" /></GrowthCostsButton>
                <CommandLauncherButton commandPath={["build", "get"]} initialValues={{ nation: actor }} size="sm" variant="ghost">My city builds <ArrowRight className="size-3.5" /></CommandLauncherButton>
                <CommandLauncherButton commandPath={["grant_template", "list"]} size="sm" variant="ghost">Grant templates <ArrowRight className="size-3.5" /></CommandLauncherButton>
            </div>
        </div>
    </section>;
    const militaryActivity = <section key="military" className="min-w-0" aria-label="Military activity">
        {ownWars ? active > 0 ? <><OwnWarsResult wars={ownWars} nationId={nationId} /><div className="flex justify-end pb-1"><Button size="sm" variant="ghost" asChild><Link to={route("raid")}>Find raid targets <ArrowRight className="size-3.5" /></Link></Button></div></> : <>
            <div className="rounded-md border bg-card/40 px-2 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-base font-semibold">Military & raiding</h2>
                        {!showMilitary && <p className="text-sm text-muted-foreground">You currently have no wars</p>}
                    </div>
                    <Button size="sm" asChild><Link to={route("raid")}>Find raid targets <ArrowRight className="size-3.5" /></Link></Button>
                </div>
                {!showMilitary && <QuietMilitary wars={ownWars} />}
                <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-1">
                    <Button size="sm" variant="outline" aria-expanded={showMilitary} onClick={toggleMilitary}>
                        {showMilitary ? "Hide military details" : "My military & wars"} <ChevronDown aria-hidden="true" className={`size-3.5 ${showMilitary ? "rotate-180" : ""}`} />
                    </Button>
                    <Button size="sm" variant="ghost" asChild><a href={`${GAME}/nation/military/`} target="_blank" rel="noreferrer">Recruit in P&amp;W <ExternalLink className="size-3" /></a></Button>
                    <BeigeReminderManagement ownId={nationId} />
                </div>
            </div>
            {showMilitary && <OwnWarsResult wars={ownWars} nationId={nationId} />}
        </> : warQuery.isPending ? <p className="py-2 text-sm text-muted-foreground">Loading wars…</p> : <>
            <ReadFailure label="Unable to load your wars" onRetry={warQuery.refetch} />
            <Button size="sm" variant="outline" asChild><a href={`${GAME}/nation/war/`} target="_blank" rel="noreferrer">Wars in P&amp;W</a></Button>
        </>}
        {!ownWars && <div className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
            <BeigeReminderManagement ownId={nationId} />
            <Button size="sm" variant="outline" asChild><Link to={route("raid")}>Find raid targets <ArrowRight className="size-3.5" /></Link></Button>
        </div>}
    </section>;

    return <section className="@container/member mx-auto w-full min-w-0 max-w-[100rem] px-2 py-2 sm:px-4" aria-label="Member overview">
        <header className="border-b pb-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h1 className="min-w-0 text-xl font-semibold leading-tight tracking-tight sm:text-2xl">
                    <a href={`${GAME}/nation/id=${nationId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-foreground hover:underline">
                        {nationName}<ExternalLink aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                    </a>
                </h1>
                <div className="flex flex-wrap items-center gap-1">
                    <OwnInterviewButton subject={{ id: nationId, name: nationName }} />
                    <CommandLauncherButton commandPath={["who"]} initialValues={{ nationOrAlliances: actor }} variant="ghost" size="sm">Nation details <ArrowRight className="size-3.5" /></CommandLauncherButton>
                </div>
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                {alliance && <span className="font-medium text-foreground/80">{alliance}</span>}
                {me && <>
                    <span><strong className="font-medium text-foreground">{formatNumber(me.cities)}</strong> cities</span>
                    <span><strong className="font-medium text-foreground">{formatNumber(me.avg_infra)}</strong> avg. infra</span>
                    <span><strong className="font-medium text-foreground">{formatNumber(me.score)}</strong> score</span>
                    {me.beige_turns > 0 && <span className="font-medium text-amber-700 dark:text-amber-300">{me.beige_turns} beige turns</span>}
                </>}
            </div>
        </header>
        <div className="grid min-w-0 items-start gap-x-5 gap-y-3 pt-2 @min-[960px]/member:grid-cols-[minmax(0,1fr)_minmax(15.5rem,.32fr)]">
            {active ? <>
                {militaryActivity}
                <div className="grid min-w-0 gap-3 @min-[700px]/member:grid-cols-2 @min-[960px]/member:grid-cols-1">
                    {allianceActivity}
                    {fundingGrowth}
                </div>
            </> : <>
                <div className="min-w-0 @min-[960px]/member:col-start-1 @min-[960px]/member:row-start-1">{militaryActivity}</div>
                <div className={`min-w-0 @min-[960px]/member:col-start-2 @min-[960px]/member:row-start-1 @min-[960px]/member:row-span-2 ${audits?.length || unread?.length ? "order-1" : "order-2"}`}>{allianceActivity}</div>
                <div className="order-1 min-w-0 @min-[960px]/member:col-start-1 @min-[960px]/member:row-start-2">{fundingGrowth}</div>
            </>}
        </div>
    </section>;
}

function ReadFailure({ label, onRetry }: { label: string; onRetry: () => unknown }) {
    const retry = useCallback(() => { void onRetry(); }, [onRetry]);
    return <div className="flex flex-wrap items-center gap-2 text-sm"><span role="status" className="text-muted-foreground">{label}</span><Button variant="ghost" size="sm" onClick={retry}>Retry</Button></div>;
}

function QuietMilitary({ wars }: { wars: WebMyWars }) {
    return <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 @min-[520px]/member:grid-cols-4">
        {UNIT_ROWS.filter(row => row.unit !== "SPIES").map(row => {
            const count = wars.me[row.count];
            const cap = wars[row.cap];
            const known = Number.isFinite(count) && count >= 0;
            const compact = Math.max(count || 0, cap || 0) >= 1_000_000;
            const fill = known && Number.isFinite(cap) && cap > 0 ? Math.min(100, count / cap * 100) : null;
            return <div key={row.unit} className="min-w-0">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground"><MilitaryUnitIcon unit={row.unit} />{row.label}</dt>
                <dd>
                    <Tooltip delayDuration={400}>
                        <AnchoredInspection subjectKey={`${wars.me.id}:${row.unit}`} label={`${row.label} inventory`}
                            trigger={<TooltipTrigger asChild><button type="button"
                                aria-label={`${row.label}: ${known ? formatNumber(count) : "unknown"} of ${Number.isFinite(cap) && cap >= 0 ? formatNumber(cap) : "unknown"} capacity, inspect`}
                                className="block w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-9">
                                <span className="flex flex-wrap items-baseline gap-x-1 text-sm">
                                    <strong className="font-semibold underline decoration-dotted decoration-muted-foreground underline-offset-3"><MilitaryQuantity value={count} compact={compact} /></strong>
                                    <span className="text-xs text-muted-foreground">/ <MilitaryQuantity value={cap} compact={compact} /></span>
                                </span>
                                {fill !== null && <span className="mt-1 block h-1 rounded-full bg-muted" aria-hidden="true">
                                    <span className="block h-full rounded-full bg-primary/70" style={{ width: `${fill}%` }} />
                                </span>}
                            </button></TooltipTrigger>}>
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="font-semibold flex items-center gap-1"><MilitaryUnitIcon unit={row.unit} />{row.label}</div>
                                    <div className="mt-1 font-medium"><MilitaryQuantity value={count} /> <span className="text-xs text-muted-foreground">/ <MilitaryQuantity value={cap} /> capacity</span></div>
                                </div>
                                <BlockCopyButton getText={() => String(count)} disabled={!known} variant="ghost"
                                    className="size-7 [@media(pointer:coarse)]:size-10 shrink-0" aria-label={`Copy ${row.label.toLowerCase()} count`} />
                            </div>
                        </AnchoredInspection>
                        <TooltipContent>{row.label}: <MilitaryQuantity value={count} /> / <MilitaryQuantity value={cap} /> capacity</TooltipContent>
                    </Tooltip>
                </dd>
            </div>;
        })}
    </dl>;
}

const ESSENTIAL_RESOURCES = new Set(["FOOD", "GASOLINE", "MUNITIONS"]);

function DepositSummary({ balance, full }: { balance: WebBalance; full: boolean }) {
    const money = bankResources.find(resource => resource.key === "MONEY")!;
    const entries = balanceResources
        .filter(resource => resource.key !== "CREDITS" || balance.total[resource.index] !== 0)
        .map(({ key, label, index }) => ({ key, label, value: balance.total[index] }));
    const essentials = entries.filter(resource => ESSENTIAL_RESOURCES.has(resource.key));
    const otherResources = entries.filter(resource => resource.key !== "MONEY");
    const canWithdraw = Object.keys(balance.access ?? {}).length > 0 && !balance.no_access_msg;
    return <div className="@container/balance min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-0.5">
            <p className="min-w-0 wrap-anywhere text-xl font-semibold tabular-nums">{formatBankQuantity(money.key, balance.total[money.index])}</p>
            <AnchoredInspection subjectKey={`deposit:${balance.id}`} label="All deposit resources" align="end"
                className="w-72 p-0"
                trigger={<Button size="sm" variant="ghost" className="shrink-0 [@media(pointer:coarse)]:min-h-9">
                    All resources <ChevronDown aria-hidden="true" className="size-3.5" />
                </Button>}>
                <ResourceBreakdownPanel title="Deposit balance" entries={entries} resourceIcons compact showEntryCount={false}
                    className="border-0 bg-transparent"
                    headerActions={<ResourceVectorCopyButton values={balance.total} resourceKeys={balanceResourceKeys} label="Copy deposit balance amounts" className="[@media(pointer:coarse)]:size-10" />} />
            </AnchoredInspection>
        </div>
        <ResourceBreakdownPanel title="Essential deposit resources" entries={essentials} resourceIcons compact layout="strip"
            className={`[&>dl]:grid-cols-3 ${full ? "@min-[32rem]/balance:hidden" : ""}`} />
        {full && <ResourceBreakdownPanel title="Deposit resources" entries={otherResources} resourceIcons compact layout="strip"
            className="hidden @min-[32rem]/balance:flex" />}
        {!canWithdraw && <div className="mt-2 border-l-2 border-amber-500/70 pl-2 text-xs text-muted-foreground">
            {balance.no_access_msg ? <MarkupRenderer content={balance.no_access_msg} /> : "No withdrawal access"}
        </div>}
    </div>;
}

function AuditList({ audits, actor }: { audits: WebAudit[]; actor: string }) {
    return <ul className="divide-y">
        {[...audits].sort((a, b) => b.severity - a.severity).map((audit, i) => <li key={`${audit.audit}:${i}`} className="py-1.5">
            <div className="flex items-start justify-between gap-1.5">
                <details className="min-w-0 flex-1" open={audits.length === 1 && !recruitAuditPaths[audit.audit] && !cityBuildAudits.has(audit.audit)}>
                    <summary className="cursor-pointer break-words text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <span className={`font-semibold ${auditSeverityClass(audit.severity)}`}>{auditLabel(audit.audit)}</span>
                        {auditValue(audit) && <span className="ml-1 text-muted-foreground">· {auditValue(audit)}</span>}
                    </summary>
                    {audit.description && <div className="mt-1 break-words text-xs text-muted-foreground"><MarkupRenderer content={audit.description} /></div>}
                </details>
                {recruitAuditPaths[audit.audit] && <Button variant="ghost" size="sm" asChild><a href={`${GAME}/nation/military/${recruitAuditPaths[audit.audit]}/`} target="_blank" rel="noreferrer" aria-label={audit.audit === "BUY_SPIES" ? "Buy spies in P&W" : `${auditLabel(audit.audit)} in P&W`}>Buy <ExternalLink className="size-3" /></a></Button>}
                {cityBuildAudits.has(audit.audit) && <CommandLauncherButton commandPath={["build", "get"]} initialValues={{ nation: actor }} variant="ghost" size="sm">Builds <ArrowRight className="size-3.5" /></CommandLauncherButton>}
                {audit.audit === "CHECK_DEPOSITS" && <Button size="sm" variant="ghost" asChild><Link to={route("balance/self")}>View balance</Link></Button>}
                {(audit.audit === "OBTAIN_RESOURCES" || audit.audit === "OBTAIN_WARCHEST") && <CommandLauncherButton commandPath={["nation", "stockpile"]} initialValues={{ nationOrAlliance: actor }} variant="ghost" size="sm">Stockpile <ArrowRight className="size-3.5" /></CommandLauncherButton>}
                {audit.audit === "RAID" && <Button variant="ghost" size="sm" asChild><Link to={route("raid")}>Find targets</Link></Button>}
            </div>
        </li>)}
    </ul>;
}
