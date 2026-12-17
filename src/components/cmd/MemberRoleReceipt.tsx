import { useDialog } from "@/components/layout/DialogContext";
import { RenderResponse, type CommandActionResult, type useCommandExecution } from "./useCommandExecution";

/** Parse once for a group result; exact username lines preserve the existing
 * ambiguity fence and avoid scanning the whole receipt for every member. */
export function memberRoleReceiptLines(result: CommandActionResult | undefined): ReadonlySet<string> {
    return new Set(result?.messages.flatMap(message => typeof message.content === "string" ?
        message.content.split(/\r?\n/).map(line => line.trim()) : []));
}

// The mask command calls RateLimitUtil.queue before returning these lines.
// A receipt is not evidence that Discord has applied a change.
export function memberRoleResult(result: CommandActionResult | undefined, current: boolean | undefined, add: boolean,
    username: string, uniqueUsername = true, previous?: boolean, assignable = false, lines = memberRoleReceiptLines(result)): string {
    if (!result || typeof current !== "boolean") return "Unable to verify";
    if (current === add) return previous === add ? add ? "Already present" : "Already absent" : add ? "Added" : "Removed";
    const expected = username + (add ? ": Added role to member" : ": Removed role from member");
    const queued = uniqueUsername && (assignable ? [...lines].some(line => add ? /^Added .+ to .+$/.test(line) : /^Removed .+ from .+$/.test(line)) : lines.has(expected));
    return queued ? "Pending" : "Unable to verify";
}

export function roleResultTone(status: string) {
    if (status === "Added" || status === "Removed") return "font-medium text-green-700 dark:text-green-300";
    if (status === "Pending" || status === "Unable to verify") return "text-amber-700 dark:text-amber-300";
    return "text-muted-foreground";
}

export function MemberRoleReceipt({ execution }: { execution: ReturnType<typeof useCommandExecution> }) {
    const { showDialog } = useDialog();
    if (!execution.messages.length && !execution.latestResult) return null;
    const rejection = execution.latestResult?.message;
    return <>
        {(execution.latestResult?.status === "error" || rejection?.startsWith("No permission to assign") || rejection?.includes("ASSIGNABLE_ROLES")) && rejection &&
            <p role="alert" className="text-sm text-destructive break-words">{rejection}</p>}
        {execution.latestResult?.interruption && <p role="alert" className="text-sm text-destructive">Response interrupted. Check roles before retrying.</p>}
        <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Command receipt</summary>
            <div className="mt-1"><RenderResponse key={execution.runId} jsonArr={execution.messages} result={execution.latestResult} pending={execution.isPending} showDialog={showDialog} commandsDisabled/></div>
        </details>
    </>;
}
