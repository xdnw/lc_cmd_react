import { BlockCopyButton } from "@/components/ui/block-copy-button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

type SyntaxProps = {
    text: string;
    getText: () => string;
    shortcutLabel?: string;
    className?: string;
};

export default function CommandStringPreview({ text, getText, shortcutLabel, className }: SyntaxProps) {
    return (
        <details className={cn("min-w-0", className)}>
            <summary className="cursor-pointer px-1 py-0.5 text-xs leading-5 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary [@media(pointer:coarse)]:py-2.5">
                Syntax & shortcuts
            </summary>
            <div className="flex min-w-0 items-start gap-1 rounded-md border bg-muted p-2">
                <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word font-mono text-xs text-foreground">{text}</p>
                <TooltipProvider>
                    <BlockCopyButton variant="ghost" size="iconSm" className="shrink-0 [@media(pointer:coarse)]:size-10" getText={getText} aria-label="Copy command" />
                </TooltipProvider>
            </div>
            {shortcutLabel && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span><kbd className="font-medium text-foreground">{shortcutLabel}</kbd> Run</span>
                <span><kbd className="font-medium text-foreground">Type</kbd> Jump to argument</span>
                <span><kbd className="font-medium text-foreground">Esc</kbd> Back</span>
                <span><kbd className="font-medium text-foreground">Arrows / Tab</kbd> Navigate</span>
            </div>}
        </details>
    );
}

/** The draft action belongs between inputs and the result, not beside the result's decisions. */
export function CommandEditorActions({ children, text, getText, shortcutLabel, hint, className }: SyntaxProps & {
    children: ReactNode;
    hint?: string | null;
}) {
    return (
        <div className={cn("min-w-0 border-t border-border/70 py-2", className)}>
            <div className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1">
                <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{children}</div>
                <CommandStringPreview className="min-w-32 flex-1" text={text} getText={getText} shortcutLabel={shortcutLabel} />
            </div>
            {hint && <p className="mt-1 text-xs text-muted-foreground" role="status">{hint}</p>}
        </div>
    );
}
