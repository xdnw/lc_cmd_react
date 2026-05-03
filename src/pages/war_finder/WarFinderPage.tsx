import React, { useState, useEffect, useCallback, useMemo, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import EndpointWrapper from "@/components/api/bulkwrapper";
import ArgInput from "@/components/cmd/ArgInput";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import type { CommandInitialValueAliases } from "@/components/cmd/commandInitialValues";
import {
    DefinedEndpointArgValues,
    EndpointArgValues,
    normalizeEndpointArgValues,
} from "@/components/api/endpointArgValues";
import { Button } from "@/components/ui/button.tsx";
import LazyIcon from "@/components/ui/LazyIcon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CommonEndpoint } from "@/lib/BulkQuery";
import { bulkQueryOptions } from "@/lib/queries";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { commafy, formatDuration, formatSi } from "@/utils/StringUtil.ts";
import { CM, getTypeBreakdown, type AnyCommandPath } from "@/utils/Command";
import { COMMANDS } from "@/lib/commands.ts";
import { WebTarget, WebTargets } from "@/lib/apitypes";
import { MILITARY_UNIT_EMOJI_BY_NAME } from "@/lib/militaryUnits";
import QueryComponent from "@/components/cmd/QueryComponent";
import { useSyncedState } from "@/utils/StateUtil";
import Color from "@/components/renderer/Color";
import { useSession } from "@/components/api/SessionContext";
import { cn } from "@/lib/utils";
import {
    applyWarFinderAllies,
    applyWarFinderSelector,
    isWarFinderAlliesPreset,
    isWarFinderSelectorPreset,
    normalizeWarFinderSelector,
    parseWarFinderSearchParamState,
    WAR_FINDER_ALLIES_PRESETS,
    WAR_FINDER_SELECTOR_PRESETS,
    writeWarFinderSearchParamState,
} from "@/pages/war_finder/warFinderState";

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
    renderOutput?: (output: TOutput) => ReactNode;
};

function buildWarFinderQueryArgs<TOutput>(
    option: WarFinderOption<TOutput>,
    nation: string,
    selector: string,
    allies: string | undefined,
): DefinedEndpointArgValues {
    const nationArgName = option.nationArgName ?? "nation";
    const selectorArgName = option.selectorArgName ?? "nations";
    const usesSelector = option.usesSelector ?? true;
    const selectorTemplate = usesSelector ? option.defaultValues[selectorArgName] : undefined;
    const selectedTargets = typeof selectorTemplate === "string"
        ? applyWarFinderSelector(selectorTemplate, selector)
        : selectorTemplate;
    const selectedTargetsWithAllies = typeof selectedTargets === "string" && typeof allies === "string"
        ? applyWarFinderAllies(selectedTargets, allies)
        : selectedTargets;

    return normalizeEndpointArgValues(option.endpoint, {
        ...option.defaultValues,
        ...(typeof selectedTargetsWithAllies === "string" ? { [selectorArgName]: selectedTargetsWithAllies } : {}),
        [nationArgName]: nation,
    });
}

function normalizeBasePath(basePath: string): string {
    return basePath.endsWith("/") ? basePath.slice(0, -1) : basePath;
}

