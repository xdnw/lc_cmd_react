import { useCallback, useRef, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CommandActionResult } from "@/components/cmd/useCommandExecution";
import { CM } from "@/utils/Command";
import { SPY_GENERATE, SPY_GENERATION_DEFAULTS, SPY_OPERATIONS, generatedSpySheet, isGeneratedTab, normalizeSpyDestination, spyGenerationError, type GeneratedSpySheet } from "./spySheetGeneration";
import { isAssignmentSheet, sheetValue, type AssignmentDraft } from "./assignmentSheets";
import { SheetArgument, Toggle, SheetOpen, type FieldContext } from "./assignmentFields";
const GENERATE_ARGUMENTS = CM.get(SPY_GENERATE).getArguments();

function GenerationFields(ctx: FieldContext) {
    const argument = (name: string) => GENERATE_ARGUMENTS.find(arg => arg.name === name)!;
    const selected = new Set(sheetValue(ctx.output, "allowedTypes").split(","));
    return <div className="space-y-3">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <SheetArgument argument={argument("attackers")} label="Attackers" {...ctx} />
            <SheetArgument argument={argument("defenders")} label="Defenders" {...ctx} />
        </div>
        <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium">Allowed operations</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
                {SPY_OPERATIONS.map(([op, label]) => <label key={op} className="flex items-center gap-1.5 text-sm [@media(pointer:coarse)]:min-h-8">
                    <input type="checkbox" checked={selected.has(op)} onChange={event => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(op); else next.delete(op);
                        ctx.setOutput("allowedTypes", SPY_OPERATIONS.filter(([value]) => next.has(value)).map(([value]) => value).join(","));
                    }} />{label}
                </label>)}
            </div>
        </fieldset>
        <div className="grid items-start gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <SheetArgument argument={argument("maxDef")} label="Max operations per defender" {...ctx} />
            <div className="flex flex-col gap-1">
                <Toggle name="checkEspionageSlots" label="Skip defenders with full spy slots" {...ctx} />
                <Toggle name="doubleOps" label="Two sets at day change" {...ctx} />
                {sheetValue(ctx.output, "doubleOps").toLowerCase() === "true" && <span className="text-xs text-muted-foreground">For two sets, consider a defender limit of 6.</span>}
                <Toggle name="prioritizeKills" label="Prioritize unit kills over damage" {...ctx} />
            </div>
        </div>
        <div className="space-y-1 border-t border-border pt-2">
            <SheetArgument argument={argument("sheet")} label="Destination tab (blank = server spy sheet)" {...ctx}
                setOutput={(name, value) => ctx.setOutput(name, isAssignmentSheet(value) || value.includes("/#") ? normalizeSpyDestination(value) : value)} />
            
        </div>
        <details className="space-y-2 border-t border-border/60 pt-1">
            <summary className="cursor-pointer text-sm font-medium py-1">Prior assignments and targeting options{sheetValue(ctx.output, "removeSheets") || sheetValue(ctx.output, "prioritizeAlliances") || sheetValue(ctx.output, "forceUpdate").toLowerCase() === "true" ? " · Customized" : ""}</summary>
            <SheetArgument argument={argument("removeSheets")} label="Count operations already assigned in these sheets" {...ctx}
                setOutput={(name, value) => ctx.setOutput(name, value.split(",").map(normalizeSpyDestination).join(","))} />
            <SheetArgument argument={argument("prioritizeAlliances")} label="Prioritize defending alliances" {...ctx} />
            <Toggle name="forceUpdate" label="Refresh participant spy counts" {...ctx} />
            <div className="flex flex-wrap items-center gap-2">
                <a className="text-sm text-primary underline" href="#/command/spy%20sheet%20generate" target="_blank" rel="noreferrer">Full command and weighting expressions <ExternalLink className="inline" size={12} /></a>
            </div>
        </details>
    </div>;
}

function GeneratedSheetAction({ generated, onUse }: { generated: GeneratedSpySheet; onUse: (sheet: string) => void }) {
    const [tab, setTab] = useState("");
    return <div className="flex flex-col items-start gap-2 border-t border-border pt-2">
        {generated.sheet ? <div className="flex flex-wrap items-center gap-2"><SheetOpen sheet={generated.sheet} /><Button type="button" onClick={() => onUse(generated.sheet!)}>Use generated sheet</Button></div> : <>
            <label className="w-full space-y-1 text-sm font-medium">
                <span>Link to the generated tab</span>
                <Input value={tab} onChange={event => setTab(event.target.value)} placeholder={generated.documentUrl + "#gid=…"} />
            </label>
            <SheetOpen sheet={generated.documentUrl} />
            <Button type="button" disabled={!isGeneratedTab(tab, generated)} onClick={() => onUse(normalizeSpyDestination(tab))}>Use generated sheet</Button>
        </>}
    </div>;
}

export default function SpySheetGeneration({ destination, onBack, onUse, onGenerationStart }: {
    destination: string;
    onBack: () => void;
    onUse: (generated: GeneratedSpySheet, sheet: string) => void;
    onGenerationStart: () => void;
}) {
    const [pending, setPending] = useState(false);
    const [result, setResult] = useState<GeneratedSpySheet>();
    const [resultId, setResultId] = useState(0);
    const [destinationDraft, setDestinationDraft] = useState(normalizeSpyDestination(destination));
    const initialValues = { ...SPY_GENERATION_DEFAULTS, sheet: normalizeSpyDestination(destination) };
    const applied = useRef<AssignmentDraft>(initialValues);
    const onStart = useCallback((values: AssignmentDraft) => {
        applied.current = { ...values };
        onGenerationStart();
        setResult(undefined);
        setResultId(id => id + 1);
    }, [onGenerationStart]);
    const onReadback = useCallback((response: CommandActionResult) => {
        setResult(generatedSpySheet(response, applied.current));
    }, []);
    return <>
        <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="iconSm" aria-label="Back to assignment sheets" title="Assignment sheets" disabled={pending} onClick={onBack}><ArrowLeft size={15} /></Button>
            <h1 id="assignment-heading" className="text-xl font-semibold tracking-tight">Generate spy sheet</h1>
        </div>
        <CommandDialogForm commandPath={SPY_GENERATE} initialValues={initialValues}
            showCommandTitle={false} displayMode="focus-pane"
            onStart={onStart} onPendingChange={setPending}
            onReadback={onReadback} readbackAllResults
            onOutputChange={values => setDestinationDraft(sheetValue(values, "sheet"))}
            draftError={spyGenerationError} runLabel="Generate" confirmLabel={destinationDraft ? "Generate and replace tab" : "Generate / replace server tab"}>
            {ctx => <GenerationFields {...ctx} />}
        </CommandDialogForm>
        {result && !pending && <GeneratedSheetAction key={resultId} generated={result} onUse={sheet => onUse(result, sheet)} />}
    </>;
}

