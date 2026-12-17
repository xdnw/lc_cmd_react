import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import ContextPreservingLink from "@/components/layout/ContextPreservingLink";
import { useDialog } from "@/components/layout/DialogContext";
import { useSession } from "@/components/api/SessionContext";
import { BALANCE, BANK_ACCESS, RECORDS } from "@/lib/endpoints";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import CommandDialogForm from "./CommandDialogForm";
import { bankRemedies, type BankRemedy } from "./bankResolution";

const unlock: ["bank", "unlocktransfers"] = ["bank", "unlocktransfers"];
const convert: ["deposits", "convert"] = ["deposits", "convert"];
const limit: ["bank", "limits", "settransferlimit"] = ["bank", "limits", "settransferlimit"];
const offshore: ["offshore", "add"] = ["offshore", "add"];

function RemedyCommand({ remedy, knownNation }: { remedy: Exclude<BankRemedy, { kind: "setting" | "roles" }>; knownNation?: { id: number; name: string } }) {
    const { showDialog } = useDialog();
    const { session } = useSession();
    const client = useQueryClient();
    const generation = useScopeGeneration();
    const path = remedy.kind === "unlock" ? unlock : remedy.kind === "convert" ? convert : remedy.kind === "limit" ? limit : offshore;
    const { permission, isFetching } = usePermission(path);
    const readback = () => {
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        for (const endpoint of [BALANCE, BANK_ACCESS, RECORDS]) void client.invalidateQueries({ queryKey: [endpoint.endpoint.name] });
    };
    if (isFetching || !permission?.success) return null;
    const label = remedy.kind === "unlock" ? "Unlock transfers" : remedy.kind === "convert" ? "Convert deposits" : remedy.kind === "limit" ? "Change banker limit" : "Configure offshore";
    function open() {
        if (generation !== getScopeGeneration() || isScopeTransitioning()) return;
        if (remedy.kind === "offshore") {
            showDialog(label, <CommandDialogForm commandPath={offshore} initialValues={{}} showCommandTitle={false} onReadback={readback} />, { openInNewTab: true });
        } else if (remedy.kind === "unlock") {
            const target = remedy.target;
            const name = target.startsWith("nation:") ? (knownNation && target === `nation:${knownNation.id}` ? knownNation.name : `Nation #${target.slice(7)}`) : (session && target === `guild:${session.guild}` ? session.guild_name || "Server account" : `Server #${target.slice(6)}`);
            showDialog(`Unlock transfers · ${name}`, <CommandDialogForm commandPath={unlock} showCommandTitle={false}
                initialValues={{ nationOrAllianceOrGuild: target }} filterArguments={arg => arg.name !== "unlockAll" && arg.name !== "nationOrAllianceOrGuild"}
                draftError={values => values.nationOrAllianceOrGuild !== target || values.unlockAll ? "Reopen the targeted unlock." : undefined}
                runLabel="Review unlock" confirmLabel="Unlock transfers" onReadback={readback} />, { openInNewTab: true });
        } else {
            const target = `nation:${remedy.nation}`;
            const commandPath = remedy.kind === "convert" ? convert : limit;
            const name = knownNation && remedy.nation === String(knownNation.id) ? knownNation.name : `Nation #${remedy.nation}`;
            showDialog(`${label} · ${name}`, <CommandDialogForm commandPath={commandPath} showCommandTitle={false}
                initialValues={{ nations: target }} filterArguments={arg => arg.name !== "nations"}
                draftError={values => values.nations !== target ? "Reopen this action for the intended nation." : undefined}
                runLabel={remedy.kind === "convert" ? "Review conversion" : "Set limit"}
                confirmLabel={remedy.kind === "limit" ? "Confirm limit" : undefined} onReadback={readback} />, { openInNewTab: true });
        }
    }
    return <Button type="button" size="sm" variant="outline" className="pointer-coarse:min-h-9" onClick={open}>{label}</Button>;
}

/** The original result remains visible; these are deliberate continuations. */
export default function BankBlockerActions({ messages, knownNation }: { messages: readonly string[]; knownNation?: { id: number; name: string } }) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const remedies = bankRemedies(messages, session?.guild);
    if (!remedies.length || scopePending || scopeUnavailable || !session?.guild) return null;
    return <div className="flex flex-wrap items-center gap-1.5">
        {remedies.map(remedy => remedy.kind === "roles" ? <Button key="roles" size="sm" variant="outline" className="pointer-coarse:min-h-9" asChild><ContextPreservingLink to="/server/roles" target="_blank" rel="noreferrer">Role aliases</ContextPreservingLink></Button> : remedy.kind === "setting" ?
            <Button key={remedy.key} variant="outline" size="sm" className="pointer-coarse:min-h-9" asChild>
                <ContextPreservingLink to={`/settings?focus=${remedy.key}`} target="_blank" rel="noreferrer">{remedy.label}</ContextPreservingLink>
            </Button> : <RemedyCommand key={JSON.stringify(remedy)} remedy={remedy} knownNation={knownNation} />)}
    </div>;
}
