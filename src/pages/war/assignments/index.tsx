import { useCallback, useRef, useState } from "react";
import { FileCheck2, FileSpreadsheet, Pencil, Plus, X } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useScopeGeneration } from "@/lib/sessionScope";
import { RenderResponse, type CommandActionResult } from "@/components/cmd/useCommandExecution";
import { normalizeSpyDestination, type GeneratedSpySheet } from "./spySheetGeneration";
import { CM } from "@/utils/Command";
import { assignmentMailError, assignmentReviewBlock, isAssignmentSheet, sheetIdentity, sheetValue, type AssignmentDraft } from "./assignmentSheets";

import { SheetArgument, Toggle, SheetOpen, type FieldContext } from "./assignmentFields";
import SpySheetGeneration from "./SpySheetGeneratorPanel";

const MAIL: ["mail", "targets"] = ["mail", "targets"];
const VALIDATE_WAR: ["war", "sheet", "validate"] = ["war", "sheet", "validate"];
const VALIDATE_SPY: ["spy", "sheet", "validate"] = ["spy", "sheet", "validate"];
const MAIL_ARGUMENTS = CM.get(MAIL).getArguments();
const INITIAL_VALUES = { allowedNations: "*" };


const WAR_ARGUMENTS = CM.get(VALIDATE_WAR).getArguments();
const SPY_ARGUMENTS = CM.get(VALIDATE_SPY).getArguments();

function ValidationFields({ war, ...ctx }: FieldContext & { war: boolean }) {
    const argument = (name: string) => (war ? WAR_ARGUMENTS : SPY_ARGUMENTS).find(arg => arg.name === name)!;
    return <div className="space-y-2">
        {war ? <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <SheetArgument argument={argument("maxWars")} label="Max wars per attacker" {...ctx} />
                <SheetArgument argument={argument("headerRow")} label="Header row (0 = first)" {...ctx} />
            </div>
            <SheetArgument argument={argument("nationsFilter")} label="Allowed defenders" {...ctx} />
            <SheetArgument argument={argument("attackerFilter")} label="Report errors for attackers" {...ctx} />
        </> : <>
            <Toggle name="dayChange" label="At day change (double operation limit)" {...ctx} />
            <SheetArgument argument={argument("filter")} label="Allowed defenders" {...ctx} />
        </>}
    </div>;
}

function DeliveryFields(ctx: FieldContext) {
    const argument = (name: string) => MAIL_ARGUMENTS.find(arg => arg.name === name)!;
    const recipients = sheetValue(ctx.output, "allowedNations") || "*";
    const defenders = sheetValue(ctx.output, "allowedEnemies");
    const customMessage = Boolean(sheetValue(ctx.output, "header"));
    const guildAccount = sheetValue(ctx.output, "sendFromGuildAccount").toLowerCase() === "true";
    const omitInstructions = sheetValue(ctx.output, "hideDefaultBlurb").toLowerCase() === "true";
    const leader = sheetValue(ctx.output, "useLeader").toLowerCase() === "true";
    const war = Boolean(sheetValue(ctx.output, "blitzSheet"));
    const spy = Boolean(sheetValue(ctx.output, "spySheet"));
    return <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">Distribute {war && spy ? "both sheets" : war ? "war assignments" : "spy assignments"}</h2>
            <span className="text-sm font-medium">P&W mail</span>
            <Toggle name="dm" label="Also send Discord DMs" {...ctx} />
        </div>
        <details className="group border-t border-border/60 pt-1">
            <summary className="cursor-pointer text-sm py-1">
                <span className="font-medium">Recipients & targets</span>
                <span className="ml-2 text-muted-foreground wrap-break-word">{recipients === "*" ? "All assigned attackers" : recipients}
                    {" · "}{!defenders || defenders === "*" ? "All targets" : defenders}</span>
            </summary>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2 pb-1">
                <SheetArgument argument={argument("allowedNations")} label="Recipients (attackers)" {...ctx} />
                <SheetArgument argument={argument("allowedEnemies")} label="Defenders to include" {...ctx} />
            </div>
        </details>
        <details className="border-t border-border/60 pt-1">
            <summary className="cursor-pointer text-sm py-1">
                <span className="font-medium">Message & sender</span>
                <span className="ml-2 text-muted-foreground">{customMessage ? "Custom prefix" : "Default message"} · {guildAccount ? "Server account" : "Default sender"}</span>
                {omitInstructions && <span className="ml-2 text-muted-foreground">· No war instructions</span>}
            </summary>
            <div className="space-y-2 pb-1">
                <SheetArgument argument={argument("header")} label="Message prefix" {...ctx} />
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                    <Toggle name="sendFromGuildAccount" label="Send from server account" {...ctx} />
                    <Toggle name="hideDefaultBlurb" label="Omit default war instructions" {...ctx} />
                </div>
            </div>
        </details>
        {(war || leader) && <details className="border-t border-border/60 pt-1" open={leader && spy ? true : undefined}>
            <summary className="cursor-pointer text-sm py-1">
                <span className="font-medium">Sheet format</span><span className="ml-2 text-muted-foreground">{leader ? "Leader names" : "Nation names"}{war ? " · War headers in row 1" : ""}</span>
            </summary>
            <Toggle name="useLeader" label="Sheets use leader names" {...ctx} />
        </details>}
    </div>;
}

