import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CommandDialogForm, { type CommandDialogFormProps } from "./CommandDialogForm";
import { BALANCE, BANK_ACCESS, RECORDS } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import CommandDialogButton from "./CommandDialogButton";
import BankBlockerActions from "./BankBlockerActions";
import { econAllianceAccounts, bankRemedies } from "./bankResolution";
import { shouldReadback, type CommandActionResult } from "./useCommandExecution";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import type { Argument } from "@/utils/Command";
import { memberTransferDraftError, memberTransferHiddenFields, memberTransferInitialValues, memberTransferReviewBlock, memberTransferSourceFields, type MemberTransferRecipient } from "./memberTransferContext";

const transferCommand: ["transfer", "resources"] = ["transfer", "resources"];
const editableArgument = (arg: Argument) => !memberTransferHiddenFields.has(arg.name);
const selectedAlliance = (value: string | string[] | undefined) => typeof value === "string" ? /^(?:(?:aa|alliance):)?(\d+)$/i.exec(value.trim())?.[1] : undefined;

export default function MemberTransferForm({ recipient, initialValues, ...form }: {
    recipient: MemberTransferRecipient;
    initialValues?: Record<string, string>;
} & Pick<CommandDialogFormProps<typeof transferCommand>, "onOutputChange" | "onRequestBack" | "backHint" | "shellHint">) {
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const { session, scopePending, scopeUnavailable } = useSession();
    const access = useQuery({ ...bulkQueryOptions(BANK_ACCESS.endpoint, {}), enabled: !!session?.guild && !scopePending && !scopeUnavailable, staleTime: 0, refetchOnMount: "always", retry: false });
    const accounts = useMemo(() => econAllianceAccounts(scopePending || scopeUnavailable ? undefined : access.data?.data?.access, session), [access.data?.data, session, scopePending, scopeUnavailable]);
    const corporateAccount = !scopePending && !scopeUnavailable && session?.guild && session.guild_alliances?.length === 0 && access.data?.data?.access?.[session.guild] === 0 ? session.guild : undefined;
    const accessError = access.error?.message ?? access.data?.error;
    const [blockers, setBlockers] = useState<string[]>([]);
    const values = useMemo(() => {
        const binding = memberTransferInitialValues(recipient);
        if (!binding) return null;
        const draft = { ...initialValues };
        delete draft.force;
        delete draft.calling_command;
        return { ...draft, ...binding };
    }, [initialValues, recipient]);
    const draftError = useCallback((output: Record<string, string | string[]>) => {
        if (output.offshore_account && !accounts.some(account => account.id === selectedAlliance(output.offshore_account))) return "Choose an available offshore account.";
        return memberTransferDraftError(output, recipient);
    }, [recipient, accounts]);
    const readback = useCallback((result: CommandActionResult) => {
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        if (result.status !== "action" && result.status !== "unknown" && !result.interruption) {
            const messages = result.messages.flatMap(frame => {
                const embeds = [...(Array.isArray(frame.embeds) ? frame.embeds : []), ...(frame.embed ? [frame.embed] : [])];
                const descriptions = embeds.flatMap(embed => embed && typeof embed === "object" && "description" in embed ? [embed.description] : []);
                return [frame.content, frame.description, frame.error, ...descriptions].filter((value): value is string => typeof value === "string");
            });
            setBlockers(bankRemedies(messages, session?.guild).length ? messages : []);
        } else setBlockers([]);
        if (!shouldReadback(result)) return;
        // Source ledgers can differ from the receiver. Mark only cached bank
        // reads stale and refresh active ones; never scan the roster or issue
        // a request per nation.
        void client.invalidateQueries({ queryKey: [BALANCE.endpoint.name] });
        void client.invalidateQueries({ queryKey: [RECORDS.endpoint.name] });
    }, [client, generation, session?.guild]);

    if (!values) return <p role="alert" className="text-sm text-destructive">Transfer action unavailable for this nation.</p>;

    return <><CommandDialogForm {...form} commandPath={transferCommand} initialValues={values}
        showCommandTitle={false} autoFocusFirstField actionsLayout="sticky"
        runLabel="Review transfer" filterArguments={editableArgument}
        visibleOptionalArguments={memberTransferSourceFields}
        draftError={draftError} reviewBlock={memberTransferReviewBlock} onReadback={readback} readbackAllResults
        runDisabled={scopePending || scopeUnavailable}
        renderArgumentInput={(arg, value, setValue) => {
            if (arg.name !== "offshore_account") return undefined;
            const selected = selectedAlliance(value);
            const available = accounts.find(account => account.id === selected);

            return <div className="space-y-1 min-w-0">
                {accounts.length > 0 || value ? <div className="flex flex-wrap items-center gap-1.5">
                    <select aria-label="Offshore account" className="flex-1 min-w-40 rounded-md border border-input bg-background h-7 px-2 text-sm pointer-coarse:min-h-9"
                        value={available?.id ?? (value ? "unavailable" : "")} onChange={event => setValue(event.target.value ? `aa:${event.target.value}` : "")}>
                        <option value="">No explicit account</option>
                        {value && !available && <option value="unavailable" disabled>Account unavailable</option>}
                        {accounts.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}
                    </select>
                    {available && <CommandDialogButton title={`Check ${available.label} account`} commandPath={["deposits", "check"]}
                        initialValues={{ nationOrAllianceOrGuild: `aa:${available.id}` }} size="sm" variant="outline">Check account</CommandDialogButton>}
                </div> : corporateAccount ? <div className="flex flex-wrap items-center gap-2 text-sm"><span>{session?.guild_name || "Server account"}</span>
                    <CommandDialogButton title="Check server account" commandPath={["deposits", "check"]}
                        initialValues={{ nationOrAllianceOrGuild: `guild:${corporateAccount}` }} size="sm" variant="outline">Check account</CommandDialogButton>
                    </div> : access.isFetching ? <span className="text-xs text-muted-foreground">Loading bank accounts…</span> : !accessError ? <span className="text-xs text-muted-foreground">No alliance account available</span> : null}
                {accessError && <><div className="flex flex-wrap items-center gap-1 text-xs"><span role="alert">{accessError}</span>
                    <Button size="sm" variant="ghost" onClick={() => void access.refetch()}>Refresh bank access</Button></div>
                    <BankBlockerActions messages={[accessError]} /></>}
            </div>;
        }} />
        <BankBlockerActions messages={blockers} knownNation={recipient} /></>;
}
