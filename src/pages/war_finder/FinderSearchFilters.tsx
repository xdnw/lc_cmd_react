import { useState, useMemo, type FormEvent, type ReactNode } from "react";
import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { COMMANDS } from "@/lib/commands";
import { CM, getTypeBreakdown } from "@/utils/Command";
import type { EndpointArgValues } from "@/components/api/endpointArgValues";
import type { WarFinderOption } from "./WarFinderPage";
import { WAR_FINDER_ALLIES_PRESETS, WAR_FINDER_SELECTOR_PRESETS } from "./warFinderState";

const labels: Record<string, string> = {
    num_results: "Results", numResults: "Results", time_inactive: "Minimum inactivity", min_loot: "Minimum loot value",
    weak_ground: "Require weak ground", vm_turns: "Maximum vacation turns", beige_turns: "Beige turns cutoff",
    ignore_dnr: "Ignore DNR policy", includeAllies: "Count treaty allies as potential counters", ignoreODP: "Exclude ODP partners from counters",
    maxRelativeTargetStrength: "Max target strength (%)",
    maxRelativeCounterStrength: "Max counter threat (%)",
    attackerScore: "Override acting score", includeInactives: "Include inactive nations", includeApplicants: "Include applicants",
    includeApps: "Include applicants", onlyPriority: "Priority targets only", onlyWeak: "Weak targets only",
    onlyEasy: "Easy targets only", onlyLessCities: "Fewer cities only", includeStrong: "Include strong enemies",
    filterWeak: "Require weak enemies", noNavy: "At most 2 ships", targetMeanInfra: "Average infrastructure",
    targetCityMax: "Largest city's infrastructure", targetBeigeMax: "Estimated beige damage",
    includeBeige: "Include beige nations", relativeNavalStrength: "Relative naval strength (ratio)", warRange: "Override acting score",
    operations: "Operations", requiredSuccess: "Minimum success (%)", prioritizeKills: "Rank gross damage (before costs)",
    ignoreDNR: "Ignore DNR policy", onlyWeaker: "Weaker targets only", bountyTypes: "Bounty types", dnrTopX: "DNR top alliances", score: "Override acting score",
};

const bountyTypeLabels: Record<string, string> = { RAID: "Raid", ORD: "Ordinary", ATT: "Attrition", NUCLEAR: "Nuclear" };
const bountyTypes = COMMANDS.options.WarType.options;
export function bountyTypeSummary(value: string | string[] | undefined) {
    const selected = Array.isArray(value) ? value : value?.split(",") ?? [];
    const types = bountyTypes.filter(type => selected.includes(type));
    return !types.length || types.length === bountyTypes.length ? "All types" : types.map(type => bountyTypeLabels[type] ?? type).join(", ");
}

const targetScopePresets = WAR_FINDER_SELECTOR_PRESETS.map(value => ({
    value, label: value === "*" ? "All nations" : "Server enemies",
}));
const fightingScopePresets = WAR_FINDER_ALLIES_PRESETS.map(value => ({
    value, label: value === "*" ? "All nations" : "Server allies",
}));

type Props<T> = {
    open: boolean;
    option: WarFinderOption<T>; selector: string; allies?: string;
    overrides: EndpointArgValues;
    apply: (selector: string, allies: string | undefined, overrides: EndpointArgValues) => void;
    renderCommand: (selector: string, allies: string | undefined, overrides: EndpointArgValues) => ReactNode;
};

