import { useCallback, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, ExternalLink, RefreshCw, Search, Shield, Swords } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { activityEntryPath } from "@/components/layout/contextPreservingNavigation";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import BankAlertsButton from "@/components/cmd/BankAlertsButton";
import GrowthCostsButton from "@/components/cmd/GrowthCostsButton";
import { ContextualNationActionsButton } from "@/components/cmd/NationContextActionButtons";
import { ProfileCompareButton } from "../ProfileComparison";
import QueryComponent from "@/components/cmd/QueryComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MilitaryQuantity, MilitaryUnitIcon } from "@/components/ui/military-presentation";
import { TABLE } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { activityLabel, nationUrl, rankLabel } from "../nations/rosterModel";
import { decodeNation, nationPath, nationTableArgs, parseNationId, type NationSummary } from "./nationModel";

function NationLookup({ selected, own }: { selected: number | null; own: number | null }) {
    const navigate = useNavigate();
    const [value, setValue] = useState("");
    const [searchNames, setSearchNames] = useState(false);
    const [invalid, setInvalid] = useState(false);
    const { session } = useSession();

    const open = useCallback((id: number) => {
        setValue("");
        setInvalid(false);
        setSearchNames(false);
        if (id !== selected) navigate(nationPath(id), { state: { nationBack: true } });
    }, [navigate, selected]);
    const submit = (event: FormEvent) => {
        event.preventDefault();
        const id = parseNationId(value);
        if (id === null) setInvalid(true);
        else open(id);
    };
    const chooseNation = useCallback((_key: string, chosen: string) => {
        const id = parseNationId(chosen);
        if (id !== null) open(id);
    }, [open]);

    return <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <form onSubmit={submit} className="flex min-w-0 flex-1 basis-full items-center gap-1.5 sm:max-w-lg sm:basis-auto">
                <label className="min-w-0 flex-1">
                    <span className="sr-only">Nation ID or P&amp;W link</span>
                    <Input value={value} onChange={event => { setValue(event.target.value); setInvalid(false); }}
                        placeholder="Nation ID or P&W link" aria-invalid={invalid} className="w-full [@media(pointer:coarse)]:min-h-10" />
                </label>
                <Button type="submit" variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-10">
                    <Search className="size-3.5" aria-hidden="true" /> Open
                </Button>
            </form>
            {session && <Button variant="ghost" size="sm" onClick={() => setSearchNames(current => !current)}
                aria-expanded={searchNames} className="[@media(pointer:coarse)]:min-h-10">
                {searchNames ? "Close name search" : "Find by name"}
            </Button>}
            {own !== null && own !== selected && <Button variant="ghost" size="sm" asChild>
                <Link to={nationPath(own)} state={{ nationBack: true }} className="[@media(pointer:coarse)]:min-h-10">Your nation <ChevronRight className="size-4" /></Link>
            </Button>}
        </div>
        {invalid && <p role="alert" className="text-sm text-destructive">Enter a nation ID or nation link.</p>}
        {searchNames && session && <div className="max-w-lg" role="group" aria-label="Find nation by name">
            <QueryComponent element="DBNation" multi={false} argName="nation" initialValue="" setOutputValue={chooseNation} />
        </div>}
    </div>;
}

const format = (value: number | null) => value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
const units = [
    ["SOLDIER", "Soldiers", "soldiers"],
    ["TANK", "Tanks", "tanks"],
    ["AIRCRAFT", "Aircraft", "aircraft"],
    ["SHIP", "Ships", "ships"],
] as const;

function SlotCount({ label, used, cap }: { label: string; used: number | null; cap: number | null }) {
    // Show over-cap counts honestly; the graphic only encodes occupancy of known slots.
    const canDraw = used !== null && cap !== null && cap > 0 && cap <= 12;
    return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex min-w-24 items-center gap-1.5 text-sm text-muted-foreground">
            {label === "Offensive" ? <Swords className="size-4" aria-hidden="true" /> : <Shield className="size-4" aria-hidden="true" />}
            {label}
        </span>
        {canDraw && <span aria-hidden="true" className="flex gap-1">
            {Array.from({ length: cap }, (_, index) => <span key={index}
                className={`h-3 w-4 rounded-sm border ${index < used ? "border-primary/60 bg-primary/70" : "border-border bg-muted/30"}`} />)}
        </span>}
        <span className="font-medium tabular-nums">{format(used)} / {format(cap)}</span>
    </div>;
}

