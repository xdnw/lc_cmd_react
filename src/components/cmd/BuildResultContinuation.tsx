import { createContext, lazy, Suspense, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink, Pencil } from "lucide-react";
import { Button } from "../ui/button";
import { BlockCopyButton } from "../ui/block-copy-button";
import MarkupRenderer from "../ui/MarkupRenderer";
import { ResourceBreakdownPanel } from "../ui/ResourceBreakdownPanel";
import { formatResourceMapText, parseResourceMap } from "../ui/resourceMap";
import CityBuildInput from "./CityBuildInput";
import BuildRevenueComparison, { BuildRevenueCache } from "./BuildRevenueComparison";
import type { AnyCommandPath } from "@/utils/Command";
import CommandActionButton from "./CommandActionButton";
import {
    CITY_BUILD_GROUPS, cityBuildImprovementCount, exportCityBuildJson, groupedImprovementJson, parseCityBuildInput,
    type CityBuildModifier,
} from "./cityBuildInputUtils";
import { buildOriginalMatches, formatBuildCityRange, matchingBuildSource, returnedBuildCategories, returnedBuildNation, returnedCityBuilds, sameBuildCounts, type BuildResultCommand, type BuildSource, type ReturnedCityBuild } from "./cityBuildResults";
import { RenderResponse, type CommandActionResult } from "./useCommandExecution";
import { useDialog } from "../layout/DialogContext";
import { usePermission } from "@/utils/PermUtil";
import "./buildContinuation.css";

const CommandDialogForm = lazy(() => import("./CommandDialogForm"));
const BuildPolicy = lazy(() => import("./BuildPolicy"));
const BuildSourceContext = createContext<BuildSource | undefined>(undefined);
type FollowOn = { title: string; commandPath: AnyCommandPath; initialValues: Record<string, string>; source?: BuildSource; policyBuild?: string };
type OpenFollowOn = (action: FollowOn) => void;
type BuildDraft = { draft?: string; city?: string };
type SavedChoice = { id: string; label: string; command: "build assign" | "city optimalbuild"; build: ReturnedCityBuild; draft?: string; arguments: Record<string, string>; result: CommandActionResult };
const KeepBuildContext = createContext<((choice: SavedChoice) => void) | undefined>(undefined);
const ConversionQuoteContext = createContext<Map<string, ReturnedCityBuild> | undefined>(undefined);
const ReturnToBuildContext = createContext<{ action: FollowOn; back: () => void } | undefined>(undefined);

function conversionKey(nation: string | undefined, json: string) {
    const parsed = parseCityBuildInput(json);
    return nation && !parsed.error && !parsed.cityId && parsed.modifiers.length ?
        JSON.stringify([nation, exportCityBuildJson(parsed.modifiers)]) : undefined;
}

function matchesConversionTarget(build: ReturnedCityBuild, submitted: string) {
    const values = (json: string) => new Map(parseCityBuildInput(json).modifiers.map(({ key, value }) => [key, Number(value)]));
    const a = values(build.json), b = values(submitted);
    return sameBuildCounts(build.json, submitted) && a.get("infra_needed") === b.get("infra_needed") &&
        (!b.has("land") || a.get("land") === b.get("land"));
}

function BuildAction({ title, commandPath, initialValues, onOpen, children, className = "" }: FollowOn & {
    onOpen: OpenFollowOn; children: ReactNode; className?: string;
}) {
    return <Button type="button" size="sm" variant="outline" className={`max-sm:min-h-8 ${className}`}
        onClick={() => onOpen({ title, commandPath, initialValues })}>{children}</Button>;
}