function isPrimaryPointerPress(event: ReactMouseEvent<HTMLButtonElement>): boolean {
    return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

export default function WarFinderPage<TOutput = WebTargets>({ config }: { config: WarFinderPageConfig<TOutput> }) {
    const { nation: nationParam } = useParams<{ nation: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const { session } = useSession();
    const queryClient = useQueryClient();
    const optionKeys = useMemo(() => Object.keys(config.options), [config.options]);
    const defaultOptionKey = optionKeys[0] ?? "";
    const selectorBreakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
    const routeState = useMemo(() => parseWarFinderSearchParamState(searchParams), [searchParams]);
    const selectorDefault = config.selectorDefault.trim();
    const alliesDefault = config.alliesDefault?.trim();
    const [nation, setNation] = useSyncedState<string | undefined>(nationParam ?? routeState.nation ?? session?.nation_name);
    const [selector, setSelector] = useSyncedState<string>(routeState.selector ?? selectorDefault);
    const [allies, setAllies] = useSyncedState<string>(routeState.allies ?? alliesDefault ?? "");
    const [isNationPickerOpen, setIsNationPickerOpen] = useState(false);
    const [selectedOptionKey, setSelectedOptionKey] = useState(defaultOptionKey);

    const navigate = useNavigate();

    if (!defaultOptionKey) {
        throw new Error("WarFinderPage requires at least one option.");
    }

    useEffect(() => {
        if (selectedOptionKey in config.options) {
            return;
        }

        setSelectedOptionKey(defaultOptionKey);
    }, [config.options, defaultOptionKey, selectedOptionKey]);

    const selectedOption = config.options[selectedOptionKey] ?? config.options[defaultOptionKey];
    const selectedOptionUsesSelector = selectedOption ? (selectedOption.usesSelector ?? true) : true;
    const normalizedSelector = useMemo(
        () => normalizeWarFinderSelector(selector, selectorDefault),
        [selector, selectorDefault],
    );
    const normalizedAllies = useMemo(
        () => alliesDefault ? normalizeWarFinderSelector(allies, alliesDefault) : undefined,
        [allies, alliesDefault],
    );
    const buildSearchParams = useCallback((nextNation: string | undefined, nextSelector: string, nextAllies: string | undefined) => {
        return writeWarFinderSearchParamState(searchParams, {
            nation: nextNation,
            selector: nextSelector,
            allies: nextAllies,
        }, {
            selector: selectorDefault,
            allies: alliesDefault,
        });
    }, [alliesDefault, searchParams, selectorDefault]);
    const renderOutput = useMemo(() => {
        if (config.renderOutput) {
            return config.renderOutput;
        }

        return (output: TOutput) => <WarFinderOutput output={output as unknown as WebTargets} />;
    }, [config.renderOutput]);
    const finderQueryArgsByKey = useMemo(() => {
        if (!nation) {
            return null;
        }

        return Object.fromEntries(
            optionKeys.map((key) => [key, buildWarFinderQueryArgs(config.options[key], nation, normalizedSelector, normalizedAllies)])
        ) as Record<string, DefinedEndpointArgValues>;
    }, [config.options, nation, normalizedAllies, normalizedSelector, optionKeys]);

    useEffect(() => {
        if (!nation) {
            setIsNationPickerOpen(true);
        }
    }, [nation]);

    const updateNation = useCallback((newNation: string) => {
        setNation(newNation);
        setIsNationPickerOpen(false);
        const nextSearchParams = buildSearchParams(newNation, normalizedSelector, normalizedAllies);
        navigate({
            pathname: `${normalizeBasePath(config.basePath)}/${newNation}`,
            search: nextSearchParams.size > 0 ? `?${nextSearchParams.toString()}` : "",
        }, { preventScrollReset: true });
    }, [buildSearchParams, config.basePath, navigate, normalizedAllies, normalizedSelector, setNation]);

    const updateSelector = useCallback((_name: string, value: string) => {
        const nextSelector = value;
        const normalizedNextSelector = normalizeWarFinderSelector(value, selectorDefault);
        setSelector((currentSelector) => currentSelector !== nextSelector ? nextSelector : currentSelector);
        setSearchParams(buildSearchParams(nation, normalizedNextSelector, normalizedAllies), { replace: true, preventScrollReset: true });
    }, [buildSearchParams, nation, normalizedAllies, selectorDefault, setSearchParams, setSelector]);

    const updateAllies = useCallback((_name: string, value: string) => {
        if (!alliesDefault) {
            return;
        }

        const nextAllies = value;
        const normalizedNextAllies = normalizeWarFinderSelector(value, alliesDefault);
        setAllies((currentAllies) => currentAllies !== nextAllies ? nextAllies : currentAllies);
        setSearchParams(buildSearchParams(nation, normalizedSelector, normalizedNextAllies), { replace: true, preventScrollReset: true });
    }, [alliesDefault, buildSearchParams, nation, normalizedSelector, setAllies, setSearchParams]);

    const handleSelectorPresetChange = useCallback((value: (typeof WAR_FINDER_SELECTOR_PRESETS)[number]) => {
        updateSelector("selector", value);
    }, [updateSelector]);

    const handleAlliesPresetChange = useCallback((value: (typeof WAR_FINDER_ALLIES_PRESETS)[number]) => {
        updateAllies("allies", value);
    }, [updateAllies]);

    const handleSelectorPresetMouseDown = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
        if (isPrimaryPointerPress(event)) {
            event.preventDefault();
        }
    }, []);

    const handleSelectorPresetClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
        const preset = event.currentTarget.dataset.selectorPreset;
        if (!preset || !isWarFinderSelectorPreset(preset)) {
            return;
        }

        handleSelectorPresetChange(preset);
    }, [handleSelectorPresetChange]);

    const handleAlliesPresetClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
        const preset = event.currentTarget.dataset.alliesPreset;
        if (!preset || !isWarFinderAlliesPreset(preset)) {
            return;
        }

        handleAlliesPresetChange(preset);
    }, [handleAlliesPresetChange]);

    const openNationPicker = useCallback(() => {
        setIsNationPickerOpen(true);
    }, []);

    const closeNationPicker = useCallback(() => {
        setIsNationPickerOpen(false);
    }, []);

    const handleSelectedOptionChange = useCallback((value: string) => {
        if (value in config.options) {
            setSelectedOptionKey(value);
        }
    }, [config.options]);

    useEffect(() => {
        if (!finderQueryArgsByKey) {
            return;
        }

        void Promise.allSettled(
            optionKeys.map((key) => {
                const option = config.options[key];
                return queryClient.prefetchQuery(
                    bulkQueryOptions(option.endpoint.endpoint, finderQueryArgsByKey[key])
                );
            })
        );
    }, [config.options, finderQueryArgsByKey, optionKeys, queryClient]);

    return (
        <div className="mt-2 rounded-sm border border-light/10 bg-light/10 p-2">
            <div>
                <h1 className="text-2xl font-bold">{config.title}</h1>
            </div>

            <div className="mt-2 space-y-2">
                <div className={cn(
                    "rounded-sm border px-2 py-1 text-sm",
                    nation
                        ? "border-secondary bg-accent text-primary/90"
                        : "border-red-500/25 bg-accent text-red-500"
                )}>
                    {nation ? (
                        <div className="flex items-center justify-between gap-2">
                            <span>Nation: <span className="font-semibold">{nation}</span></span>
                            <Button variant="ghost" size="sm" onClick={openNationPicker}>
                                Change
                            </Button>
                        </div>
                    ) : (
                        <span>You must select a nation to use this tool, add one to the URL, or log in.</span>
                    )}
                </div>

                {(isNationPickerOpen || !nation) && (
                    <PickNation
                        pickedNation={nation}
                        updateNation={updateNation}
                        closeNationPicker={nation ? closeNationPicker : undefined}
                    />
                )}

                <div className="rounded-sm border border-light/10 bg-black/10 px-2 py-1.5">
                    <div className="flex flex-wrap items-start gap-2">
                        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Target selector presets">
                            {WAR_FINDER_SELECTOR_PRESETS.map((preset) => {
                                const isActive = normalizedSelector === preset;

                                return (
                                    <Button
                                        key={preset}
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        aria-pressed={isActive}
                                        data-selector-preset={preset}
                                        onMouseDown={handleSelectorPresetMouseDown}
                                        onClick={handleSelectorPresetClick}
                                        className={cn(
                                            "h-6 rounded-sm border px-2 font-mono text-[11px] before:rounded-[inherit]",
                                            isActive
                                                ? "border-primary/40 text-foreground before:bg-background"
                                                : "border-primary/20 text-primary/80 before:bg-black/10 hover:text-foreground hover:before:bg-background",
                                        )}
                                    >
                                        {preset}
                                    </Button>
                                );
                            })}
                        </div>
                        <div className="min-w-[16rem] flex-1">
                            <ArgInput
                                argName="selector"
                                breakdown={selectorBreakdown}
                                initialValue={selector}
                                setOutputValue={updateSelector}
                                displayMode="focus-pane"
                            />
                        </div>
                    </div>
                    {alliesDefault && (
                        <div className="mt-2 flex flex-wrap items-start gap-2">
                            <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Allies selector presets">
                                {WAR_FINDER_ALLIES_PRESETS.map((preset) => {
                                    const isActive = normalizedAllies === preset;

                                    return (
                                        <Button
                                            key={preset}
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            aria-pressed={isActive}
                                            data-allies-preset={preset}
                                            onMouseDown={handleSelectorPresetMouseDown}
                                            onClick={handleAlliesPresetClick}
                                            className={cn(
                                                "h-6 rounded-sm border px-2 font-mono text-[11px] before:rounded-[inherit]",
                                                isActive
                                                    ? "border-primary/40 text-foreground before:bg-background"
                                                    : "border-primary/20 text-primary/80 before:bg-black/10 hover:text-foreground hover:before:bg-background",
                                            )}
                                        >
                                            {preset}
                                        </Button>
                                    );
                                })}
                            </div>
                            <div className="min-w-[16rem] flex-1">
                                <ArgInput
                                    argName="allies"
                                    breakdown={selectorBreakdown}
                                    initialValue={allies}
                                    setOutputValue={updateAllies}
                                    displayMode="focus-pane"
                                />
                            </div>
                        </div>
                    )}
                </div>

                <section>
                    {nation && finderQueryArgsByKey && selectedOption ? (
                        <Tabs
                            value={selectedOptionKey}
                            onValueChange={handleSelectedOptionChange}
                            preloadStrategy="none"
                        >
                            <div className="flex flex-wrap items-center gap-1">
                                <TabsList className="h-auto flex-wrap justify-start gap-1 bg-transparent p-0">
                                    {optionKeys.map((key) => {
                                        const option = config.options[key];

                                        return (
                                            <TabsTrigger
                                                key={key}
                                                value={key}
                                                className="border border-primary/20 bg-black/10 text-primary/80 data-[state=active]:border-primary/40 data-[state=active]:bg-background data-[state=active]:text-foreground"
                                            >
                                                {option.label}
                                            </TabsTrigger>
                                        );
                                    })}
                                </TabsList>
                                <CommandLauncherButton
                                    commandPath={selectedOption.commandPath}
                                    initialValues={finderQueryArgsByKey[selectedOptionKey]}
                                    argAliases={selectedOption.commandArgAliases}
                                    variant="ghost"
                                    className="h-auto shrink-0 rounded-sm border border-primary/20 px-2 py-1 text-sm text-primary/80 before:bg-black/10 hover:text-foreground hover:before:bg-background"
                                    aria-label={`Open ${selectedOption.label} settings`}
                                    title={`Open ${selectedOption.label} settings`}
                                >
                                    <LazyIcon name="Settings" size={13} />
                                </CommandLauncherButton>
                            </div>

                            <div className="mt-2 rounded-sm border border-primary/15 bg-primary/5 px-2 py-1 text-sm text-primary/90">
                                {selectedOption.description}
                            </div>
                            {!selectedOptionUsesSelector && (
                                <div className="mt-2 rounded-sm border border-primary/15 bg-primary/5 px-2 py-1 text-sm text-primary/80">
                                    This option ignores selector filters.
                                </div>
                            )}

                            {optionKeys.map((key) => {
                                const option = config.options[key];

                                return (
                                    <TabsContent key={key} value={key} className="mt-2">
                                        <EndpointWrapper<TOutput, DefinedEndpointArgValues, DefinedEndpointArgValues>
                                            endpoint={option.endpoint}
                                            args={finderQueryArgsByKey[key]}
                                        >
                                            {({ data }) => renderOutput(data)}
                                        </EndpointWrapper>
                                    </TabsContent>
                                );
                            })}
                        </Tabs>
                    ) : (
                        <div className="rounded-sm border border-dashed border-light/20 px-2 py-1 text-sm text-muted-foreground">
                            {config.emptyStateMessage ?? "Select a nation first to enable finder searches."}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

export function PickNation({
    pickedNation,
    updateNation,
    closeNationPicker,
}: {
    pickedNation?: string;
    updateNation: (nation: string) => void;
    closeNationPicker?: () => void;
}) {
    const setOutputValue = useCallback((_name: string, value: string) => {
        updateNation(value);
    }, [updateNation]);

    return (
        <div className="rounded-sm border border-light/10 bg-black/10 p-2">
            <div className="mb-2 flex items-center justify-end">
                {closeNationPicker && (
                    <Button variant="ghost" size="sm" onClick={closeNationPicker}>
                        Cancel
                    </Button>
                )}
            </div>
            <QueryComponent
                element={"DBNation"}
                multi={false}
                argName={"nation"}
                initialValue={pickedNation ?? ""}
                setOutputValue={setOutputValue}
            />
        </div>
    );
}

const ranks: string[] = COMMANDS.options.Rank.options.map((option) => option === "REMOVE" ? "" : option);

export function WarFinderOutput({ output }: { output: WebTargets }) {
    const rows = [output.self, ...output.targets];
    const now = Date.now();

    return (
        <div className="rounded-sm border border-light/10 bg-black/10 p-2">
            <div className="overflow-x-auto">
                <table className="w-full min-w-225 table-auto text-sm">
                    <thead className="text-left">
                        <tr>
                            <th>Name</th>
                            <th>Alliance</th>
                            <th></th>
                            {output.include_strength && <th>Strength</th>}
                            <th>Loot</th>
                            <th>Rank</th>
                            <th>Active</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.SOLDIER}</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.TANK}</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.AIRCRAFT}</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.SHIP}</th>
                            <th>🔎</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.MISSILE}</th>
                            <th>{MILITARY_UNIT_EMOJI_BY_NAME.NUKE}</th>
                            <th>Score</th>
                            <th>Infra</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((target) => (
                            <WebTargetRow
                                key={target.id}
                                includeStrength={output.include_strength}
                                now={now}
                                self={output.self}
                                target={target}
                                classes={cn(
                                    "even:bg-black/10 dark:even:bg-white/5",
                                    target.id === output.self.id && "border border-2 border-blue-500/50 bg-blue-500/20"
                                )}
                            />
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export function WebTargetRow({
    includeStrength,
    self,
    target,
    classes,
    now,
}: {
    includeStrength: boolean;
    self: WebTarget;
    target: WebTarget;
    classes: string;
    now: number;
}) {
    const isSelf = target.id === self.id;
    const loot = !isSelf
        ? `$${target.expected !== 0 && target.expected !== target.actual ? `${formatSi(target.expected)}-` : ""}${formatSi(target.actual)}`
        : "";

    return (
        <tr className={classes}>
            <td className="border border-gray-500/25 p-1">
                {isSelf ? (
                    "Your Nation"
                ) : (
                    <a
                        className="text-blue-600 underline hover:text-blue-800"
                        href={`https://politicsandwar.com/nation/id=${target.id}`}
                        rel="noreferrer"
                        target="_blank"
                    >
                        {target.nation}
                    </a>
                )}
            </td>
            <td className="border border-gray-500/25 p-1">
                {isSelf ? "" : target.alliance_id === 0 ? "None" : (
                    <a
                        className="text-blue-600 underline hover:text-blue-800"
                        href={`https://politicsandwar.com/alliance/id=${target.alliance_id}`}
                        rel="noreferrer"
                        target="_blank"
                    >
                        {target.alliance}
                    </a>
                )}
            </td>
            <td className="border border-gray-500/25">
                <div className="flex items-center justify-center text-center">
                    <Color colorId={target.color_id} beigeTurns={target.beige_turns} />
                </div>
            </td>
            {includeStrength && <td className="border border-gray-500/25 p-1">{!isSelf ? `${formatSi(target.strength)}%` : ""}</td>}
            <td className="border border-gray-500/25 p-1">{loot}</td>
            <td className="border border-gray-500/25 p-1">{ranks[target.position] ?? ""}</td>
            <td className="border border-gray-500/25 p-1">{formatDuration(Math.round((now - target.active_ms) / 1000), 2)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.soldier)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.tank)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.aircraft)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.ship)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.spies)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.missile)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.nuke)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(target.score)}</td>
            <td className="border border-gray-500/25 p-1">{commafy(Math.round(target.avg_infra))}</td>
        </tr>
    );
}