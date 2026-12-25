import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { useDialog } from "@/components/layout/DialogContext";
import LazyIcon from "@/components/ui/LazyIcon";
import CommandActionButton, { type CommandActionResult } from "@/components/cmd/CommandActionButton";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { formatColName } from "./tableCore";
import { buildSheetRecipe, parseSheetDestination, returnedSheetLink } from "./sheetRecipe";
import { useCallback, useId, useMemo, useState } from "react";

const IMPORT_COMMAND: ["sheet_custom", "import_json"] = ["sheet_custom", "import_json"];

function AdvancedSheetImport({ initialValues, openedScope }: { initialValues: Record<string, string>; openedScope: number }) {
    const scope = useScopeGeneration();
    return <CommandDialogForm
        commandPath={IMPORT_COMMAND}
        initialValues={initialValues}
        description="Creates missing tabs and replaces the contents of existing named tabs."
        runLabel="Review import"
        confirmLabel="Replace existing contents"
        runDisabled={scope !== openedScope || isScopeTransitioning()}
        showCommandTitle={false}
    />;
}

type SheetsProps = {
    readonly type: string;
    readonly selection: Record<string, string>;
    readonly columns: Map<string, string | null>;
};

export function SheetImportDialog({ type, selection, columns, openedScope }: SheetsProps & { openedScope: number }) {
    const { showDialog } = useDialog();
    const fieldId = useId();
    const destinationId = fieldId + "-destination";
    const labelId = fieldId + "-label";
    const [destination, setDestination] = useState("");
    const [label, setLabel] = useState("");
    const [replace, setReplace] = useState(false);
    const [pending, setPending] = useState(false);
    const [returnedLink, setReturnedLink] = useState<string>();
    const [resultTarget, setResultTarget] = useState<HTMLDivElement | null>(null);
    const scope = useScopeGeneration();
    const stale = scope !== openedScope;
    const expressions = useMemo(() => Array.from(columns.keys()), [columns]);
    const recipe = useMemo(() => buildSheetRecipe(type, selection, expressions, label), [type, selection, expressions, label]);
    const sheet = useMemo(() => parseSheetDestination(destination), [destination]);
    const args = useMemo(() => ({ sheet: sheet?.sheet ?? "", json: recipe.json }), [sheet, recipe.json]);
    const changeDestination = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setDestination(event.currentTarget.value);
        setReplace(false);
    }, []);
    const changeLabel = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setLabel(event.currentTarget.value);
        setReplace(false);
    }, []);
    const changeReplace = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setReplace(event.currentTarget.checked), []);
    const copyTab = useCallback(() => recipe.tab, [recipe.tab]);
    const copyColumns = useCallback(() => expressions.join("\t"), [expressions]);
    const copyRecipe = useCallback(() => recipe.json, [recipe.json]);
    const openAdvanced = useCallback(() => {
        if (openedScope !== getScopeGeneration() || isScopeTransitioning()) return;
        showDialog("Advanced Sheets import", <AdvancedSheetImport initialValues={{ ...args }} openedScope={openedScope} />, { openInNewTab: true });
    }, [args, openedScope, showDialog]);
    const start = useCallback(() => {
        setReplace(false);
        setReturnedLink(undefined);
    }, []);
    const receiveResult = useCallback((result: CommandActionResult) => {
        setReturnedLink(returnedSheetLink(result.messages, args.sheet));
    }, [args.sheet]);
    const canSubmit = useCallback(() => openedScope === getScopeGeneration() && !isScopeTransitioning(), [openedScope]);

    return (
        <div className="space-y-3 min-w-0 text-sm">
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                    <label htmlFor={destinationId} className="font-medium">Spreadsheet</label>
                    {sheet && <a href={sheet.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary text-xs hover:underline">Open spreadsheet <LazyIcon name="ExternalLink" className="size-3" /></a>}
                </div>
                <Input id={destinationId} placeholder="Paste Google Sheets URL or sheet ID" value={destination}
                    onChange={changeDestination} disabled={pending || stale} autoComplete="off" spellCheck={false}
                    aria-invalid={Boolean(destination.trim() && !sheet)} />
                {destination.trim() && !sheet && <p className="text-xs text-destructive">Enter a Google Sheets link or sheet:ID.</p>}
            </div>
            <div className="space-y-1">
                <label htmlFor={labelId} className="font-medium">Tab label <span className="text-xs font-normal text-muted-foreground">(optional)</span></label>
                <Input id={labelId} placeholder="e.g. Readiness" value={label} onChange={changeLabel} disabled={pending || stale} />
                <div className="flex items-start gap-2 rounded-md bg-muted/50 px-2 py-1.5">
                    <div className="flex-1 min-w-0">
                        <div className="text-xs text-muted-foreground">Tab name</div>
                        <div className="break-all font-medium">{recipe.tab}</div>
                    </div>
                    <BlockCopyButton getText={copyTab} aria-label="Copy tab name" className="h-6 w-6 rounded pointer-coarse:size-9" />
                </div>
            </div>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="font-medium">Columns <span className="text-muted-foreground font-normal">· {expressions.length}</span></h3>
                    <BlockCopyButton getText={copyColumns} aria-label="Copy header row" className="h-6 w-auto gap-1 px-1.5 text-xs pointer-coarse:min-h-9">Copy header row</BlockCopyButton>
                </div>
                <div className="flex overflow-x-auto border border-border/70 rounded-md divide-x divide-border/60">
                    {expressions.map((expression) => <div className="px-2 py-1.5 shrink-0 max-w-56" key={expression}>
                        <div className="font-medium truncate">{columns.get(expression) || formatColName(expression)}</div>
                        <div className="font-mono text-xs text-muted-foreground truncate" title={expression}>{expression}</div>
                    </div>)}
                </div>
                <p className="text-xs text-muted-foreground">Recalculates the selection, not filtered or checked rows. Headers are column expressions.</p>
            </div>
            {recipe.error && <p role="alert" className="text-xs text-destructive">{recipe.error}</p>}
            <details className="border-t border-border/60 pt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground font-medium">Recipe and manual setup</summary>
                <div className="mt-2 space-y-2">
                    <div className="flex items-start gap-2">
                        <pre className="min-w-0 flex-1 overflow-auto whitespace-pre-wrap break-all font-mono text-xs rounded bg-muted/50 p-2">{recipe.json}</pre>
                        <BlockCopyButton getText={copyRecipe} aria-label="Copy raw recipe JSON" className="h-6 w-6 rounded pointer-coarse:size-9" />
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={openAdvanced} disabled={pending || stale}>Edit full import command</Button>
                    {!recipe.error && <p className="text-xs text-muted-foreground">Create or rename the tab to the name above, paste the copied header row into A1, then run <code>/sheet_custom auto_tab</code> with that tab's URL.</p>}
                </div>
            </details>
            {stale ? <p role="alert" className="text-destructive text-xs">Account or server changed. Reopen from the table.</p> : <>
                <label className="flex gap-2 items-start cursor-pointer">
                    <Input type="checkbox" className="mt-0.5 shrink-0" checked={replace} onChange={changeReplace} disabled={pending || Boolean(recipe.error)} />
                    <span>Replace the contents if the tab already exists.</span>
                </label>
            </>}
            <div className="flex items-center gap-2">
                <CommandActionButton command={IMPORT_COMMAND} args={args} label="Import" classes="pointer-coarse:min-h-9"
                    disabled={!sheet || !replace || stale || Boolean(recipe.error) || !resultTarget}
                    canSubmit={canSubmit} onStart={start} onPendingChange={setPending} presentResult={receiveResult}
                    showResultDialog={false} inlineResultTarget={resultTarget} />
            </div>
            <div ref={setResultTarget} className="empty:hidden min-w-0" />
            {!stale && returnedLink && <a href={returnedLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Open returned spreadsheet <LazyIcon name="ExternalLink" className="size-3" /></a>}
        </div>
    );
}

export function GoogleSheets({ type, selection, columns }: SheetsProps) {
    const { showDialog } = useDialog();
    const scope = useScopeGeneration();
    const open = useCallback(() => {
        showDialog("Google Sheets", <SheetImportDialog type={type} selection={{ ...selection }} columns={new Map(columns)} openedScope={scope} />);
    }, [showDialog, type, selection, columns, scope]);

    return <Button variant="outline" size="sm" className="gap-1" onClick={open} aria-label="To Google Sheets" title="To Google Sheets">
        <LazyIcon name="Sheet" className="size-3" /><span className="hidden sm:inline">To Google Sheets</span>
    </Button>;
}