function BuildCounts({ modifiers, comparison }: { modifiers: CityBuildModifier[]; comparison?: BuildSource }) {
    const values = new Map(modifiers.map(({ key, value }) => [key, Number(value)]));
    const previous = new Map(comparison ? parseCityBuildInput(comparison.json).modifiers.map(({ key, value }) => [key, Number(value)]) : []);
    const changed = (key: string) => comparison && (previous.get(key) ?? 0) !== (values.get(key) ?? 0);
    return <div className="build-counts" aria-label={comparison ? "Current and target improvements" : "Current improvements"}>
        {CITY_BUILD_GROUPS.map(group => {
            const used = group.fields.filter(([key]) => (values.get(key) ?? 0) > 0 || changed(key));
            const count = used.reduce((sum, [key]) => sum + (values.get(key) ?? 0), 0);
            
            return <section key={group.label} className="min-w-0 border-t border-border/70 pt-1">
                <div className={comparison ? "text-xs font-medium" : "flex justify-between text-xs font-medium"} data-count-row={comparison ? "" : undefined}>
                    <h4>{group.label}</h4>
                    {comparison ? <><span className="text-right text-[10px] font-normal text-muted-foreground">Current</span><span className="text-right text-[10px] font-normal text-muted-foreground">Target</span></> :
                        <span className="text-right tabular-nums">{count}</span>}
                </div>
                {used.map(([key, label]) => <div key={key} data-count-row={comparison ? "" : undefined} className={comparison ? "text-xs py-0.5" : "flex items-center justify-between gap-2 text-xs py-0.5"}>
                    <span>{label}</span>
                    {comparison && <span className="text-right font-normal text-muted-foreground tabular-nums">{previous.get(key) ?? 0}</span>}
                    <span className={`text-right font-medium tabular-nums ${changed(key) ? (values.get(key) ?? 0) > (previous.get(key) ?? 0) ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400" : ""}`}>
                        {values.get(key) ?? 0}
                    </span>
                </div>)}
                {!used.length && <div className="text-xs text-muted-foreground">None</div>}
            </section>;
        })}
    </div>;
}

function AllianceBuilds({ nation, onOpen, result, setResult }: { nation: string; onOpen: OpenFollowOn; result?: CommandActionResult; setResult: (result: CommandActionResult) => void }) {
    const categories = result ? returnedBuildCategories(result.messages) : [];
    return <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
            <CommandActionButton command={["build", "listall"]} args={{}} label="Alliance builds"
                showResultDialog={false} presentResult={setResult} />
            <BuildAction title="Alliance recommendation" commandPath={["build", "assign"]}
                initialValues={{ nation }} onOpen={onOpen}>Enter category</BuildAction>
        </div>
        {result && result.status !== "error" && result.status !== "unknown" && <div className="flex flex-wrap gap-1">
            {categories.map(category => <BuildAction key={category.name} title={`Recommended build · ${category.name}`}
                commandPath={["build", "assign"]} initialValues={{ nation, category: category.name }} onOpen={onOpen}
                className="h-auto min-h-7 max-w-full whitespace-normal py-1">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-left">
                    <span className="break-all">{category.name}</span>
                    {category.ranges.length > 0 && <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {category.ranges.map(formatBuildCityRange).join(", ")}
                    </span>}
                </span>
            </BuildAction>)}
            {!categories.length && <div className="text-xs">
                {result.messages.map((message, i) => typeof message.content === "string" ?
                    <MarkupRenderer key={i} content={message.content} /> : null)}
            </div>}
        </div>}
    </div>;
}

