import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { useSession } from "@/components/api/SessionContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import AnnouncementPublish, { ANNOUNCE_COMMAND, exactAnnouncementAudience } from "./AnnouncementPublish";
import { announcementRouteScope } from "./announcementState";

/** Context action for a complete checked-nation set, not the visible rows. */
export function SelectedAnnouncementButton({ ids, disabled }: { ids: readonly number[]; disabled?: boolean }) {
    const { session, scopePending } = useSession();
    const scope = announcementRouteScope(session);
    const generation = useScopeGeneration();
    const audience = exactAnnouncementAudience(ids);
    const { permission } = usePermission(ANNOUNCE_COMMAND, { enabled: Boolean(scope && !scopePending) });
    const authorized = Boolean(scope && !scopePending && permission?.success);
    const [snapshot, setSnapshot] = useState<{ ids: readonly number[]; audience: string; scope: string; generation: number } | null>(null);
    const [busy, setBusy] = useState(false);
    const open = snapshot !== null && !disabled && audience === snapshot.audience &&
        snapshot.scope === scope && snapshot.generation === generation;
    useEffect(() => {
        if (snapshot && !open) {
            setSnapshot(null);
            setBusy(false);
        }
    }, [snapshot, open]);

    function changeOpen(next: boolean) {
        if (!next) {
            if (!busy) setSnapshot(null);
        } else if (!disabled && audience && scope && authorized && generation === getScopeGeneration() && !isScopeTransitioning()) {
            setSnapshot({ ids: [...ids], audience, scope, generation });
            setBusy(false);
        }
    }

    if (!authorized && !open) return null;
    return <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger asChild>
            <Button type="button" size="sm" variant="outline" className="pointer-coarse:min-h-9" disabled={disabled || !audience}>
                <Megaphone className="size-3.5" aria-hidden="true" /> Announce
            </Button>
        </DialogTrigger>
        {open && snapshot && <DialogContent aria-describedby={undefined} showCloseButton={false}
            className="max-h-[calc(100dvh-1rem)] overflow-y-auto border-0 p-0 sm:w-[calc(100vw-2rem)] sm:max-w-[min(96vw,1280px)] sm:max-h-[calc(100dvh-2rem)] sm:overflow-y-auto [&>section]:mb-0"
            onPointerDownOutside={event => event.preventDefault()}
            onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
            <DialogTitle className="sr-only">New announcement</DialogTitle>
            <AnnouncementPublish initialAudience={snapshot.ids} guildName={session?.guild_name ?? session?.guild ?? ""}
                authorized={authorized} onBusyChange={setBusy} onClose={() => changeOpen(false)} />
        </DialogContent>}
    </Dialog>;
}
