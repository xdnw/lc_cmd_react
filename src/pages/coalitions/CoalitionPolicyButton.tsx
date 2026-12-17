import { lazy, Suspense } from "react";
import Loading from "@/components/ui/loading";
import { useSession } from "@/components/api/SessionContext";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { useScopeGeneration } from "@/lib/sessionScope";
import { alliancePolicyToken } from "./coalitionsDomain";

const ContextualCoalitions = lazy(() => import("./index").then(module => ({ default: module.ContextualCoalitions })));

export function useAlliancePolicyAction({ id, name, onOpen, onPolicyReadback }: { id: number; name: string; onOpen?: () => void; onPolicyReadback?: () => void }) {
    const { session, scopeVersion, scopePending, scopeUnavailable } = useSession();
    const generation = useScopeGeneration();
    const { showDialog } = useDialog();
    if (!alliancePolicyToken(id) || !session?.guild || scopePending || scopeUnavailable) return null;
    const subject = { id, name: name.trim() || `Alliance ${id}` };
    return () => {
        onOpen?.();
        showDialog(`Alliance policy — ${subject.name}`,
            <Suspense fallback={<Loading variant="ripple" />}><ContextualCoalitions subject={subject} scopeVersion={scopeVersion} generation={generation} onPolicyReadback={onPolicyReadback} /></Suspense>,
            { openInNewTab: true, focusNewTab: true, replaceActive: false });
    };
}

export default function CoalitionPolicyButton(props: { id: number; name: string; onOpen?: () => void; onPolicyReadback?: () => void }) {
    const open = useAlliancePolicyAction(props);
    if (!open) return null;
    return <Button type="button" variant="ghost" size="sm" className="text-primary pointer-coarse:min-h-9"
        aria-label={`Alliance policy: ${props.name.trim() || `Alliance ${props.id}`}`} onClick={open}>Alliance policy</Button>;
}
