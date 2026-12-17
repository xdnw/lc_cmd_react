import { useState, type ReactNode } from "react";
import { ChevronRight, Plus, RefreshCw } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import ConfirmCommandActionButton from "@/components/cmd/ConfirmCommandActionButton";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { useScopeGeneration } from "@/lib/sessionScope";
import { alliancePolicyToken, COALITION_COMMANDS, type CoalitionRecord, type CoalitionSubject } from "./coalitionsDomain";

export function CoalitionScope({ scopeVersion, generation, children }: {scopeVersion: number; generation: number; children: ReactNode}) {
    const session = useSession();
    const currentGeneration = useScopeGeneration();
    if (session.scopeVersion !== scopeVersion || currentGeneration !== generation || !session.session?.guild || session.scopePending || session.scopeUnavailable) {
        return <p role="alert" className="text-sm">Server changed. Reopen coalition management.</p>;
    }
    return <>{children}</>;
}

/** Explain policy inputs, never compute a nation verdict from membership. */
export function coalitionPolicyHint(group: CoalitionRecord): string | undefined {
    switch (group.name.toLowerCase()) {
        case "allies": return "Protected from raids, subject to raid exceptions.";
        case "dnr": return "Do not raid, subject to raid exceptions.";
        case "dnr_active": return "DNR for nations active within 10,000 minutes.";
        case "dnr_member": return "DNR for members and applicants active within 10,000 minutes.";
        case "can_raid": case "enemies": return "Overrides DNR restrictions.";
        case "can_raid_inactive": return "Overrides DNR after more than 10,000 minutes inactive.";
        case "fa_first": return "Defensive war alerts may request peace before military action.";
        case "counter": return "May alert military command for attacks on applicants.";
        case "ignore_fa": return "Suppresses certain defensive FA alerts.";
        default: {
            const name = group.name.toLowerCase();
            const parts = name.split("_");
            const duration = parts[parts.length - 1];
            if (name.startsWith("dnr_") && duration && /^\\d+[a-z]+(?:\\d+[a-z]+)*$/.test(duration)) {
                return parts.length === 3 && parts[1] === "member"
                    ? `Member inactivity threshold: ${duration}.`
                    : `DNR for members; applicant inactivity threshold: ${duration}.`;
            }
            return undefined;
        }
    }
}

export function CoalitionSubjectAdd({ subject, scopeVersion, generation, onReadback }: {
    subject: CoalitionSubject; scopeVersion: number; generation: number; onReadback: () => void;
}) {
    const token = alliancePolicyToken(subject.id);
    if (!token) return null;
    return <CoalitionScope scopeVersion={scopeVersion} generation={generation}><CommandDialogForm commandPath={COALITION_COMMANDS.add}
        initialValues={{ alliances: token }} filterArguments={arg => arg.name !== "alliances"}
        draftError={values => values.alliances !== token ? "Alliance changed. Reopen alliance policy." : undefined}
        showCommandTitle={false} runLabel="Add to coalition" confirmLabel="Confirm add"
        readbackAllResults onReadback={onReadback} actionsLayout="sticky" /></CoalitionScope>;
}

export default function CoalitionPolicyContext({ subject, memberships, canAdd, canRemove, onInspect, onReadback, onRefresh, busy }: {
    subject: CoalitionSubject; memberships: readonly CoalitionRecord[];
    canAdd: boolean; canRemove: boolean; onInspect: (key: string) => void; onReadback: () => void; onRefresh: () => void; busy: boolean;
}) {
    const { session, scopeVersion } = useSession();
    const generation = useScopeGeneration();
    const { showDialog } = useDialog();
    const token = alliancePolicyToken(subject.id);
    const [reviewing, setReviewing] = useState<string | null>(null);
    const faName = session?.fa_server_name || (session?.fa_server ? `Server ${session.fa_server}` : undefined);
    const guildName = session?.guild_name || `Server ${session?.guild}`;
    if (!token) return null;
    const rows = memberships.map(group => ({ group, policy: coalitionPolicyHint(group) }))
        .sort((a, b) => Number(Boolean(b.policy)) - Number(Boolean(a.policy)));
    const openAdd = () => showDialog(`Add ${subject.name} to coalition`,
        <CoalitionSubjectAdd subject={subject} scopeVersion={scopeVersion} generation={generation} onReadback={onReadback} />,
        { openInNewTab: true, focusNewTab: true, replaceActive: false });
    return <section aria-label={`Coalition memberships of ${subject.name}`} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="min-w-0">
                <div className="text-xs text-muted-foreground">{faName && String(session?.fa_server) !== String(session?.guild)
                    ? <>{guildName} · FA: {faName}</> : guildName}</div>
                <div className="text-sm font-medium">Direct coalition memberships</div>
            </div>
            <div className="flex items-center gap-1">
                {canAdd && <Button size="sm" variant="outline" disabled={busy} onClick={openAdd} className="pointer-coarse:min-h-9">
                    <Plus className="size-3.5" /> Add to coalition
                </Button>}
                <Button size="iconSm" variant="ghost" aria-label="Refresh memberships" title="Refresh memberships" disabled={busy} onClick={onRefresh} className="pointer-coarse:size-9"><RefreshCw className="size-3.5" /></Button>
            </div>
        </div>
        {memberships.length > 0 ? <div className="divide-y rounded-md border">
            {rows.map(({group, policy}) => <div key={group.key} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
                <button type="button" onClick={() => onInspect(group.key)}
                    className="min-w-0 flex-1 rounded text-left focus-visible:outline-ring pointer-coarse:min-h-9" title={`Inspect ${group.name}`}>
                    <span className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">{group.name}<ChevronRight className="size-3 shrink-0" /></span>
                    {(policy || group.description) && <span className="block text-xs text-muted-foreground">{policy || group.description}</span>}
                </button>
                {canRemove && <ConfirmCommandActionButton command={COALITION_COMMANDS.remove}
                    args={{ coalitionName: group.name, alliances: token }}
                    label="Remove" confirmLabel={`Remove from ${group.name}?`}
                    isConfirming={reviewing === group.key} onConfirmingChange={value => setReviewing(value ? group.key : null)}
                    disabled={busy} showResultDialog onReadback={onReadback} resetOnComplete="non-error"
                    buttonVariant="ghost" buttonSize="sm" buttonClassName="pointer-coarse:min-h-9" classes="!m-0 !w-auto !px-2" />}
            </div>)}
        </div> : <div className="py-2 text-sm text-muted-foreground">No direct coalition memberships returned.</div>}
    </section>;
}