export default function FinderSearchFilters<T>({ open, option, selector, allies, overrides, apply, renderCommand }: Props<T>) {
    const [scope, setScope] = useState(selector);
    const [friends, setFriends] = useState(allies);
    const [params, setParams] = useState<EndpointArgValues>(overrides);
    const breakdown = useMemo(() => getTypeBreakdown(CM, "Set<DBNation>"), []);
    // Retain the current search draft while collapsed, without keeping its
    // potentially query-backed inputs mounted. The page keys its scope.
    if (!open) return null;
    const usesSelector = option.usesSelector ?? true;
    const selectorArg = option.selectorArgName ?? "nations";
    const actorArg = option.nationArgName ?? "nation";
    const common = ["time_inactive", "min_loot", "beige_turns", "num_results", "numResults", "bountyTypes", "onlyWeaker", "operations", "requiredSuccess", "prioritizeKills", "ignoreDNR", "maxRelativeTargetStrength", "maxRelativeCounterStrength", "includeAllies", "onlyPriority", "onlyEasy", "filterWeak", "noNavy"];
    const priority = (name: string) => common.includes(name) ? common.indexOf(name) : common.length;
    const fields = Object.values(option.endpoint.endpoint.args).filter(({ name }) => name !== actorArg && name !== selectorArg).sort((a, b) => priority(a.name) - priority(b.name));
    const usesAllies = allies !== undefined && String(option.defaultValues[selectorArg]).includes("~allies");
    const damage = option.endpoint.endpoint.name === "damage";
    const reward = ["treasure", "bounty"].includes(option.endpoint.endpoint.name);
    const objectiveKeys = ["targetMeanInfra", "targetCityMax", "targetBeigeMax"];
    const current = (name: string) => params[name] ?? (!Object.prototype.hasOwnProperty.call(params, name) ? option.defaultValues[name] : undefined);
    const setParam = (name: string, value: string | undefined) => setParams(previous => ({ ...previous, [name]: value, ...(name === "includeAllies" && String(value).toLowerCase() === "false" ? { ignoreODP: "false" } : {}) }));
    const updateScope = (_name: string, value: string) => setScope(value);
    const updateFriends = (_name: string, value: string) => setFriends(value);
    const reset = () => { setParams({}); };
    const submit = (e: FormEvent) => {
        e.preventDefault();
        apply(scope, friends, params);
    };
    const selectedObjective = objectiveKeys.find(name => String(current(name)).toLowerCase() === "true") ?? "";
    const changeObjective = (selected: string) => setParams(previous => ({
        ...previous, ...Object.fromEntries(objectiveKeys.map(name => [name, name === selected ? "true" : "false"])),
    }));

    const visibleFields = fields.filter(({ name }) => !damage || !objectiveKeys.includes(name));
    const everydayFields = visibleFields.filter(({name}) => common.includes(name));
    const advancedFields = visibleFields.filter(({name}) => !common.includes(name));
    const renderField = (arg: (typeof fields)[number]) => {
        const name = arg.name;
        const value = current(name);
        const ratioAsPercent = name === "maxRelativeTargetStrength" || name === "maxRelativeCounterStrength";
        const percentValue = (raw: string | null | undefined) => raw && Number.isFinite(Number(raw)) ? String(Number((Number(raw) * 100).toPrecision(10))) : "";
        const label = labels[name] ?? name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
        if (name === "bountyTypes") {
            const supplied = typeof value === "string" ? value.split(",") : [];
            const selected = supplied.length && supplied[0] !== "*" ? bountyTypes.filter(type => supplied.includes(type)) : bountyTypes;
            const active = selected.length ? selected : bountyTypes;
            return <fieldset key={name} className="col-span-full min-w-0 space-y-1 text-xs @min-[600px]/finder:col-span-1">
                <legend className="font-medium">{label}</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {bountyTypes.map(type => <label key={type} className="flex items-center gap-1.5 [@media(pointer:coarse)]:min-h-8">
                        <Input type="checkbox" checked={active.includes(type)} disabled={active.length === 1 && active.includes(type)} onChange={e => {
                            const next = bountyTypes.filter(candidate => candidate === type ? e.target.checked : active.includes(candidate));
                            setParam(name, next.length === bountyTypes.length ? undefined : next.join(","));
                        }} />
                        {bountyTypeLabels[type] ?? type}
                    </label>)}
                </div>
            </fieldset>;
        }
        if (arg.arg.type === "boolean") {
            return <label key={name} className="flex min-w-0 items-center gap-1.5 text-xs [@media(pointer:coarse)]:min-h-8">
                <Input type="checkbox" className="shrink-0 accent-primary" checked={String(value ?? arg.arg.def).toLowerCase() === "true"} disabled={name === "ignoreODP" && String(current("includeAllies")).toLowerCase() !== "true"} onChange={e => setParam(name, String(e.target.checked))}/>
                <span>{label}</span>
            </label>;
        }
        // All ordinary target controls are scalars; other finder argument kinds
        // still use the common typed input rather than a bespoke conversion.
        const scalar = ["int", "Integer", "double", "Double", "long", "long[Timediff]"].includes(arg.arg.type);
        return <div key={name} className={"min-w-0 space-y-0.5 text-xs" + (name === "operations" ? " col-span-full" : "")}>
            {scalar ? <label className="block space-y-0.5"><span>{label}</span>
                <Input type={arg.arg.type === "long[Timediff]" ? "text" : "number"} step={arg.arg.type === "double" || arg.arg.type === "Double" ? "any" : "1"} min={name === "num_results" || name === "numResults" ? 1 : ratioAsPercent || name === "requiredSuccess" ? 0 : undefined} max={name === "requiredSuccess" ? 100 : undefined}
                    className="min-w-0 [@media(pointer:coarse)]:min-h-9" placeholder={ratioAsPercent ? percentValue(arg.arg.def) || "Default" : arg.arg.def ?? (arg.arg.type === "long[Timediff]" ? "e.g. 7d" : "Default")}
                    value={typeof value === "string" ? (ratioAsPercent ? percentValue(value) : value) : ""} onChange={e => setParam(name, e.target.value ? (ratioAsPercent ? String(Number(e.target.value) / 100) : e.target.value) : undefined)} />
            </label> : <><span>{label}</span><ArgInput argName={name} breakdown={arg.getTypeBreakdown()} initialValue={typeof value === "string" ? value : ""} isOptional={arg.arg.optional} setOutputValue={setParam} displayMode="focus-pane" /></>}
        </div>;
    };

    return (
        <form className={"space-y-2 rounded-md border border-border bg-muted/15 p-2" + (reward ? " max-w-[740px]" : "")} onSubmit={submit}>
            <div className={usesSelector ? "grid min-w-0 gap-2 @min-[760px]/finder:grid-cols-2 @min-[760px]/finder:gap-3" : "space-y-2"}>
                {usesSelector && <div className="min-w-0 space-y-2">
                    <div className="space-y-1">
                        <p className="text-xs font-medium">Target scope</p>
                        <CompactSegmentedControl ariaLabel="Target selector presets" value={scope} options={targetScopePresets} onChange={setScope} />
                        <div className="min-w-0"><ArgInput argName="selector" breakdown={breakdown} initialValue={scope} setOutputValue={updateScope} displayMode="focus-pane" /></div>
                    </div>
                    {usesAllies && <div className="space-y-1">
                        <p className="text-xs font-medium">Allies in fighting filter</p>
                        <CompactSegmentedControl ariaLabel="Allies selector presets" value={friends ?? ""} options={fightingScopePresets} onChange={setFriends} />
                        <ArgInput argName="allies" breakdown={breakdown} initialValue={friends ?? ""} setOutputValue={updateFriends} displayMode="focus-pane" />
                    </div>}
                </div>}
                <div className="min-w-0 space-y-2">
                    {damage && <label className="block space-y-0.5 text-xs font-medium">
                        <span>Damage objective</span>
                        <select value={selectedObjective} onChange={e => changeObjective(e.target.value)} className="block h-7 w-full max-w-md rounded-md border border-input bg-background px-2 text-sm [@media(pointer:coarse)]:min-h-9">
                            <option value="">Estimated damage value</option>
                            {objectiveKeys.map(name => <option value={name} key={name}>{labels[name]}</option>)}
                        </select>
                    </label>}
                    {everydayFields.some(arg => arg.arg.type !== "boolean") && <div className={reward ? "grid grid-cols-2 gap-x-3 gap-y-1.5 @min-[600px]/finder:grid-cols-[8rem_minmax(0,1fr)]" : "grid grid-cols-2 gap-x-2 gap-y-1.5"}>
                        {everydayFields.filter(arg => arg.arg.type !== "boolean").map(renderField)}
                    </div>}
                    {everydayFields.some(arg => arg.arg.type === "boolean") && <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                        {everydayFields.filter(arg => arg.arg.type === "boolean").map(renderField)}
                    </div>}
                </div>
            </div>
            {advancedFields.length > 0 && <details className="border-t border-border/70">
                <summary className="cursor-pointer py-1 text-xs font-medium [@media(pointer:coarse)]:min-h-8">Advanced filters</summary>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1 sm:grid-cols-3">
                    {advancedFields.map(renderField)}
                </div>
            </details>}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-1.5">
                {renderCommand(scope, friends, params)}
                <Button type="button" variant="ghost" size="sm" className="ml-auto [@media(pointer:coarse)]:min-h-9" onClick={reset}>Reset options</Button>
                <Button type="submit" size="sm" className="[@media(pointer:coarse)]:min-h-9">Apply filters</Button>
            </div>
        </form>
    );
}
