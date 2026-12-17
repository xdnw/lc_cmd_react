import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { CompactSegmentedControl, type CompactSegmentedOption } from "@/components/ui/compact-segmented-control";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import LazyIcon from "@/components/ui/LazyIcon";
import { Textarea } from "@/components/ui/textarea";

import { buildCoalitionCopyOutput, type CoalitionCopyMode, type CoalitionCopyNameMode, type CoalitionViewRecord } from "./coalitionsDomain";

export type CoalitionCopyScope = "current" | "checked" | "shown";
type MemberVisibility = "active" | "all" | "deleted";

const VALUE_OPTIONS: readonly CompactSegmentedOption<CoalitionCopyMode>[] = [
    { value: "ids", label: "IDs", title: "Copy exact IDs" },
    { value: "names", label: "Names", title: "Copy names" },
];
const PREFIX_OPTIONS: readonly CompactSegmentedOption<"qualified" | "plain">[] = [
    { value: "qualified", label: "Prefixed", title: "Include AA: or guild: prefixes" },
    { value: "plain", label: "Plain", title: "Omit prefixes" },
];
const LAYOUT_OPTIONS: readonly CompactSegmentedOption<CoalitionCopyNameMode>[] = [
    { value: "flat", label: "One list", title: "Merge and deduplicate members" },
    { value: "named", label: "By group", title: "Include coalition names" },
];

export default function CoalitionCopyDialog({ open, coalition, allCoalitions, selectedCoalitions, memberVisibility, initialScope, onOpenChange }: {
    open: boolean;
    coalition: CoalitionViewRecord | null;
    allCoalitions: CoalitionViewRecord[];
    selectedCoalitions: CoalitionViewRecord[];
    memberVisibility: MemberVisibility;
    initialScope: CoalitionCopyScope;
    onOpenChange: (open: boolean) => void;
}) {
    const [scope, setScope] = useState(initialScope);
    const [value, setValue] = useState<CoalitionCopyMode>("ids");
    const [prefix, setPrefix] = useState<"qualified" | "plain">("qualified");
    const [layout, setLayout] = useState<CoalitionCopyNameMode>("flat");
    const [issue, setIssue] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const options = useMemo<readonly CompactSegmentedOption<CoalitionCopyScope>[]>(() => [
        ...(coalition ? [{ value: "current" as const, label: "This group", title: `Copy ${coalition.name} matching members` }] : []),
        ...(selectedCoalitions.length ? [{ value: "checked" as const, label: `Checked (${selectedCoalitions.length})`, title: "Copy checked groups, including groups outside the search" }] : []),
        { value: "shown", label: `Shown (${allCoalitions.length})`, title: "Copy all groups and members matching search and member visibility" },
    ], [coalition, selectedCoalitions.length, allCoalitions.length]);

    const targets = useMemo(() => scope === "current" ? (coalition ? [coalition] : []) : scope === "checked" ? selectedCoalitions : allCoalitions,
        [scope, coalition, selectedCoalitions, allCoalitions]);
    const preview = useMemo(() => buildCoalitionCopyOutput(targets, {
        mode: value, qualified: prefix === "qualified", nameMode: layout,
    }), [targets, value, prefix, layout]);

    useEffect(() => {
        setIssue(null);
        setCopied(false);
    }, [preview.output]);

    useEffect(() => {
        if (!copied) return;
        const timeoutId = setTimeout(() => setCopied(false), 1600);
        return () => clearTimeout(timeoutId);
    }, [copied]);

    const copy = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(preview.output);
            setCopied(true);
            setIssue(null);
        } catch (error) {
            setIssue(error instanceof Error ? error.message : String(error));
        }
    }, [preview.output]);

    const visibilityLabel = memberVisibility === "deleted" ? "deleted members" : memberVisibility === "active" ? "current members" : "members";
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl gap-3 p-3 sm:max-h-[85vh]">
                <DialogHeader className="pr-8 text-left">
                    <DialogTitle className="break-words text-left text-base">Copy {scope === "current" && coalition && coalition.visibleTotalMembers !== coalition.totalMembers ? "matching " : ""}{visibilityLabel}{scope === "current" && coalition ? ` · ${coalition.name}` : scope === "checked" ? " · Checked groups" : " · Shown groups"}</DialogTitle>
                </DialogHeader>
                <div className="min-w-0 space-y-2 overflow-y-auto">
                    <CompactSegmentedControl ariaLabel="Copy scope" value={scope} options={options} onChange={setScope} optionClassName="[@media(pointer:coarse)]:h-7" className="flex-wrap" />
                    <div className="flex flex-wrap items-center gap-2">
                        <CompactSegmentedControl ariaLabel="Value" value={value} options={VALUE_OPTIONS} onChange={setValue} optionClassName="[@media(pointer:coarse)]:h-7" className="flex-wrap" />
                        <CompactSegmentedControl ariaLabel="Prefix" value={prefix} options={PREFIX_OPTIONS} onChange={setPrefix} optionClassName="[@media(pointer:coarse)]:h-7" className="flex-wrap" />
                        <CompactSegmentedControl ariaLabel="Layout" value={layout} options={LAYOUT_OPTIONS} onChange={setLayout} optionClassName="[@media(pointer:coarse)]:h-7" className="flex-wrap" />
                    </div>
                    <Textarea value={preview.output} readOnly placeholder="No matching values" className="min-h-28 resize-y font-mono text-xs" aria-label="Coalition copy preview" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-muted-foreground" role="status">
                            {preview.tokenCount} {value === "ids" ? (preview.tokenCount === 1 ? "ID" : "IDs") : (preview.tokenCount === 1 ? "name" : "names")}
                            {preview.skippedCount > 0 ? <span className="ml-2 text-amber-700 dark:text-amber-300">{preview.skippedCount} without exact {value === "ids" ? "ID" : "name"}</span> : null}
                            {issue ? <span className="ml-2 text-destructive">{issue}</span> : null}
                        </div>
                        <Button size="sm" onClick={copy} disabled={!preview.output}>
                            <LazyIcon name={copied ? "CheckIcon" : "Copy"} size={13} />
                            {copied ? "Copied" : "Copy"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
