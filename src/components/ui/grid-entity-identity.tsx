import type { MouseEvent, ReactNode } from "react";
import { ExternalLink } from "lucide-react";

function stopPropagation(event: MouseEvent) { event.stopPropagation(); }

/** A loaded entity's name and explicit game destination. Inspection/action
 * controls are supplied by the activity, using its already-known subject. */
export default function GridEntityIdentity({ kind, id, name, inspect, actions, gameLinkLabel, gameLinkInInspection = false }: {
    kind: "nation" | "alliance"; id: number; name: string;
    inspect?: ReactNode; actions?: ReactNode; gameLinkLabel?: string; gameLinkInInspection?: boolean;
}) {
    if (!Number.isSafeInteger(id) || id <= 0) return <span className="block truncate text-muted-foreground" title={name}>{name}</span>;
    const href = `https://politicsandwar.com/${kind}/id=${id}`;
    const label = gameLinkLabel ?? `Open ${name} in Politics & War`;
    return <div className="flex min-w-0 items-center gap-0.5" onClick={stopPropagation}>
        {inspect ? <div className="min-w-0 flex-1">{inspect}</div> : null}
        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}
            className={`inline-flex min-w-0 items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring hover:text-primary [@media(pointer:coarse)]:min-h-8 ${inspect && gameLinkInInspection ? "@max-[480px]/table:hidden" : ""} ${inspect ? "size-6 shrink-0 justify-center text-muted-foreground [@media(pointer:coarse)]:size-8" : "font-medium text-primary hover:underline"}`}>
            {!inspect && <span className="min-w-0 truncate">{name}</span>}
            <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
        </a>
        {actions}
    </div>;
}
