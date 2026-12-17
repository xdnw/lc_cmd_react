import { useCallback } from "react";
import { AnchoredInspection } from "./anchored-inspection";
import { BlockCopyButton } from "./block-copy-button";
import { cn } from "@/lib/utils";

export function alignmentClass(align: "start" | "center" | "end") {
    return align === "end" ? "text-right tabular-nums" : align === "center" ? "text-center" : "text-left";
}

export function InspectableValue({ text, inspectText, copyText, subjectKey, label, align, className, forceInspection = false }: {
    text: string; inspectText?: string; copyText?: string; subjectKey: string; label: string;
    align: "start" | "center" | "end"; className?: string; forceInspection?: boolean;
}) {
    const exact = inspectText ?? text;
    const copy = copyText ?? exact;
    const getCopyText = useCallback(() => copy, [copy]);
    const classes = cn("block min-w-0 max-w-full truncate rounded-sm", alignmentClass(align), className);
    // Plain, fully represented short scalars need neither another focus stop nor a dialog.
    if (!forceInspection && exact === text && copy === text && text.length < 16) {
        return <span className={classes} title={text}>{text}</span>;
    }
    return <AnchoredInspection subjectKey={subjectKey + ":" + exact + ":" + copy} label={label}
        align={align === "end" ? "end" : "start"}
        trigger={<button type="button" title={exact}
            className={cn(classes, "w-full underline decoration-dotted decoration-muted-foreground/60 underline-offset-2 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8")}
            >{text}</button>}>
        <div className="flex max-w-[min(22rem,80vw)] items-start gap-2">
            <span className="min-w-0 flex-1 select-text whitespace-pre-wrap wrap-anywhere tabular-nums">{exact}</span>
            <BlockCopyButton getText={getCopyText} aria-label="Copy value" variant="ghost" size="iconSm"
                className="shrink-0 [@media(pointer:coarse)]:size-9" />
        </div>
    </AnchoredInspection>;
}