function SelectedBuild({ build, nation, command, targetLabel, source, optimizerCityId, onOpen, saved, onChange, editing, setEditing, onKeep, onKeepLabel = "Keep for comparison" }: {
    build: ReturnedCityBuild; nation?: string; command: BuildResultCommand; targetLabel: string;
    source?: BuildSource; optimizerCityId?: string; onOpen: OpenFollowOn;
    saved?: BuildDraft; onChange: (change: BuildDraft) => void;
    editing: boolean; setEditing: (value: boolean) => void;
    onKeep?: (draft: string) => void; onKeepLabel?: string;
}) {
    const policyAdd = usePermission(["build", "add"]);
    const policyDelete = usePermission(["build", "delete"]);
    const canManage = policyAdd.permission?.success === true || policyDelete.permission?.success === true;
    const current = command === "build get";
    const assignment = command === "build assign";
    const baseJson = useMemo(() => current ? groupedImprovementJson(build.json) : build.json, [build.json, current]);
    const original = useMemo(() => parseCityBuildInput(baseJson), [baseJson]);
    const draft = saved?.draft ?? baseJson;
    const setDraft = (value: string) => onChange({ draft: value });
    const selectedCity = current ? saved?.city ?? build.cityIds[0] ?? "" : optimizerCityId ?? source?.cityId ?? "";
    const parsed = useMemo(() => parseCityBuildInput(draft), [draft]);
    const valid = !parsed.error && !parsed.cityId && parsed.modifiers.length > 0;
    const changed = valid && exportCityBuildJson(parsed.modifiers) !== exportCityBuildJson(original.modifiers);
    const json = valid ? changed ? exportCityBuildJson(parsed.modifiers) : baseJson : "";
    const total = cityBuildImprovementCount(parsed.modifiers);
    const cityUrl = selectedCity ? `city/id=${selectedCity}` : "";
    const revenueInput = current && !changed && cityUrl ? cityUrl : json;
    const comparison = !current || changed ? source : undefined;
    const countLabel = `${total} improvements`;
    const conversionCache = useContext(ConversionQuoteContext);
    const quoteKey = valid ? conversionKey(nation, json) : undefined;
    const costQuote = assignment && !changed ? build : quoteKey ? conversionCache?.get(quoteKey) : undefined;
    const resourceCopy = costQuote?.importUrl && costQuote.conversionResources ? formatResourceMapText(costQuote.conversionResources) : undefined;
    const resources = resourceCopy && resourceCopy !== "—" ? parseResourceMap(resourceCopy) : undefined;
    const instructions = resources ? costQuote?.instructions?.replace(/^Ensure you have the following resources:\s*\n```[^\r\n`]+```\s*/m, "").trim() : costQuote?.instructions;

    const toolbar = <>
        {onKeep && valid && (onKeepLabel !== "Keep conversion quote" || !changed) && <Button type="button" size="sm" onClick={() => onKeep(draft)}>{onKeepLabel}</Button>}
        {valid && <BlockCopyButton aria-label="Copy selected build JSON" getText={() => json} className="h-6 w-6 [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8" />}
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(!editing)}>
            {!editing && <Pencil className="size-3.5" />} {editing ? "Done" : "Edit build"}
        </Button>
        {changed && <Button size="sm" variant="ghost" type="button" onClick={() => setDraft(baseJson)}>Reset</Button>}
    </>;
    return <div className="space-y-2" data-command-continuation-active={editing ? "" : undefined}>
        <div className={editing && current ? "hidden" : "flex flex-wrap items-center justify-between gap-2"}>
            <div className="flex flex-wrap items-center gap-2">
                {!current && <span className="text-sm font-semibold">{targetLabel}</span>}
                {!editing && <span className="text-xs text-muted-foreground tabular-nums">{countLabel} · {total * 50} minimum infra</span>}
                {!changed && build.dailyEstimate && <span className="text-sm font-semibold tabular-nums">{build.dailyEstimate} optimizer est.</span>}
            </div>
            {!editing && <div className="flex flex-wrap items-center gap-1">{toolbar}</div>}
        </div>
        {valid && <div className="flex flex-wrap items-center gap-1.5">
            {canManage && <Button type="button" size="sm" variant="outline" onClick={() => onOpen({ title: "Build policy", commandPath: ["build", "listall"], initialValues: {}, policyBuild: json })}>Build policy</Button>}
            {nation && revenueInput && <BuildAction title={changed || !current ? "Estimate build revenue" : "City revenue"}
                commandPath={["city", "revenue"]} initialValues={{ city: revenueInput, nation }}
                onOpen={onOpen}>{changed || !current ? "Estimate revenue" : "City revenue"}</BuildAction>}
            <BuildAction title="Improvement construction cost" commandPath={["building", "cost"]}
                initialValues={{ build: json }} onOpen={onOpen}>Cost from empty</BuildAction>
            
            {nation && (!assignment || changed || costQuote) && <BuildAction title="Convert all nation cities" commandPath={["build", "assign"]}
                initialValues={{ nation, category: json }} onOpen={onOpen}>{costQuote ? "Refresh conversion" : "Conversion cost · all cities"}</BuildAction>}
            {costQuote?.importUrl && <a className="inline-flex h-8 items-center gap-1 px-1 text-xs text-primary hover:underline"
                href={costQuote.importUrl} target="_blank" rel="noreferrer">
                {costQuote.importUrl.includes("/bulk-import/") ? "Bulk import in P&W" : "Import in P&W"} <ExternalLink className="size-3" />
            </a>}
            {costQuote?.importUrl && selectedCity && !costQuote.importUrl.endsWith(`/id=${selectedCity}`) && <a className="inline-flex h-8 items-center gap-1 px-1 text-xs text-primary hover:underline"
                href={`https://politicsandwar.com/city/improvements/import/id=${selectedCity}`} target="_blank" rel="noreferrer">Import selected city <ExternalLink className="size-3" /></a>}
            {!costQuote?.importUrl && selectedCity && <a className="inline-flex h-8 items-center gap-1 px-1 text-xs text-primary hover:underline"
                href={`https://politicsandwar.com/city/improvements/import/id=${selectedCity}`} target="_blank" rel="noreferrer">
                Import in P&W <ExternalLink className="size-3" />
            </a>}
        </div>}
        {resources && <section className="border-t border-border/60 pt-2">
            <div className="flex items-center gap-1.5">
                <h4 className="text-xs font-semibold">Conversion resources · all cities</h4>
                <BlockCopyButton aria-label="Copy conversion resources" getText={() => resourceCopy!} className="h-6 w-6 [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8" />
            </div>
            <ResourceBreakdownPanel title="Conversion resources" layout="strip" compact showEntryCount={false}
                entries={Object.entries(resources).map(([key, value]) => ({ key, label: key[0].toUpperCase() + key.slice(1), value }))} />
        </section>}
        {!editing && valid && comparison?.nation && <BuildRevenueComparison key={JSON.stringify([comparison.cityId, comparison.nation, comparison.json, json])}
            source={comparison} target={json} targetLabel="Target" />}
        {editing ? <CityBuildInput argName="build" initialValue={draft} setOutputValue={(_name, value) => setDraft(value)} displayMode="focus-pane" allowCityReference={false} comparison={source?.json} toolbar={toolbar} />
            : valid ? <>
                {comparison && <div className="flex items-baseline gap-2 text-xs tabular-nums">
                    <span className="text-muted-foreground">Current #{comparison.cityId}</span>
                    <strong>{cityBuildImprovementCount(parseCityBuildInput(comparison.json).modifiers)} improvements</strong>
                    <span className="text-muted-foreground">→</span>
                    <strong>{total} target</strong>
                </div>}
                <BuildCounts modifiers={parsed.modifiers} comparison={comparison} />
            </> : <p className="text-xs text-destructive">Import a full build to continue.</p>}
        {!changed && build.metrics?.length ? <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-3 gap-y-1 border-t border-border/60 pt-2 text-xs">
            {build.metrics.map(({ label, value }) => <div key={label} className="flex justify-between gap-1">
                <dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd>
            </div>)}
        </dl> : null}
        {instructions && <div className="border-t border-border/60 pt-2 text-xs">
            <MarkupRenderer content={instructions} />
        </div>}

    </div>;
}

