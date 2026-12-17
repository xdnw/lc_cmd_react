import { useCallback, useMemo, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/components/api/SessionContext";
import { Select } from "@/components/ui/select";
import { CompactSegmentedControl } from "@/components/ui/compact-segmented-control";
import { BALANCE, RECORDS, INPUT_OPTIONS, TABLE, CURRENT_TREATIES, LIST_COALITIONS } from "@/lib/endpoints";
import { placeholder } from "@/lib/placeholders";
import { bulkQueryOptions } from "@/lib/queries";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import type { Argument, AnyCommandPath } from "@/utils/Command";
import CommandDialogForm, { type CommandDialogFormProps } from "./CommandDialogForm";
import MemberTransferForm from "./MemberTransferForm";
import { shouldReadback } from "./useCommandExecution";
import { alliancePositionChoices, contextualBinding, subjectActionDraftError, isBoundNationWrite, nationActionLabel, contextualWriteBinding, contextualWriteDraftError, contextualWriteReviewBlock, type NationActionContext, type AlliancePositionChoice } from "./contextualNationActions";
import { editableGrantArgument, grantFundingOptions, grantGoalHint, grantSetGoals, isGrantSetPath, type GrantSetPath } from "./grantSetContext";
import { renderGrantBulkReview } from "./GrantBulkReview";

type FormProps = Pick<CommandDialogFormProps<AnyCommandPath>, "onOutputChange" | "onRequestBack" | "backHint" | "shellHint"> & {
    path: string;
    context: NationActionContext;
    initialValues: Record<string, string>;
};

const EMPTY_ALLIANCES: number[] = [];
const mailOptions = ["sendFromGuildAccount"] as const;
const rankOptions = ["doNotUpdateDiscord"] as const;
const positionColumns = [placeholder("DBNation", "getnation_id"), placeholder("DBNation", "getalliance_id"),
    placeholder("DBNation", "getposition"), placeholder("DBNation", "getalliancepositionid")];
const rankNames = ["Unaffiliated", "Applicant", "Member", "Officer", "Heir", "Leader"];

export default function ContextualNationActionForm({ path, context, initialValues, ...form }: FormProps) {
    if (context.kind === "alliance" || context.kind === "alliances" || context.kind === "war") {
        return <BoundSubjectForm path={path} context={context} initialValues={initialValues} {...form} />;
    }
    if (path === "transfer resources" && context.kind === "nation") {
        return <MemberTransferForm recipient={context} initialValues={initialValues} {...form} />;
    }
    if (isGrantSetPath(path)) return <BoundGrantForm path={path} context={context} initialValues={initialValues} {...form} />;
    if (path === "deposits add" || path === "bank deposit") return <BoundFinanceForm path={path} context={context} initialValues={initialValues} {...form} />;
    if (path === "mail send" || path === "nation set rank") return <BoundNationWriteForm path={path} context={context} initialValues={initialValues} {...form} />;
    return <p role="alert">Action unavailable for this selection.</p>;
}

// Shared typed editor: new subject roles do not introduce dedicated treaty,
// coalition or war forms. Only the fixed roles and actual remaining choices differ.
function BoundSubjectForm({ path, context, initialValues, ...form }: FormProps) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const client = useQueryClient();
    const binding = useMemo(() => contextualBinding(path, context), [path, context]);
    const registered = session?.guild_alliances ?? EMPTY_ALLIANCES;
    const treaty = path.startsWith("alliance treaty ") && isBoundNationWrite(path);
    const write = isBoundNationWrite(path);
    const [uncertain, setUncertain] = useState(false);
    const [offerAttempted, setOfferAttempted] = useState(false);
    const actors = useMemo(() => {
        const ids = context.kind === "alliances" ? context.ids : context.kind === "alliance" ? [context.id] : [];
        return registered.filter(id => !ids.includes(id));
    }, [registered, context]);
    const initial = useMemo(() => ({
        ...initialValues, ...binding,
        ...(treaty && actors.length === 1 ? { actingAlliance: `AA:${actors[0]}` } : {}),
    }), [initialValues, binding, treaty, actors]);
    const visible = useCallback((arg: Argument) => !binding?.[arg.name] &&
        !(path === "stats_war warcost" && arg.name === "reimburse"), [binding, path]);
    const draftError = useCallback((values: Record<string, string | string[]>) =>
        offerAttempted && !uncertain ? "Reopen the action to send another offer." : subjectActionDraftError(path, context, values, registered), [path, context, registered, offerAttempted, uncertain]);
    const actorPicker = useCallback((arg: Argument, value: string, setValue: (value: string) => void) => {
        if (!treaty || arg.name !== "actingAlliance") return undefined;
        return <ActingAllianceSelect value={value} setValue={setValue} choices={actors.map(id => ({value: `AA:${id}`, label: session?.guild_alliances_names?.[registered.indexOf(id)] ?? `Alliance #${id}`}))} />;
    }, [treaty, actors, registered, session?.guild_alliances_names]);
    const readback = useCallback((result: Parameters<typeof shouldReadback>[0]) => {
        if (shouldReadback(result)) {
            // Locutus reports mixed recipient outcomes as ordinary treaty-send output.
            // Never resend the whole already-reviewed set without choosing it again.
            if (path === "alliance treaty send") setOfferAttempted(true);
            if (treaty) void client.invalidateQueries({ queryKey: [CURRENT_TREATIES.endpoint.name] });
            if (path.startsWith("coalition ")) void client.invalidateQueries({ queryKey: [LIST_COALITIONS.endpoint.name] });
        }
        if (result?.status === "unknown" || (result?.status === "error" && shouldReadback(result))) setUncertain(true);
    }, [client, treaty, path]);
    const leadingFields = useCallback(() => <>{context.kind === "alliances" && <details className="text-sm" open={write}>
        <summary className="cursor-pointer font-medium">{context.ids.length} alliances</summary>
        <ul className="max-h-32 overflow-y-auto pl-4 list-disc">
            {context.ids.map((id, index) => <li key={id}>{context.names?.[index] ?? `Alliance #${id}`}</li>)}
        </ul>
    </details>}{path === "alliance treaty cancel" && <p className="text-sm">Cancel all treaties and pending offers with the selected {context.kind === "alliances" ? "alliances" : "alliance"}.</p>}
        {uncertain && <p role="alert" className="text-sm text-destructive">Outcome unconfirmed. Check the current state before trying again.</p>}</>, [context, path, uncertain, write]);
    const reviewBlock = useCallback(() => path === "stats_war warcost" ? "Review the recipient in war lookup before reimbursing." : "Open the related action separately before making another change.", [path]);
    if (!binding) return <p role="alert">Action unavailable for this subject.</p>;
    return <CommandDialogForm commandPath={path.split(" ") as AnyCommandPath} initialValues={initial} {...form}
        showCommandTitle={false} actionsLayout="sticky" filterArguments={visible} renderArgumentInput={actorPicker}
        visibleOptionalArguments={treaty ? ["actingAlliance"] : undefined}
        runLabel={write ? "Review" : path === "who" ? "View report" : nationActionLabel(path) ?? "Run"} confirmLabel={write ? nationActionLabel(path) ?? "Confirm" : undefined}
        draftError={draftError} runDisabled={scopePending || scopeUnavailable || uncertain || offerAttempted || (write && !session?.user_valid)}
        reviewBlock={write || path === "stats_war warcost" ? reviewBlock : undefined} readbackAllResults={write} onReadback={write ? readback : undefined}
        leadingFields={leadingFields} />;
}