type SheetKind = "war" | "spy";
const SOURCE_KEYS = { war: "blitzSheet", spy: "spySheet" } as const;

function AssignmentSheetRow({ kind, sheet, onSelect, onValidate, onGenerate, pending, check, onInspect }: {
    kind: SheetKind;
    sheet: string;
    onSelect: (sheet: string) => void;
    onValidate: () => void;
    onGenerate: () => void;
    pending: boolean;
    check?: { label: string };
    onInspect: () => void;
}) {
    const [editing, setEditing] = useState(false);
    const [input, setInput] = useState(sheet);
    const label = kind === "war" ? "War sheet" : "Spy sheet";
    const candidate = normalizeSpyDestination(input);
    const identity = sheetIdentity(sheet);
    const choosing = !sheet || editing;
    const select = () => {
        if (!isAssignmentSheet(candidate) || pending) return;
        onSelect(candidate);
        setEditing(false);
    };
    return <div className={"grid min-w-0 gap-x-3 gap-y-1 border-b border-border/60 py-2 sm:items-center " + (choosing ? "sm:grid-cols-[7rem_minmax(0,1fr)_5.5rem]" : "md:grid-cols-[7rem_minmax(0,1fr)_20rem]")}>
        <div className="flex items-center gap-2 text-sm font-medium">
            <FileSpreadsheet size={17} className={sheet ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"} />
            {label}
        </div>
        {choosing ? <form className="flex min-w-0 items-center gap-1" onSubmit={event => { event.preventDefault(); select(); }}>
            <div className="min-w-0 flex-1" data-arg-name={SOURCE_KEYS[kind]}>
                <Input aria-label={label + " link"} placeholder="Paste sheet link or reference" value={input} disabled={pending}
                    onChange={event => setInput(event.target.value)} autoFocus={editing} aria-invalid={Boolean(input && !isAssignmentSheet(candidate))} />
            </div>
            <Button type="submit" size="sm" variant="outline" disabled={pending || !isAssignmentSheet(candidate)}>Use</Button>
            {editing && <Button type="button" size="iconSm" variant="ghost" aria-label="Cancel sheet change" onClick={() => { setInput(sheet); setEditing(false); }}><X size={15} /></Button>}
        </form> : <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className="overflow-hidden text-ellipsis whitespace-nowrap font-medium text-sm" title={sheet}>{identity?.id ?? sheet}</span>
                {identity?.tab && <span className="break-all text-xs text-muted-foreground">{identity.tab}</span>}
            </div>
            {check && <button type="button" className="text-xs text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground text-left" onClick={onInspect}>{check.label}</button>}
        </div>}
        <div className="flex flex-wrap items-center gap-1">
            {!choosing && <>
                <SheetOpen sheet={sheet} />
                <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:h-9" disabled={pending} onClick={onValidate} aria-label={"Validate " + label.toLowerCase()}><FileCheck2 size={14} /> Validate</Button>
                <Button type="button" size="iconSm" variant="ghost" className="[@media(pointer:coarse)]:size-9" disabled={pending} aria-label={"Change " + label.toLowerCase()} title="Change sheet" onClick={() => { setInput(sheet); setEditing(true); }}><Pencil size={14} /></Button>
                <Button type="button" size="iconSm" variant="ghost" className="[@media(pointer:coarse)]:size-9" disabled={pending} aria-label={"Remove " + label.toLowerCase()} title="Remove sheet" onClick={() => { setInput(""); onSelect(""); }}><X size={14} /></Button>
            </>}
            {kind === "spy" && !editing && <Button type="button" size="sm" className="[@media(pointer:coarse)]:h-9" variant={sheet ? "outline" : "default"} disabled={pending} onClick={onGenerate}><Plus size={14} /> {sheet ? "Regenerate" : "Generate"}</Button>}
        </div>
    </div>;
}

function AssignmentSheetsActivity() {
    const { showDialog } = useDialog();
    const [legacyResult, setLegacyResult] = useState(false);
    const [mailInitial, setMailInitial] = useState<Record<string, string>>(INITIAL_VALUES);
    const [generating, setGenerating] = useState(false);
    const [mailPending, setMailPending] = useState(false);
    const [generated, setGenerated] = useState<GeneratedSpySheet>();
    const [sources, setSources] = useState({ war: "", spy: "" });
    const [checks, setChecks] = useState<Partial<Record<SheetKind, { label: string; result: CommandActionResult; applied: AssignmentDraft }>>>({});
    const sourceRevision = useRef({ war: 0, spy: 0 });
    const [mailVersion, setMailVersion] = useState(0);
    const draft = useRef<Record<string, string>>(INITIAL_VALUES);
    const captureDraft = useCallback((next: AssignmentDraft) => {
        draft.current = Object.fromEntries(Object.entries(next).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    }, []);
    const retireReview = () => {
        setLegacyResult(false);
        setMailVersion(version => version + 1);
    };
    const clearCheck = (kind: SheetKind) => {
        sourceRevision.current[kind]++;
        setChecks(prev => ({ ...prev, [kind]: undefined }));
    };
    const selectSheet = (kind: SheetKind, sheet: string) => {
        clearCheck(kind);
        if (kind === "spy") setGenerated(undefined);
        setSources(prev => ({ ...prev, [kind]: sheet }));
        draft.current = { ...draft.current, [SOURCE_KEYS[kind]]: sheet };
        if (!sheet) delete draft.current[SOURCE_KEYS[kind]];
        setMailInitial({ ...draft.current });
        retireReview();
    };
    const returnToMail = (next?: GeneratedSpySheet, sheet?: string) => {
        if (sheet && next) {
            selectSheet("spy", sheet);
            if (!draft.current.blitzSheet) delete draft.current.useLeader;
            setGenerated({ ...next, sheet });
        } else {
            retireReview();
        }
        setMailInitial({ ...draft.current });
        setGenerating(false);
    };
    const validate = (kind: SheetKind) => {
        const sheet = sources[kind];
        if (!sheet) return;
        const war = kind === "war";
        const revision = sourceRevision.current[kind];
        const parseLeader = sheetValue(draft.current, "useLeader").toLowerCase() === "true" && (war || generated?.sheet !== sheet);
        let applied: AssignmentDraft = {};
        showDialog(war ? "Validate war sheet" : "Validate spy sheet", (
            <CommandDialogForm commandPath={war ? VALIDATE_WAR : VALIDATE_SPY}
                initialValues={{ sheet, ...(parseLeader ? { useLeader: "true" } : {}),
                    ...(war ? { maxWars: "3", headerRow: "0", nationsFilter: "*" } : { filter: "*", ...(generated?.sheet === sheet && generated.doubleOps ? { dayChange: "true" } : {}) }) }}
                showCommandTitle={false} displayMode="focus-pane" runLabel="Validate"
                leadingFields={() => <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
                    <span className="break-all font-medium">{sheetIdentity(sheet)?.id ?? sheet} {sheetIdentity(sheet)?.tab}</span><SheetOpen sheet={sheet} />
                </div>}
                onStart={values => { applied = values; }}
                onReadback={result => {
                    if (sourceRevision.current[kind] !== revision) return;
                    const passed = !result.interruption && (result.status === "success" || result.status === "output") &&
                        result.messages.some(message => typeof message.content === "string" && /\*\*All checks passed\*\*/.test(message.content));
                    const filter = sheetValue(applied, war ? "nationsFilter" : "filter");
                    const restricted = (filter && filter !== "*") || Boolean(sheetValue(applied, "attackerFilter"));
                    setChecks(prev => ({ ...prev, [kind]: { label: passed ? (restricted ? "Last filtered check passed" : "Last check passed") : result.interruption || result.status === "error" || result.status === "unknown" ? "Last check unsuccessful" : "Last check reported issues", result, applied } }));
                }} readbackAllResults
            >{ctx => <div className="space-y-2"><ValidationFields war={war} {...ctx} /><Toggle name="useLeader" label="Parse leader names" {...ctx} /></div>}</CommandDialogForm>
        ), { openInNewTab: true, focusNewTab: true, replaceActive: false });
    };
    const inspect = (kind: SheetKind) => {
        const check = checks[kind];
        if (!check) return;
        const war = kind === "war";
        const args = check.applied;
        showDialog(war ? "Last war sheet check" : "Last spy sheet check", <div className="space-y-2">
            <div className="flex flex-wrap gap-2 text-sm items-baseline">
                <SheetOpen sheet={sources[kind]} />
                <span>{war ? "Max wars: " + (sheetValue(args, "maxWars") || "3") + " · Header row: " + (Number(sheetValue(args, "headerRow") || "0") + 1) : sheetValue(args, "dayChange").toLowerCase() === "true" ? "Day change" : "Single day"}</span>
                <span>{sheetValue(args, "useLeader").toLowerCase() === "true" ? "Leader names" : "Nation names"}</span>
            </div>
            <div className="text-sm text-muted-foreground break-words">Defenders: {sheetValue(args, war ? "nationsFilter" : "filter") || "*"}{war && sheetValue(args, "attackerFilter") && " · Attackers: " + sheetValue(args, "attackerFilter")}</div>
            <RenderResponse jsonArr={check.result.messages} result={check.result} showDialog={showDialog} commandsDisabled />
        </div>, {openInNewTab: true, focusNewTab: true, replaceActive: false});
    };
    const hasSheet = Boolean(sources.war || sources.spy);
    return <section className="min-w-0 max-w-4xl space-y-2" aria-labelledby="assignment-heading">
        {!generating && <h1 id="assignment-heading" className="text-xl font-semibold tracking-tight">Assignment sheets</h1>}
        {generating ? <SpySheetGeneration destination={sources.spy} onBack={() => returnToMail()} onUse={returnToMail}
            onGenerationStart={() => { clearCheck("spy"); clearCheck("war"); setGenerated(undefined); retireReview(); }} /> :
        <>
            <div>
                {(["war", "spy"] as const).map(kind => <AssignmentSheetRow key={kind + ":" + sources[kind]} kind={kind}
                    sheet={sources[kind]} check={checks[kind]} pending={mailPending}
                    onSelect={sheet => selectSheet(kind, sheet)} onValidate={() => validate(kind)} onInspect={() => inspect(kind)}
                    onGenerate={() => setGenerating(true)} />)}
            </div>
            {hasSheet && <CommandDialogForm key={mailVersion} commandPath={MAIL} initialValues={mailInitial}
                showCommandTitle={false} displayMode="focus-pane"
                onOutputChange={captureDraft} onPendingChange={setMailPending}
                draftError={assignmentMailError} reviewBlock={assignmentReviewBlock}
                runLabel="Review recipients" readbackAllResults
                onStart={() => setLegacyResult(false)}
                onReadback={result => {
                    setLegacyResult(result.messages.some(message => typeof message.content === "string" && /^Done, sent \d+ messages/.test(message.content)));
                }}
            >{ctx => <DeliveryFields {...ctx} />}</CommandDialogForm>}
            {legacyResult && <p role="status" className="text-sm text-muted-foreground">
                The reported sent count is intended recipients, not confirmed deliveries. Check returned errors before sending again.
            </p>}
        </>}
    </section>;
}

export default function AssignmentSheets() {
    const generation = useScopeGeneration();
    return <AssignmentSheetsActivity key={generation} />;
}
