import { useSession } from "@/components/api/SessionContext";
import GrowthCostsButton from "./GrowthCostsButton";
import { growthCommandDraft, isGrowthCostCommand } from "./growthCostModel";

/** Independent known-nation alternative to a literal calculator's hypothetical inputs. */
export default function GrowthCommandAction({ command, values, disabled }: {
    command: string; values: Record<string, string | string[]>; disabled?: boolean;
}) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const nationId = Number(session?.nation);
    if ((!isGrowthCostCommand(command) && command !== "project cost" && command !== "research cost") || !session?.nation_valid || !Number.isSafeInteger(nationId) ||
        nationId <= 0 || scopePending || scopeUnavailable) return null;
    const draft = isGrowthCostCommand(command) ? growthCommandDraft(command, values) :
        {startKind: command === "project cost" ? "project" as const : "research" as const, initialValues: values};
    return <GrowthCostsButton nationId={nationId} {...draft} variant="outline"
        data-growth-command-action="" className="shrink-0 [@media(pointer:coarse)]:h-10" disabled={disabled}>Use my nation</GrowthCostsButton>;
}
