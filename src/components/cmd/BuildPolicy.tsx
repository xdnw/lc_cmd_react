import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDialog } from "@/components/layout/DialogContext";
import { useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import CommandDialogForm from "./CommandDialogForm";
import CityRanges from "./CityRanges";
import { formatBuildCityRange, returnedBuildPolicy, type BuildPolicyCategory } from "./cityBuildResults";
import { parseCityRangePairs, serializeCityRangePairs } from "./cityRangesValue";
import { parseCityBuildInput } from "./cityBuildInputUtils";
import { RenderResponse, useCommandExecution, type CommandActionResult } from "./useCommandExecution";

const LIST_ARGS = {};
const ADD = ["build", "add"] as const;
const DELETE = ["build", "delete"] as const;
const ASSIGN = ["build", "assign"] as const;
type PolicyRange = BuildPolicyCategory["ranges"][number];
type Editor = { kind: "add"; category?: string; range?: PolicyRange } |
    { kind: "delete"; category: string; range: PolicyRange } |
    { kind: "assign"; category: string };

function rangeLabel(range: PolicyRange) {
    return range.max === undefined ? `Min c${range.min}` : formatBuildCityRange({ min: range.min, max: range.max });
}

function validList(result: CommandActionResult | undefined) {
    return result && !result.interruption && (result.status === "output" || result.status === "success") ?
        returnedBuildPolicy(result.messages) : undefined;
}

function addError(values: Record<string, string | string[]>, category?: string, minimum?: number): string | undefined {
    if (typeof values.category !== "string" || !values.category.trim()) return "Enter a category.";
    if (category !== undefined && values.category !== category) return "Keep the selected category.";
    const pairs = typeof values.ranges === "string" && parseCityRangePairs(values.ranges);
    if (!pairs || !serializeCityRangePairs(pairs)) return "Enter a valid city range.";
    if (minimum !== undefined && (pairs.length !== 1 || pairs[0][0] !== minimum)) return "Keep the selected minimum city count.";
    if (new Set(pairs.map(([min]) => min)).size !== pairs.length) return "Each range needs a different minimum city count.";
    const build = typeof values.build === "string" && parseCityBuildInput(values.build);
    if (!build || build.error || (!build.cityId && !build.modifiers.length)) return "Enter a city build.";
}

type Props = {
    initialResult?: CommandActionResult;
    initialBuild?: string;
    nation?: string;
    onPendingChange?: (pending: boolean) => void;
    onListChanged?: (result: CommandActionResult) => void;
};

/** One list and exact per-range actions, both from the generic command result
 * and from a selected build. No stored-build read is implied by the listing. */
export default function BuildPolicy(props: Props) {
    const scope = useScopeGeneration();
    return <PolicyContent key={scope} {...props} />;
}

function PolicyContent({ initialResult, initialBuild, nation, onPendingChange, onListChanged }: Props) {
    const { showDialog } = useDialog();
    const addPermission = usePermission(["build", "add"]);
    const deletePermission = usePermission(["build", "delete"]);
    const canAdd = addPermission.permission?.success === true;
    const canDelete = deletePermission.permission?.success === true;
    const [editor, setEditor] = useState<Editor>();
    const [busy, setBusy] = useState(false);
    const [finished, setFinished] = useState<CommandActionResult>();
    const [listing, setListing] = useState(initialResult);
    const acceptList = useCallback((result: CommandActionResult) => { setListing(result); onListChanged?.(result); }, [onListChanged]);
    const list = useCommandExecution({ command: "build listall", values: LIST_ARGS, onResult: acceptList });
    const refresh = list.run;
    useEffect(() => {
        if (!initialResult) refresh();
    }, [initialResult, refresh]);

    const categories = validList(listing);
    const locked = list.isPending || busy;
    const hasUnknownMax = categories?.some(c => c.ranges.some(r => r.max === undefined));
    const sorted = categories && [...categories].sort((a, b) => a.name.localeCompare(b.name));
    const open = (next: Editor) => { if (!locked) { setFinished(undefined); setEditor(next); } };
    const back = () => { if (!busy) setEditor(undefined); };
    const pending = (next: boolean) => { setBusy(next); onPendingChange?.(next); };
    const readback = (result: CommandActionResult) => { setFinished(result); refresh(); };
    const original = listing && <RenderResponse jsonArr={listing.messages} result={listing} showDialog={showDialog}
        generation={list.generation} commandsDisabled />;

    return <section className="min-w-0 space-y-2" aria-label="Build policy" data-command-continuation-active="">
        {editor && <section className={finished ? "space-y-2 [&_[data-command-draft]]:hidden" : "space-y-2"} aria-label="Build policy action">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-1">
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={back}><ArrowLeft className="size-4" /> Categories</Button>
                <h3 className="text-sm font-semibold">{editor.kind === "add" ?
                    editor.range ? `Replace ${editor.category} · min c${editor.range.min}` : editor.category ? `Add to ${editor.category}` : "Add build"
                    : editor.kind === "delete" ? `Delete ${editor.category} · ${rangeLabel(editor.range)}` : `Recommend · ${editor.category}`}</h3>
                {editor.kind === "add" && finished && !finished.interruption && finished.status !== "unknown" && categories && !locked && <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => setFinished(undefined)}>Revise inputs</Button>}
            </div>
            {editor.kind === "add" ? <CommandDialogForm commandPath={[...ADD]}
                initialValues={{ ...(editor.category !== undefined ? { category: editor.category } : {}),
                    ...(editor.range?.max !== undefined ? { ranges: serializeCityRangePairs([[editor.range.min, editor.range.max]]) } : {}),
                    ...(initialBuild ? { build: initialBuild } : {}) }}
                showCommandTitle={false} description="An existing minimum in the same category is replaced. Other overlapping ranges remain."
                filterArguments={arg => editor.category === undefined || arg.name !== "category"}
                renderArgumentInput={(arg, value, setValue) => editor.range && arg.name === "ranges" ? <CityRanges argName="ranges" initialValue={value} fixedMinimum={editor.range.min} setOutputValue={(_name, next) => setValue(next)} /> : undefined}
                draftError={values => addError(values, editor.category, editor.range?.min)}
                runLabel="Review save" confirmLabel="Save build" runDisabled={!canAdd || Boolean(finished) || list.isPending}
                onReadback={readback} readbackAllResults onPendingChange={pending} onRequestBack={back} />
            : editor.kind === "delete" ? <CommandDialogForm commandPath={[...DELETE]}
                initialValues={{ category: editor.category, minCities: String(editor.range.min) }}
                filterArguments={() => false} showCommandTitle={false}
                draftError={values => values.category !== editor.category || values.minCities !== String(editor.range.min) ? "Select the original range." : undefined}
                runLabel="Review deletion" confirmLabel="Delete build" runDisabled={!canDelete || Boolean(finished) || list.isPending}
                onReadback={readback} readbackAllResults onPendingChange={pending} onRequestBack={back} />
            : <CommandDialogForm commandPath={[...ASSIGN]} initialValues={{ category: editor.category, ...(nation ? { nation } : {}) }}
                showCommandTitle={false} filterArguments={arg => arg.name !== "category"}
                runLabel="Get recommendation" onPendingChange={pending} onRequestBack={back} />}
        </section>}
        <div hidden={!!editor} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">Build categories</h3>
                <Button type="button" variant="ghost" size="iconSm" className="ml-auto" aria-label="Reload build categories" disabled={locked} onClick={refresh}><RefreshCw className="size-4" /></Button>
                {canAdd && categories && <Button type="button" size="sm" disabled={locked} onClick={() => open({ kind: "add" })}><Plus className="size-3.5" /> {initialBuild ? "Add selected build" : "Add build"}</Button>}
            </div>
            {list.isPending && <p role="status" className="text-xs text-muted-foreground">Loading build categories…</p>}
            {!list.isPending && !categories && original}
            {categories && !categories.length && <p className="text-sm text-muted-foreground">No configured builds.</p>}
            {categories && hasUnknownMax && <p className="text-xs text-muted-foreground">Some upper bounds are unavailable.</p>}
            {sorted?.map(category => <div key={category.name} role="group" aria-label={category.name} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(6rem,10rem)_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1 border-t border-border/70 py-1.5">
                <span className="font-medium text-sm break-all min-w-0 self-center">{category.name}</span>
                <div className="flex flex-wrap justify-end items-center gap-1 sm:col-start-3 sm:row-start-1">
                    <Button type="button" size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-9" disabled={locked} onClick={() => open({ kind: "assign", category: category.name })}>Recommend</Button>
                    {canAdd && <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-9" disabled={locked} onClick={() => open({ kind: "add", category: category.name })}><Plus className="size-3.5" /> Add range</Button>}
                </div>
                <div className="flex flex-wrap gap-1.5 col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    {[...category.ranges].sort((a, b) => a.min - b.min).map(range =>
                        <div key={range.min} className="flex items-center gap-1 rounded border border-border/60 px-1.5 min-h-7 [@media(pointer:coarse)]:min-h-9">
                            <span className="text-xs font-medium tabular-nums">{rangeLabel(range)}</span>
                            {canAdd && range.max !== undefined && <Button type="button" size="sm" variant="ghost" className="px-1 text-xs [@media(pointer:coarse)]:min-h-9"
                                aria-label={`Replace ${category.name}, minimum ${range.min} cities`} disabled={locked}
                                onClick={() => open({ kind: "add", category: category.name, range })}>Replace</Button>}
                            {canDelete && <Button type="button" size="iconSm" variant="ghost" className="text-muted-foreground hover:text-destructive [@media(pointer:coarse)]:size-9"
                                aria-label={`Delete ${category.name}, minimum ${range.min} cities`} title={`Delete ${category.name} · ${rangeLabel(range)}`} disabled={locked}
                                onClick={() => open({ kind: "delete", category: category.name, range })}><Trash2 className="size-3.5" /></Button>}
                        </div>)}
                </div>
            </div>)}
        </div>
    </section>;
}