function NationOverview({ nation, own, signedIn, fetching, refresh }: {
    nation: NationSummary; own: boolean; signedIn: boolean; fetching: boolean; refresh: () => void;
}) {
    const protection = [
        nation.beige === true ? "Beige" : null,
        nation.vacationTurns !== null && nation.vacationTurns > 0 ? `VM · ${nation.vacationTurns} turns left` : null,
    ].filter(Boolean);
    return <article className="@container/profile overflow-hidden rounded-lg border bg-card">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-2 border-b px-3 py-2.5 sm:px-4 @min-[36rem]/profile:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <h1 className="break-words text-xl font-semibold leading-tight [overflow-wrap:anywhere]">{nation.name}</h1>
                    {own && <span className="text-xs text-muted-foreground">Your nation</span>}
                    <span className="text-xs tabular-nums text-muted-foreground">#{nation.id}</span>
                </div>
                {nation.leader && <div className="mt-0.5 text-sm text-muted-foreground">{nation.leader}</div>}
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    {nation.allianceId === 0 ? <span>Unaffiliated</span> : nation.allianceId === null ? <span>Alliance unknown</span> :
                        <><Link to={`/alliance/${nation.allianceId}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline [@media(pointer:coarse)]:min-h-8">
                            {nation.alliance ?? `Alliance #${nation.allianceId}`} <ChevronRight className="size-3.5" aria-hidden="true" />
                        </Link>{nation.rank !== null && <span className="text-muted-foreground">· {rankLabel(nation.rank)}</span>}</>}
                </div>
            </div>
            <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 pointer-coarse:[&_a]:min-h-9 @min-[36rem]/profile:col-span-1 @min-[36rem]/profile:col-start-2 @min-[36rem]/profile:row-start-1">
                <Button variant="ghost" size="sm" asChild><a href={nationUrl(nation.id)} target="_blank" rel="noreferrer">Open in P&amp;W <ExternalLink className="size-3.5" aria-hidden="true" /></a></Button>
                <ProfileCompareButton key={nation.id} origin={{kind: "nation", id: nation.id, name: nation.name}} named={signedIn} />
                {signedIn && <ContextualNationActionsButton id={nation.id} name={nation.name} allianceId={nation.allianceId ?? undefined}
                    position={nation.rank === null ? undefined : rankLabel(nation.rank)} showLabel contextActions={<BankAlertsButton subject={{ kind: "nation", id: nation.id }} />} />}
                {!signedIn && <Button variant="outline" size="sm" asChild>
                    <Link to={activityEntryPath("/login", nationPath(nation.id))}>Sign in for nation tools</Link>
                </Button>}
            </div>
            <Button variant="ghost" size="iconSm" disabled={fetching} onClick={refresh}
                title="Refresh nation" aria-label="Refresh nation" className="col-start-2 row-start-1 justify-self-end pointer-coarse:size-9 @min-[36rem]/profile:col-start-3"><RefreshCw className={`size-4 ${fetching ? "animate-spin" : ""}`} /></Button>
        </header>
        <div className="grid grid-cols-3 divide-x divide-border border-b">
            <div className="min-w-0 px-3 py-3 sm:px-5"><div className="text-xs text-muted-foreground">Nation score</div><div className="mt-0.5 text-lg font-semibold tabular-nums sm:text-xl">{format(nation.score)}</div></div>
            <div className="min-w-0 px-3 py-3 sm:px-5"><div className="text-xs text-muted-foreground">Cities</div><div className="mt-0.5 text-lg font-semibold tabular-nums sm:text-xl">{format(nation.cities)}</div>{signedIn && nation.cities !== null && nation.cities > 0 && <GrowthCostsButton nationId={nation.id} knownCityCount={nation.cities} variant="ghost" className="!px-0 text-primary" />}</div>
            <div className="min-w-0 px-3 py-3 sm:px-5">
                <div className="text-xs text-muted-foreground">Last active</div>
                <div className="mt-0.5 text-sm font-semibold tabular-nums sm:text-base">{nation.activityMinutes === null ? "Unknown" : `${activityLabel(nation.activityMinutes)} ago`}</div>
                {protection.length > 0 && <div className="text-xs text-amber-700 dark:text-amber-300 sm:text-sm">{protection.join(" · ")}</div>}
                {protection.length === 0 && (nation.beige === null || nation.vacationTurns === null) && <div className="text-xs text-muted-foreground">Protection unknown</div>}
            </div>
        </div>
        <div className="grid gap-4 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:px-5">
            <section aria-label="Military" className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                    <h2 className="text-sm font-semibold">Military units</h2>
                    {signedIn && <CommandLauncherButton commandPath={["nation", "revenue"]} initialValues={{ nations: `nation:${nation.id}` }} variant="ghost" size="sm">Revenue &amp; upkeep</CommandLauncherButton>}
                </div>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-sm">
                    {units.map(([unit, label, field]) => <div key={unit} className="contents">
                        <dt className="flex items-center gap-2 text-muted-foreground"><MilitaryUnitIcon unit={unit} />{label}</dt>
                        <dd className="text-right font-medium"><MilitaryQuantity value={nation[field]} /></dd>
                    </div>)}
                </dl>
            </section>
            <section aria-label="War slots" className="min-w-0 border-t pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
                <h2 className="mb-2 text-sm font-semibold">Active wars / slots</h2>
                <div className="space-y-3">
                    <SlotCount label="Offensive" used={nation.offensiveWars} cap={nation.offensiveCap} />
                    <SlotCount label="Defensive" used={nation.defensiveWars} cap={nation.defensiveCap} />
                </div>

            </section>
        </div>
        {nation.partial && <p role="status" className="border-t px-4 py-2 text-xs text-muted-foreground">Some information is unavailable.</p>}
    </article>;
}

function NationDetails({ id, own, signedIn }: { id: number; own: boolean; signedIn: boolean }) {
    const params = useMemo(() => nationTableArgs(id), [id]);
    const query = useQuery({ ...bulkQueryOptions(TABLE.endpoint, params, false), refetchOnWindowFocus: false });
    const refresh = useCallback(() => { void query.refetch(); }, [query.refetch]);
    const decoded = useMemo(() => {
        if (!query.data) return null;
        try { return { nation: decodeNation(query.data.data, id), failed: false }; }
        catch { return { nation: null, failed: true }; }
    }, [query.data, id]);
    if (query.isPending) return <p role="status" className="py-4 text-sm text-muted-foreground">Looking up nation #{id}…</p>;
    if (query.isError || decoded?.failed) return <div role="alert" className="space-y-2 py-4">
        <p>Could not load nation #{id}.</p>
        <Button variant="outline" size="sm" onClick={refresh}>Retry</Button>
        <Button variant="ghost" size="sm" asChild><a href={nationUrl(id)} target="_blank" rel="noreferrer">Open in P&amp;W <ExternalLink className="size-3.5" /></a></Button>
    </div>;
    if (!decoded?.nation) return <div className="space-y-2 py-4">
        <p>No nation found for #{id}.</p>
        <Button variant="ghost" size="sm" asChild><a href={nationUrl(id)} target="_blank" rel="noreferrer">Open in P&amp;W <ExternalLink className="size-3.5" /></a></Button>
    </div>;
    return <NationOverview nation={decoded.nation} own={own} signedIn={signedIn} fetching={query.isFetching} refresh={refresh} />;
}

export default function Nation() {
    const { nation } = useParams<{ nation: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { session, scopeVersion, scopePending, scopeUnavailable, refetchSession } = useSession();
    const id = parseNationId(nation);
    const own = session?.nation_valid ? parseNationId(String(session.nation)) : null;
    const canGoBack = location.state?.nationBack === true && location.key !== "default";
    if (scopeUnavailable) return <div className="p-4" role="alert">
        Could not verify your session. <Button variant="outline" size="sm" onClick={refetchSession}>Retry</Button>
    </div>;
    if (scopePending) return <p role="status" className="p-4 text-sm text-muted-foreground">Loading…</p>;
    return <div className="mx-auto max-w-3xl space-y-2 p-3 sm:p-4">
        <div className="flex items-center gap-2">
            {canGoBack ? <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>
                : id !== null && <Button variant="ghost" size="sm" asChild><Link to="/nation"><ArrowLeft className="size-4" /> Nation lookup</Link></Button>}
            {id === null && <h1 className="text-lg font-semibold">Nation lookup</h1>}
        </div>
        <NationLookup key={scopeVersion} selected={id} own={own} />
        {nation !== undefined && id === null && <p role="alert" className="text-sm text-destructive">Invalid nation ID.</p>}
        {id !== null && <NationDetails key={`${scopeVersion}:${id}`} id={id} own={id === own} signedIn={!!session} />}
    </div>;
}
