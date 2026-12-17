import { useState, useMemo, useCallback, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import EndpointWrapper from "@/components/api/bulkwrapper";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import type { CommandInitialValueAliases } from "@/components/cmd/commandInitialValues";
import { type DefinedEndpointArgValues, type EndpointArgValues, normalizeEndpointArgValues } from "@/components/api/endpointArgValues";
import { Button } from "@/components/ui/button";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import type { CommonEndpoint } from "@/lib/BulkQuery";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { type AnyCommandPath } from "@/utils/Command";
import type { WebTargets } from "@/lib/apitypes";
import QueryComponent from "@/components/cmd/QueryComponent";
import { useSession } from "@/components/api/SessionContext";
import { applyWarFinderAllies, applyWarFinderSelector, normalizeWarFinderSelector, parseWarFinderSearchParamState, writeWarFinderSearchParamState } from "./warFinderState";
import FinderSearchFilters, { bountyTypeSummary } from "./FinderSearchFilters";
import WarFinderResults from "./WarFinderResults";

type WarFinderEndpoint<TOutput> = CommonEndpoint<TOutput, EndpointArgValues, EndpointArgValues>;

export type WarFinderOption<TOutput = WebTargets> = {
    endpoint: WarFinderEndpoint<TOutput>;
    commandPath: AnyCommandPath;
    commandArgAliases?: CommandInitialValueAliases;
    label: string;
    description: string;
    defaultValues: EndpointArgValues;
    nationArgName?: string;
    selectorArgName?: string;
    usesSelector?: boolean;
};

export type WarFinderPageConfig<TOutput = WebTargets> = {
    title: string;
    basePath: string;
    selectorDefault: string;
    alliesDefault?: string;
    emptyStateMessage?: string;
    options: Record<string, WarFinderOption<TOutput>>;
    renderOutput?: (output: TOutput, args: DefinedEndpointArgValues, endpoint: string) => ReactNode;
};


export function buildWarFinderQueryArgs<TOutput>(
    option: WarFinderOption<TOutput>, nation: string, selector: string,
    allies: string | undefined, overrides: EndpointArgValues = {},
): DefinedEndpointArgValues {
    const nationArgName = option.nationArgName ?? "nation";
    const selectorArgName = option.selectorArgName ?? "nations";
    const template = (option.usesSelector ?? true) ? option.defaultValues[selectorArgName] : undefined;
    const selected = typeof template === "string" ? applyWarFinderSelector(template, selector) : template;
    const targets = typeof selected === "string" && typeof allies === "string" ? applyWarFinderAllies(selected, allies) : selected;
    return normalizeEndpointArgValues(option.endpoint, {
        ...option.defaultValues, ...Object.fromEntries(Object.entries(overrides).filter(([name]) => name in option.endpoint.endpoint.args)),
        ...(typeof targets === "string" ? { [selectorArgName]: targets } : {}),
        [nationArgName]: nation,
    });
}
const activityLinks = [{ path: "/raid", label: "Raid targets" }, { path: "/war", label: "War targets" }, { path: "/damage", label: "Damage targets" }];
function scopeLabel(selector: string) {
    return selector === "*" ? "All nations" : selector === "~enemies" ? "Server enemies" : selector;
}

export default function WarFinderPage<TOutput = WebTargets>({ config, warEntry }: { config: WarFinderPageConfig<TOutput>; warEntry?: ReactNode }) {
    const { nation: nationParam } = useParams<{ nation: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const { session } = useSession();
    const navigate = useNavigate();
    const location = useLocation();
    const routeState = useMemo(() => parseWarFinderSearchParamState(searchParams), [searchParams]);
    const optionKeys = Object.keys(config.options);
    const presets = useMemo(() => Object.entries(config.options).map(([value, entry]) => ({ value, label: entry.label, title: entry.description })), [config.options]);
    const [selectedKey, setSelectedKey] = useState(optionKeys[0]);
    const selectedOptionKey = selectedKey in config.options ? selectedKey : optionKeys[0];
    const option = config.options[selectedOptionKey];
    const [pickerOpen, setPickerOpen] = useState(false);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [overridesByOption, setOverridesByOption] = useState<Record<string, EndpointArgValues>>({});
    const [revision, setRevision] = useState(0);

    const pinnedNation = nationParam ?? routeState.nation;
    const nation = pinnedNation ?? (session?.nation ? String(session.nation) : session?.nation_name);
    const initialActorLabel = !pinnedNation || pinnedNation === String(session?.nation) || pinnedNation === "nation:" + session?.nation || pinnedNation === session?.nation_name ? session?.nation_name ?? nation : nation;
    const [resolvedActor, setResolvedActor] = useState<{ request: string; name: string }>();
    const selector = normalizeWarFinderSelector(routeState.selector, config.selectorDefault);
    const allies = config.alliesDefault ? normalizeWarFinderSelector(routeState.allies, config.alliesDefault) : undefined;
    const overrides = overridesByOption[selectedOptionKey];
    const args = useMemo(() => nation && option ? buildWarFinderQueryArgs(option, nation, selector, allies, overrides) : undefined, [option, nation, selector, allies, overrides]);
    if (!option) throw new Error("WarFinderPage requires at least one option.");
    const searchKey = args ? option.endpoint.endpoint.name + JSON.stringify(args) : "";
    const textCommandUsesOwnNation = ["raid", "war", "damage", "treasure", "bounty"].includes(option.endpoint.endpoint.name);
    const usesSelector = option.usesSelector ?? true;
    const bountyScope = option.endpoint.endpoint.name === "bounty" ? bountyTypeSummary(args?.bountyTypes) : undefined;
    const edited = !!overrides && Object.entries(overrides).some(([name, value]) => value !== option.defaultValues[name]);
    const isStandalone = location.pathname === config.basePath || location.pathname.startsWith(config.basePath + "/");
    const showContextLinks = !isStandalone || !!pinnedNation;
    const bypassDnr = String(args?.ignore_dnr ?? args?.ignoreDNR).toLowerCase() === "true";
    const scoreOverride = args?.attackerScore ?? args?.warRange ?? (option.endpoint.endpoint.name === "intel" ? args?.score : undefined);
    const includesVm = Number(args?.vm_turns ?? 0) > 0;
    const requestedId = nation && /^(?:nation:)?\d+$/.test(nation) ? Number(nation.replace(/^nation:/, "")) : undefined;

    // Use the same response that drives comparison to name a numeric alternate
    // actor. This is only a display identity, never authority for actions.
    const actorRequest = String(session?.guild ?? "") + "|" + String(session?.nation ?? "") + "|" + String(nation ?? "");
    const actorLabel = resolvedActor?.request === actorRequest ? resolvedActor.name : initialActorLabel;
    const onSearchSuccess = useCallback(({data}: {data: TOutput}) => {
        const self = (data as { self?: { id: number; nation: string } }).self;
        if (!self || (requestedId !== undefined && self.id !== requestedId)) return;
        setResolvedActor(prior => prior?.request === actorRequest && prior.name === self.nation ? prior : {request: actorRequest, name: self.nation});
    }, [actorRequest, requestedId]);

    function searchState(nextNation: string | undefined, nextSelector: string, nextAllies?: string) {
        return writeWarFinderSearchParamState(searchParams, { nation: nextNation, selector: nextSelector, allies: nextAllies },
            { selector: config.selectorDefault, allies: config.alliesDefault });
    }
    function useOwnNation() {
        setPickerOpen(false);
        navigate({ pathname: config.basePath, search: "?" + searchState(undefined, selector, allies).toString() }, { preventScrollReset: true });
    }
    function updateNation(next: string) {
        if (!next) return;
        setPickerOpen(false);
        navigate({ pathname: config.basePath, search: "?" + searchState(next, selector, allies).toString() }, { preventScrollReset: true });
    }
    function applyFilters(nextScope: string, nextAllies: string | undefined, nextOverrides: EndpointArgValues) {
        setOverridesByOption(previous => ({ ...previous, [selectedOptionKey]: nextOverrides }));
        setSearchParams(searchState(pinnedNation, normalizeWarFinderSelector(nextScope, config.selectorDefault), config.alliesDefault ? normalizeWarFinderSelector(nextAllies, config.alliesDefault) : undefined), { replace: true, preventScrollReset: true });
        setRevision(value => value + 1);
        setFiltersOpen(false);
    }
    function activityHref(path: string) {
        const params = new URLSearchParams();
        if (pinnedNation) params.set("nation", pinnedNation);
        if (routeState.selector) params.set("selector", routeState.selector);
        return path + (params.size ? "?" + params.toString() : "");
    }
    return (
        <section className="@container/finder mt-1 min-w-0 space-y-1.5">
            <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <h1 className="text-base font-semibold tracking-tight">{config.title}</h1>
                {nation && <Button variant="ghost" size="sm" className="max-w-full min-w-0 [@media(pointer:coarse)]:min-h-8" onClick={() => setPickerOpen(value => !value)} aria-label="Change acting nation" aria-expanded={pickerOpen}><span className="text-muted-foreground">As</span><span className="max-w-32 truncate @min-[760px]/finder:max-w-48 text-foreground">{actorLabel}</span><ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" /></Button>}
            </header>
            {warEntry}
            {(pickerOpen || !nation) && <div className="space-y-1.5">
                <PickNation pickedNation={nation} updateNation={updateNation} closeNationPicker={nation ? () => setPickerOpen(false) : undefined} />
                {pinnedNation && session?.nation && <Button variant="outline" size="sm" onClick={useOwnNation}>Use my nation</Button>}
                {showContextLinks && activityLinks.some(link => link.path === config.basePath) && <nav className="flex flex-wrap gap-1 text-sm">
                    {activityLinks.filter(link => link.path !== config.basePath).map(link => <Link key={link.path} to={activityHref(link.path)} className="rounded-sm px-2 py-1 text-primary hover:bg-muted">{link.label}</Link>)}
                </nav>}
            </div>}
            {!args ? <p className="text-sm text-muted-foreground">{config.emptyStateMessage ?? "Select a nation to enable target searches."}</p> :
                <>
                    <div className="space-y-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                            <CompactSegmentedControl ariaLabel="Search presets" value={selectedOptionKey} options={presets} onChange={setSelectedKey}
                                className={optionKeys.length > 8 ? "hidden @min-[940px]/finder:inline-flex" : "hidden @min-[760px]/finder:inline-flex"} />
                            <select aria-label="Search preset" value={selectedOptionKey} onChange={e => setSelectedKey(e.target.value)} className={"h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm [@media(pointer:coarse)]:min-h-9 " + (optionKeys.length > 8 ? "@min-[940px]/finder:hidden" : "@min-[760px]/finder:hidden")}>{presets.map(preset => <option value={preset.value} key={preset.value}>{preset.label}</option>)}</select>
                            <Button variant={filtersOpen ? "secondary" : "outline"} size="sm" className="min-w-0 shrink-0 [@media(pointer:coarse)]:min-h-9" onClick={() => setFiltersOpen(value => !value)} aria-expanded={filtersOpen} aria-label={filtersOpen ? "Close filters" : "Refine search"} title={usesSelector ? scopeLabel(selector) : bountyScope ?? "Search filters"}>
                                <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden="true" />
                                <span>{filtersOpen ? "Close" : "Filters"}</span>{!filtersOpen && (usesSelector || bountyScope) && <span className="max-w-24 truncate text-muted-foreground @min-[760px]/finder:max-w-44">{usesSelector ? scopeLabel(selector) : bountyScope}</span>}
                                {!filtersOpen && edited && <span className="size-1.5 rounded-full bg-primary" aria-hidden="true"/>}
                            </Button>
                        </div>
                        {(bypassDnr || includesVm || scoreOverride) && <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {bypassDnr && <span className="font-medium text-amber-500">DNR ignored</span>}
                            {includesVm && <span className="font-medium text-amber-500">VM ≤ {String(args?.vm_turns)} turns</span>}
                            {scoreOverride && <span className="font-medium text-amber-500">Score override: {scoreOverride}</span>}
                        </div>}
                        <FinderSearchFilters
                            key={JSON.stringify([actorRequest, selectedOptionKey, selector, allies, revision])}
                            open={filtersOpen}
                            option={option} selector={selector} allies={allies} overrides={overrides ?? {}} apply={applyFilters}
                            renderCommand={(draftScope, draftAllies, draftOverrides) => <CommandLauncherButton
                                commandPath={option.commandPath}
                                initialValues={buildWarFinderQueryArgs(option, nation!, normalizeWarFinderSelector(draftScope, config.selectorDefault), config.alliesDefault ? normalizeWarFinderSelector(draftAllies, config.alliesDefault) : undefined, draftOverrides)}
                                argAliases={option.commandArgAliases} variant="ghost" size="sm"
                                aria-label={`Open ${option.label} settings`}
                            >{textCommandUsesOwnNation && pinnedNation && pinnedNation !== String(session?.nation) && pinnedNation !== "nation:" + session?.nation && pinnedNation !== session?.nation_name ? "Full command (my nation)" : "Full command"}</CommandLauncherButton>}
                        />
                    </div>
                    <div key={selectedOptionKey} className="min-w-0">
                        <EndpointWrapper<TOutput, DefinedEndpointArgValues, DefinedEndpointArgValues> endpoint={option.endpoint} args={args} handle_success={onSearchSuccess}>
                            {({ data, reload, isRefetching }) => requestedId && (data as unknown as WebTargets).self.id !== requestedId ? <p role="alert">Wrong acting nation returned. Select the nation again.</p> :
                                config.renderOutput ? <div key={searchKey}>{config.renderOutput(data, args, option.endpoint.endpoint.name)}</div> : <WarFinderResults key={searchKey} output={data as unknown as WebTargets} endpoint={option.endpoint.endpoint.name} args={args} ownNationId={session?.nation} hasGuild={!!session?.guild} reload={reload} isRefetching={isRefetching} />}
                        </EndpointWrapper>
                    </div>
                </>}
        </section>
    );
}
export function PickNation({ pickedNation, updateNation, closeNationPicker }: {
    pickedNation?: string; updateNation: (nation: string) => void; closeNationPicker?: () => void;
}) {
    return <div className="space-y-1 rounded-md border border-border p-2">
        <div className="flex items-center justify-between"><span className="text-sm font-medium">Choose acting nation</span>{closeNationPicker && <Button variant="ghost" size="sm" onClick={closeNationPicker}>Cancel</Button>}</div>
        <QueryComponent element="DBNation" multi={false} argName="nation" initialValue={pickedNation ?? ""} setOutputValue={(_name, value) => updateNation(value)} />
    </div>;
}