function ActingAllianceSelect({value, setValue, choices}: {value: string; setValue: (value: string) => void; choices: readonly AlliancePositionChoice[]}) {
    const change = useCallback((event: ChangeEvent<HTMLSelectElement>) => setValue(event.currentTarget.value), [setValue]);
    return <Select value={value} aria-label="Acting alliance" onChange={change}>
        <option value="">Choose alliance…</option>
        {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </Select>;
}

const collectionAmountOptions = ["amount", "mailResults", "dm", "useApi"] as const;
const collectionReserveOptions = ["keepWarchestFactor", "rawsDays", "mailResults", "dm", "useApi"] as const;
const collectionModes = [{value: "amount", label: "Exact amounts"}, {value: "reserve", label: "Keep a reserve"}] as const;
const reserveFields = ["keepWarchestFactor", "rawsDays", "raws_days_by_resource", "keepPerCity", "keepTotal", "unitResources"];
const EMPTY_OPTIONS: readonly string[] = [];

const grantChoices: Record<string, { label: string; options: readonly { value: "False" | "True"; label: string }[] }> = {
    upTo: { label: "City goal", options: [{value: "False", label: "Additional"}, {value: "True", label: "Target"}] },
    onlySendMissingFunds: { label: "Send funds", options: [{value: "False", label: "Full cost"}, {value: "True", label: "Shortfall"}] },
    use_receiver_tax_account: { label: "Use receiver tax account", options: [{value: "False", label: "No"}, {value: "True", label: "Yes"}] },
    single_new_city: { label: "Infrastructure goal", options: [{value: "False", label: "All cities"}, {value: "True", label: "New city"}] },
    only_missing_units: { label: "Unit goal", options: [{value: "False", label: "Additional"}, {value: "True", label: "Target"}] },
    scale_per_city: { label: "Unit quantity", options: [{value: "False", label: "Per nation"}, {value: "True", label: "Per city"}] },
    is_additional_units: { label: "MMR goal", options: [{value: "False", label: "Target"}, {value: "True", label: "Additional"}] },
    is_new_city: { label: "Build goal", options: [{value: "False", label: "Existing"}, {value: "True", label: "New city"}] },
    research_from_zero: { label: "Research starting point", options: [{value: "False", label: "Current"}, {value: "True", label: "Zero"}] },
};

function renderGrantChoice(arg: Argument, value: string, setValue: (value: string) => void) {
    const choice = grantChoices[arg.name];
    if (!choice || arg.arg.type !== "boolean") return undefined;
    return <CompactSegmentedControl ariaLabel={choice.label} value={value.toLowerCase() === "true" ? "True" : "False"} options={choice.options} onChange={setValue} />;
}

function BoundGrantForm({ path, context, initialValues, ...form }: FormProps & { path: GrantSetPath }) {
    const [attempted, setAttempted] = useState(false);
    const { session, scopePending, scopeUnavailable } = useSession();
    const generation = useScopeGeneration();
    const client = useQueryClient();
    const count = context.kind === "selected" ? new Set(context.ids).size : 0;
    const values = useMemo(() => {
        const binding = contextualWriteBinding(path, context);
        if (!binding || !count) return null;
        const draft = Object.fromEntries(Object.entries(initialValues).filter(([key]) => editableGrantArgument(path, key, count)));
        // These required primitive Booleans have no backend default. Show the
        // chosen ordinary baseline immediately, rather than submit an omission.
        if (path === "grant unit") {
            draft.scale_per_city ??= "False";
            draft.only_missing_units ??= "False";
        }
        if (path === "grant build") draft.is_new_city ??= "False";
        if (path === "grant consumption") for (const key of ["soldier_attacks", "tank_attacks", "airstrikes", "naval_attacks"]) draft[key] ??= "0";
        return { ...draft, ...binding };
    }, [path, context, initialValues, count]);
    const editable = useCallback((arg: Argument) => editableGrantArgument(path, arg.name, count), [path, count]);
    const multiAlliance = (session?.guild_alliances?.length ?? 0) > 1;
    const options = useMemo(() => [...grantSetGoals[path].options, ...grantFundingOptions, ...(multiAlliance ? ["offshore_account"] : [])], [path, multiAlliance]);
    const draftError = useCallback((output: Record<string, string | string[]>) =>
        attempted ? "Close and choose recipients before another grant." : contextualWriteDraftError(path, context, output), [path, context, attempted]);
    const review = useCallback((result: Parameters<typeof contextualWriteReviewBlock>[2], output: Record<string, string | string[]>) =>
        contextualWriteReviewBlock(path, context, result, output), [path, context]);
    const readback = useCallback((result: Parameters<typeof shouldReadback>[0]) => {
        if (!result || generation !== getScopeGeneration() || isScopeTransitioning() || !shouldReadback(result)) return;
        const transferReported = result.status === "unknown" || !!result.interruption || result.messages.some(frame => {
            if (frame.files && typeof frame.files === "object" && "transfer-results.csv" in frame.files) return true;
            return Array.isArray(frame.embeds) && frame.embeds.some(embed => typeof embed?.description === "string" && /\*\*Status:\*\*/.test(embed.description));
        });
        if (!transferReported) return;
        // A new draft using the unchanged checked population could repay the
        // successful rows of a mixed outcome. Return to the selection first.
        setAttempted(true);
        void client.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void client.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
    }, [client, generation]);
    const leadingFields = useCallback<NonNullable<CommandDialogFormProps<AnyCommandPath>["leadingFields"]>>(({ output }) => <>
        {context.kind === "selected" && <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Recipients ({count})</summary>
            <ul className="max-h-32 overflow-auto space-y-0.5 py-1 pl-4">
                {context.ids.map((id, index) => <li key={id}>{context.names?.[index] ?? `Nation #${id}`}</li>)}
            </ul>
        </details>}
        {grantGoalHint(path, output) && <p className="text-xs text-muted-foreground">{grantGoalHint(path, output)}</p>}
        {!output.nation_account && !output.offshore_account && !output.tax_account && String(output.use_receiver_tax_account).toLowerCase() !== "true" &&
            <p className="text-xs text-muted-foreground">Default funding account.</p>}
    </>, [path, context, count]);
    if (!values) return <p role="alert">Action unavailable for this selection.</p>;
    return <CommandDialogForm {...form} commandPath={path.split(" ") as AnyCommandPath} initialValues={values}
        showCommandTitle={false} autoFocusFirstField actionsLayout="sticky"
        runLabel="Review grant" filterArguments={editable} renderArgumentInput={renderGrantChoice} visibleOptionalArguments={options}
        draftError={draftError} reviewBlock={review} renderDecisionBody={renderGrantBulkReview} onReadback={readback}
        runDisabled={scopePending || scopeUnavailable} leadingFields={leadingFields} />;
}

function BoundFinanceForm({ path, context, initialValues, ...form }: FormProps) {
    const correction = path === "deposits add";
    const [collectionMode, setCollectionMode] = useState<"amount" | "reserve">(() =>
        reserveFields.some(field => initialValues[field]) ? "reserve" : "amount");
    const { scopePending, scopeUnavailable } = useSession();
    const generation = useScopeGeneration();
    const client = useQueryClient();
    const values = useMemo(() => {
        const binding = contextualWriteBinding(path, context);
        if (!binding) return null;
        const draft = { ...initialValues };
        delete draft.force;
        delete draft.apiKey;
        delete draft.sheetAmounts;
        return { ...draft, ...binding };
    }, [path, context, initialValues]);
    const editable = useCallback((arg: Argument) =>
        !["force", "apiKey", "sheetAmounts", correction ? "accounts" : "nations"].includes(arg.name), [correction]);
    const draftError = useCallback((output: Record<string, string | string[]>) =>
        contextualWriteDraftError(path, context, output), [path, context]);
    const review = useCallback((result: Parameters<typeof contextualWriteReviewBlock>[2], output: Record<string, string | string[]>) =>
        contextualWriteReviewBlock(path, context, result, output), [path, context]);
    const readback = useCallback((result: Parameters<typeof shouldReadback>[0]) => {
        if (!result || generation !== getScopeGeneration() || isScopeTransitioning() || !shouldReadback(result)) return;
        // Delivery instructions do not change a recorded balance. Refresh only
        // after a ledger write or an actual reported API attempt.
        if (!correction && !result.messages.some(frame => typeof frame.content === "string" && /\*\*api\*\*:/i.test(frame.content))) return;
        void client.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void client.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
    }, [client, generation, correction]);

    const leadingFields = useCallback(() => <div className="space-y-1 text-xs">
        {context.kind === "selected" && <details>
            <summary className="cursor-pointer font-medium">{correction ? "Accounts" : "Nations"} ({context.ids.length})</summary>
            <ul className="max-h-32 overflow-auto space-y-0.5 py-1 pl-4">
                {context.ids.map((id, i) => <li key={id}>{context.names?.[i] ?? `Nation #${id}`}</li>)}
            </ul>
        </details>}
        {correction ? <p className="text-muted-foreground">Change the recorded balance of each account. Use negative amounts to subtract.</p> : <>
            <CompactSegmentedControl ariaLabel="Collection method" value={collectionMode} options={collectionModes} onChange={setCollectionMode} />
            <p className="text-muted-foreground">{collectionMode === "amount" ? "Amount per nation, limited by stockpile." : "Keep the largest reserve per resource."} Deposit links by default.</p>
        </>}
    </div>, [context, correction, collectionMode]);
    if (!values) return <p role="alert">Action unavailable for this selection.</p>;
    return <CommandDialogForm {...form} commandPath={path.split(" ") as AnyCommandPath} initialValues={values}
        showCommandTitle={false} autoFocusFirstField actionsLayout="sticky"
        runLabel={correction ? "Review adjustment" : "Review collection"}
        filterArguments={editable} visibleOptionalArguments={correction ? EMPTY_OPTIONS : collectionMode === "amount" ? collectionAmountOptions : collectionReserveOptions}
        draftError={draftError} reviewBlock={review} onReadback={readback}
        runDisabled={scopePending || scopeUnavailable} leadingFields={leadingFields} />;
}

function BoundNationWriteForm({ path, context, initialValues, ...form }: FormProps) {
    const isRank = path === "nation set rank";
    const { session } = useSession();
    const allianceId = context.kind === "nation" ? context.allianceId : undefined;
    const registered = session?.guild_alliances ?? EMPTY_ALLIANCES;
    const generation = useScopeGeneration();
    const client = useQueryClient();
    const validAlliance = !!allianceId && registered.includes(allianceId);
    const rankPermission = usePermission(["nation", "set", "rank"], { enabled: isRank && validAlliance });
    const subjectId = context.kind === "nation" ? context.id : undefined;
    const subjectQuery = useQuery({ ...bulkQueryOptions(TABLE.endpoint, {
        type: "DBNation", selection_str: `nation:${subjectId}`, columns: positionColumns,
    }, false), enabled: isRank && validAlliance && !!subjectId, refetchOnMount: "always", staleTime: 0 });
    const table = subjectQuery.data?.data;
    const subjectRow = table?.cells?.length === 2 && positionColumns.every((column, i) => table.cells[0]?.[i] === column)
        && !table.errors?.length && table.cells[1]?.[0] === subjectId && Number.isInteger(table.cells[1]?.[1])
        && Number.isInteger(table.cells[1]?.[2]) && Number.isInteger(table.cells[1]?.[3]) ? table.cells[1] : undefined;
    const positions = useQuery({ ...bulkQueryOptions(INPUT_OPTIONS.endpoint, { type: "DBAlliancePosition" }, false),
        enabled: isRank && validAlliance });
    const choices = useMemo(() => alliancePositionChoices(positions.data?.data ?? undefined, allianceId, registered),
        [positions.data, allianceId, registered]);
    const currentPositionValue = subjectRow ? `${subjectRow[1]}:${subjectRow[3]}` : undefined;
    const currentPositionLabel = choices.find(choice => choice.value === currentPositionValue)?.label
        ?? (subjectRow ? rankNames[subjectRow[2]] : undefined);
    const values = useMemo(() => {
        const binding = contextualWriteBinding(path, context);
        if (!binding) return null;
        const draft = { ...initialValues };
        delete draft.force;
        delete draft.apiKey;
        return { ...draft, ...binding };
    }, [path, context, initialValues]);

    const editable = useCallback((arg: Argument) =>
        !["force", "apiKey", isRank ? "nation" : "nations", ...(isRank ? ["position"] : [])].includes(arg.name), [isRank]);
    const draftError = useCallback((output: Record<string, string | string[]>) => {
        const error = contextualWriteDraftError(path, context, output);
        if (error) return error;
        if (isRank && rankPermission.isFetching) return "Checking permission…";
        if (isRank && rankPermission.permission?.success !== true) return rankPermission.error || "Position change permission unavailable.";
        if (isRank && subjectQuery.isFetching) return "Checking current position…";
        if (isRank && (!subjectRow || subjectQuery.isError)) return "Current position unavailable.";
        if (isRank && subjectRow?.[1] !== allianceId) return "This nation has changed alliances. Refresh the roster.";
        if (isRank && (!validAlliance || positions.isError || positions.isFetching)) return "Alliance positions are unavailable.";
        if (isRank && !choices.some(choice => choice.value === output.position)) return "Choose an alliance position.";
        if (isRank && output.position === currentPositionValue) return "Already in this position.";
        return undefined;
    }, [path, context, isRank, validAlliance, positions.isError, positions.isFetching, choices, subjectQuery.isFetching, subjectQuery.isError, subjectRow, allianceId, currentPositionValue, rankPermission.isFetching, rankPermission.permission?.success, rankPermission.error]);
    const review = useCallback((result: Parameters<typeof contextualWriteReviewBlock>[2], output: Record<string, string | string[]>) =>
        contextualWriteReviewBlock(path, context, result, output), [path, context]);
    const readback = useCallback(() => {
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        // Refresh cached nation tables, including active roster and profile,
        // even after a rank error (Discord work may already have been queued).
        void client.invalidateQueries({ queryKey: [TABLE.endpoint.name], predicate: query =>
            (query.queryKey[1] as { type?: string } | undefined)?.type === "DBNation" });
    }, [client, generation]);

    const refetchSubject = subjectQuery.refetch;
    const refetchPositions = positions.refetch;
    const retrySubject = useCallback(() => { void refetchSubject(); }, [refetchSubject]);
    const retryPositions = useCallback(() => { void refetchPositions(); }, [refetchPositions]);
    const leadingFields = useCallback<NonNullable<CommandDialogFormProps<AnyCommandPath>["leadingFields"]>>(
        ({ output, setOutput }) => isRank ? <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {currentPositionLabel && <span className="text-muted-foreground">Current: {currentPositionLabel}</span>}
                <label htmlFor="contextual-position" className="font-medium">New position</label>
                <RankPositionSelect value={typeof output.position === "string" ? output.position : ""}
                    disabled={rankPermission.permission?.success !== true || positions.isFetching || positions.isError || !choices.length || !subjectRow || subjectRow[1] !== allianceId || subjectQuery.isFetching}
                    choices={choices} setOutput={setOutput} />
            </div>
            {String(output.doNotUpdateDiscord ?? "").toLowerCase() !== "true" &&
                <p className="text-xs text-muted-foreground">Discord roles may change before P&amp;W confirms the position.</p>}
            {(subjectQuery.isError || (!subjectQuery.isFetching && !subjectRow)) && <button type="button" className="text-sm text-primary underline" onClick={retrySubject}>Retry current position</button>}
            {positions.isError && <button type="button" className="text-sm text-primary underline" onClick={retryPositions}>Retry loading positions</button>}
        </> : <>
            {context.kind === "selected" && <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Recipients ({context.ids.length})</summary>
                <ul className="max-h-32 overflow-auto space-y-0.5 py-1 pl-4">
                    {context.ids.map((id, index) => <li key={id}>{context.names?.[index] ?? `Nation #${id}`}</li>)}
                </ul>
            </details>}
            {String(output.sendFromGuildAccount ?? "").toLowerCase() !== "true" &&
                <p className="text-xs text-muted-foreground">Default sender: your registered account, then the guild account if permitted.</p>}
        </>,
        [isRank, currentPositionLabel, rankPermission.permission?.success, positions.isFetching, positions.isError, choices,
            subjectRow, allianceId, subjectQuery.isFetching, subjectQuery.isError, retrySubject, retryPositions, context]);

    if (!values || (isRank && context.kind !== "nation")) return <p role="alert">Action unavailable for this selection.</p>;

    return <CommandDialogForm {...form} commandPath={path.split(" ") as AnyCommandPath} initialValues={values}
        showCommandTitle={false} autoFocusFirstField={!isRank} actionsLayout="sticky"
        runLabel={isRank ? "Change position" : "Review mail"}
        confirmLabel={isRank ? "Confirm change" : undefined}
        readbackAllResults={isRank}
        filterArguments={editable} visibleOptionalArguments={isRank ? rankOptions : mailOptions}
        draftError={draftError} reviewBlock={review} onReadback={isRank ? readback : undefined}
        leadingFields={leadingFields}
    />;
}

function RankPositionSelect({ value, disabled, choices, setOutput }: {
    value: string;
    disabled: boolean;
    choices: AlliancePositionChoice[];
    setOutput: (key: string, value: string) => void;
}) {
    const change = useCallback((event: ChangeEvent<HTMLSelectElement>) => setOutput("position", event.target.value), [setOutput]);
    return <Select id="contextual-position" value={value} className="max-w-full min-w-40" disabled={disabled} onChange={change}>
        <option value="">Choose position…</option>
        {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </Select>;
}
