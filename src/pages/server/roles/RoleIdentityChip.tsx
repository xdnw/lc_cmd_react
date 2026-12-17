import { useEffect, useState } from "react";
import { ChevronDown, Copy, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatDiscordRoleName, getRoleMention } from "./rolesDomain";

export function CopyableRoleChip({ roleId, roleNames, className, remove, duplicateName }: {
    roleId: string | number;
    roleNames?: Record<string, string> | null;
    className?: string;
    duplicateName?: boolean;
    remove?: { label: string; disabledReason?: string; onSelect: () => void };
}) {
    const [copied, setCopied] = useState(false);
    const id = String(roleId);
    const name = formatDiscordRoleName(id, roleNames);
    const label = duplicateName ? name + " · " + id.slice(-6) : name;
    const canCopy = typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function";
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 1200);
        return () => window.clearTimeout(timer);
    }, [copied]);
    const copy = () => {
        if (canCopy) void navigator.clipboard.writeText(getRoleMention(id)).then(() => setCopied(true)).catch(() => setCopied(false));
    };
    const classes = cn("inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-foreground transition hover:border-foreground/30 pointer-coarse:min-h-9", copied && "border-primary/40 bg-primary/5 text-primary", className);
    if (!remove) return <button type="button" onClick={copy} title={`${name} · ${id} · Copy mention`} className={classes}><span className="break-all">{label}</span></button>;
    return <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" title={`${name} · ${id}`} aria-label={remove.label} className={classes}><span className="break-all">{label}</span><ChevronDown size={12} className="shrink-0 text-muted-foreground"/></button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
            <DropdownMenuItem disabled={!canCopy} onSelect={copy}><Copy size={13} className="mr-2"/> Copy mention</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" disabled={!!remove.disabledReason} onSelect={remove.onSelect}><Trash2 size={13} className="mr-2"/>{remove.disabledReason ?? "Remove rule…"}</DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>;
}