/** Narrow result adapter. Preserve the original message, and fall back to it
 * for unknown shapes rather than guessing the build or affected cities. */
export default function BuildResultContinuation({ command, result, nation, category, buildArgument, submittedArguments, children }: {
    command: BuildResultCommand;
    result: CommandActionResult;
    nation?: string;
    category?: string;
    buildArgument?: string;
    submittedArguments?: Record<string, string | string[]>;
    children: ReactNode;
}) {
    const { showDialog } = useDialog();
    const parentSource = useContext(BuildSourceContext);
    const parentKeep = useContext(KeepBuildContext);
    const builds = useMemo(() => returnedCityBuilds(result.messages, command), [result.messages, command]);
    const [index, setIndex] = useState(0);
    const [drafts, setDrafts] = useState<Record<number, BuildDraft>>({});
    const [choices, setChoices] = useState<Record<string, SavedChoice[]>>({});
    const inheritedRevenue = useContext(BuildRevenueCache);
    const inheritedConversion = useContext(ConversionQuoteContext);
    const immediateParent = useContext(ReturnToBuildContext);
    const [conversionCache] = useState(() => inheritedConversion ?? new Map<string, ReturnedCityBuild>());
    const [revenueCache] = useState(() => inheritedRevenue ?? new Map());
    const [choiceByCity, setChoiceByCity] = useState<Record<string, string>>({});
    const [followOn, setFollowOn] = useState<FollowOn>();
    const [policyPending, setPolicyPending] = useState(false);
    const [allianceBuildList, setAllianceBuildList] = useState<CommandActionResult>();
    const [showInputs, setShowInputs] = useState(false);
    const [editing, setEditing] = useState(false);
    const origin = useRef<HTMLElement | null>(null);
    const selected = builds[Math.min(index, builds.length - 1)];
    const sourceCity = selected && (drafts[index]?.city ?? selected.cityIds[0]);
    const source = command === "build get" && selected && sourceCity ?
        { cityId: sourceCity, nation, nationLabel: returnedBuildNation(result.messages), json: selected.json } : matchingBuildSource(parentSource, command, nation, buildArgument);
    const optimizerInput = command === "city optimalbuild" ? parseCityBuildInput(buildArgument) : undefined;
    const optimizerCityId = optimizerInput && !optimizerInput.error ? optimizerInput.cityId || undefined : undefined;
    const nationArg = nation || source?.nation;
    const nationLabel = source?.nationLabel || (nationArg && (/^\d+$/.test(nationArg) ? `Nation #${nationArg}` : nationArg));
    const current = command === "build get";
    const cityChoices = current && sourceCity ? choices[sourceCity] ?? [] : [];
    const activeChoice = sourceCity ? cityChoices.find(choice => choice.id === choiceByCity[sourceCity]) : undefined;
    const targetLabel = command === "city optimalbuild" ? "Optimizer candidate" : category?.trim().startsWith("{") ? "Target build" : "Recommended build";
    const choiceLabel = command === "build assign" && category && !category.trim().startsWith("{") ? `Recommended · ${category}` : targetLabel;
    const open: OpenFollowOn = action => {
        origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setFollowOn({ ...action, source });
    };
    const back = () => {
        setFollowOn(undefined);
        requestAnimationFrame(() => origin.current?.focus());
    };
    const keep = (choice: SavedChoice) => {
        if (!sourceCity) return;
        setChoices(previous => ({ ...previous, [sourceCity]: [...(previous[sourceCity] ?? []).filter(value => value.id !== choice.id), choice] }));
        setChoiceByCity(previous => ({ ...previous, [sourceCity]: choice.id }));
        setEditing(false);
        back();
    };
    const changeChoice = (id: string) => {
        if (!sourceCity) return;
        setChoiceByCity(previous => ({ ...previous, [sourceCity]: id }));
        setEditing(false);
    };
    if (!selected) return <>{children}</>;
    const originalResult = activeChoice ? <RenderResponse jsonArr={activeChoice.result.messages} result={activeChoice.result} showDialog={showDialog} commandsDisabled /> : children;
    const originalMatches = buildOriginalMatches(activeChoice?.result.messages ?? result.messages, activeChoice?.command ?? command, activeChoice ? [activeChoice.build] : builds);
    const canKeep = command !== "build get" && source && parentKeep ? parentKeep : undefined;
    const quoteKey = command === "build assign" && source && category?.startsWith("{") && immediateParent &&
        conversionKey(nation, category) === conversionKey(immediateParent.action.initialValues.nation, immediateParent.action.initialValues.category ?? "") &&
        matchesConversionTarget(selected, category) ? conversionKey(nation, category) : undefined;
    return <BuildRevenueCache.Provider value={revenueCache}><ConversionQuoteContext.Provider value={conversionCache}><div className="space-y-3" data-build-workspace data-command-continuation-active={!showInputs ? "" : undefined}>
        <div className={followOn ? "hidden" : "space-y-3"}>
            <div className="flex items-center justify-between gap-1.5">
                <span className="min-w-0 text-sm font-medium truncate">
                    {nationLabel && nationArg && /^\d+$/.test(nationArg) ?
                        <a href={`https://politicsandwar.com/nation/id=${nationArg}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{nationLabel}</a>
                        : nationLabel || (optimizerCityId && `City #${optimizerCityId}`)}
                </span>
                {!editing && <Button type="button" size="sm" variant="ghost" aria-expanded={showInputs}
                    onClick={() => setShowInputs(value => !value)}>{showInputs ? "Hide inputs" : "Change inputs"}</Button>}
            </div>
            {current && <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5" aria-label="Current city builds">
                    {builds.map((build, i) => {
                        const parsed = parseCityBuildInput(build.json);
                        return <Button key={i} type="button" size="sm" variant={i === index ? "default" : "outline"}
                            className="max-sm:min-h-8" aria-pressed={i === index} onClick={() => { setIndex(i); setEditing(false); }}>
                            {build.cityIds.length} {build.cityIds.length === 1 ? "city" : "cities"} · {cityBuildImprovementCount(parsed.modifiers)} imp.
                            <span className="text-[10px]">#{build.cityIds[0]}</span>
                        </Button>;
                    })}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2">
                    <label className="flex items-center gap-1 text-xs font-medium">
                        City
                        <select aria-label="City" className="max-w-40 rounded-md border bg-background px-2 py-1 text-sm" value={sourceCity}
                            onChange={event => { setDrafts(previous => ({ ...previous, [index]: { ...previous[index], city: event.target.value } })); setEditing(false); }}>
                            {selected.cityIds.map(id => <option value={id} key={id}>#{id}</option>)}
                        </select>
                    </label>
                    {sourceCity && <a className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        href={`https://politicsandwar.com/city/id=${sourceCity}`} target="_blank" rel="noreferrer">Open city <ExternalLink className="size-3" /></a>}
                    <div className="grow" />
                    {nation && <AllianceBuilds nation={nation} onOpen={open} result={allianceBuildList} setResult={setAllianceBuildList} />}
                    {sourceCity && <BuildAction title="Optimize city build" commandPath={["city", "optimalbuild"]}
                        initialValues={{ build: `city/id=${sourceCity}` }} onOpen={open}>Optimize city</BuildAction>}
                    {activeChoice && <BuildAction title={activeChoice.command === "city optimalbuild" ? "Revise optimization" : "Revise recommendation"}
                        commandPath={activeChoice.command.split(" ") as AnyCommandPath} initialValues={activeChoice.arguments}
                        onOpen={open}>Revise {activeChoice.command === "city optimalbuild" ? "optimization" : "recommendation"}</BuildAction>}
                </div>
                {cityChoices.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Build choices">
                    <Button type="button" size="sm" variant={!activeChoice ? "default" : "outline"} aria-pressed={!activeChoice} onClick={() => changeChoice("")}>Current / draft</Button>
                    {cityChoices.map(choice => <Button key={choice.id} type="button" size="sm" variant={activeChoice === choice ? "default" : "outline"}
                        aria-pressed={activeChoice === choice} onClick={() => changeChoice(choice.id)}>{choice.label}</Button>)}
                </div>}
            </div>}
            <SelectedBuild key={JSON.stringify([index, sourceCity, activeChoice?.id])}
                build={activeChoice?.build ?? selected} nation={command === "city optimalbuild" ? source?.nation : nation}
                command={activeChoice?.command ?? command} targetLabel={activeChoice?.label ?? targetLabel}
                source={source} optimizerCityId={current && activeChoice ? sourceCity : optimizerCityId} onOpen={open}
                editing={editing} setEditing={setEditing}
                saved={activeChoice ? { draft: activeChoice.draft } : drafts[index]}
                onChange={change => {
                    if (activeChoice && sourceCity) {
                        setChoices(previous => ({ ...previous, [sourceCity]: previous[sourceCity].map(choice => choice.id === activeChoice.id ? { ...choice, draft: change.draft } : choice) }));
                    } else setDrafts(previous => ({ ...previous, [index]: { ...previous[index], ...change } }));
                }}
                onKeepLabel={quoteKey ? "Keep conversion quote" : undefined}
                onKeep={quoteKey && immediateParent ? () => { conversionCache.set(quoteKey, selected); immediateParent.back(); } : canKeep && command !== "build get" ? draft => canKeep({ id: choiceLabel, label: choiceLabel, command, build: selected, draft, result, arguments: Object.fromEntries(Object.entries(submittedArguments ?? {}).map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : value])) }) : undefined} />
            {originalMatches ? <details className="border-t border-border/60 pt-1">
                <summary className="cursor-pointer text-xs text-muted-foreground">Original result</summary>
                <div className="mt-2">{originalResult}</div>
            </details> : originalResult}
        </div>
        {followOn && <section aria-label={followOn.title === "Build policy" ? "Alliance build policy" : followOn.title} data-command-continuation-active className="min-w-0 space-y-2">
            <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                <Button type="button" size="sm" variant="ghost" onClick={back} disabled={policyPending}><ArrowLeft className="size-4" /> Back to build</Button>
                {followOn.title !== "Build policy" && <h3 className="text-sm font-semibold">{followOn.title}</h3>}
                {followOn.source && followOn.title !== "Build policy" && <span className="text-xs text-muted-foreground">#{followOn.source.cityId}</span>}
            </div>
            <Suspense fallback={<p className="text-xs text-muted-foreground">Loading…</p>}>
                <BuildSourceContext.Provider value={followOn.source}>
                    <KeepBuildContext.Provider value={current ? keep : parentKeep}>
                        <ReturnToBuildContext.Provider value={{ action: followOn, back }}>
                        {followOn.commandPath.join(" ") === "build listall" ? <BuildPolicy initialBuild={followOn.policyBuild} nation={nationArg} onPendingChange={setPolicyPending} onListChanged={setAllianceBuildList} /> : <CommandDialogForm key={JSON.stringify(followOn)} commandPath={followOn.commandPath}
                            initialValues={followOn.initialValues} showCommandTitle={false} autoFocusFirstField={true}
                            actionsLayout="flow" onRequestBack={back} />}
                    </ReturnToBuildContext.Provider>
                    </KeepBuildContext.Provider>
                </BuildSourceContext.Provider>
            </Suspense>
        </section>}
    </div></ConversionQuoteContext.Provider></BuildRevenueCache.Provider>;
}
