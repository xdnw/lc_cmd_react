import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as PopperPrimitive from "@radix-ui/react-popper";
import { cn } from "@/lib/utils";

interface AnchoredInspectionProps {
    /** Stable identity of the inspected value/subject, not its row index. */
    subjectKey: string | number;
    label: string;
    /** A focusable button; its own click is not a second action. */
    trigger: React.ReactElement;
    children: React.ReactNode;
    className?: string;
    /** Prevent default return focus when a deliberate action hands off to a deeper dialog. */
    onCloseAutoFocus?: (event: Event) => void;
    side?: React.ComponentProps<typeof PopperPrimitive.Content>["side"];
    align?: React.ComponentProps<typeof PopperPrimitive.Content>["align"];
    initialFocusRef?: React.RefObject<HTMLElement | null>;
}

/**
 * Deliberate, nonmodal inspection. Radix Dialog owns dismissal and focus;
 * Popper owns geometry. A subject change resets the entire interaction, so
 * recycled callers cannot silently point an open inspection at another value.
 */
export function AnchoredInspection({ subjectKey, ...props }: AnchoredInspectionProps) {
    return <Inspection key={subjectKey} {...props} />;
}

// Use asChild for a deliberate handoff to an existing command/dialog action.
export const AnchoredInspectionClose = DialogPrimitive.Close;

function Inspection({ label, trigger, children, className, onCloseAutoFocus, side = "bottom", align = "start", initialFocusRef }: Omit<AnchoredInspectionProps, "subjectKey">) {
    const [open, setOpen] = React.useState(false);
    const anchorRef = React.useRef<HTMLButtonElement>(null);
    const contentRef = React.useRef<HTMLDivElement>(null);
    const anchorVisible = React.useRef(true);

    React.useEffect(() => {
        const anchor = anchorRef.current;
        if (!open || !anchor || typeof IntersectionObserver === "undefined") return;
        anchorVisible.current = true;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry) return;
            anchorVisible.current = entry.isIntersecting;
            if (!entry.isIntersecting) setOpen(false);
        });
        observer.observe(anchor);
        return () => observer.disconnect();
    }, [open]);

    const handleOpenAutoFocus = React.useCallback((event: Event) => {
        // Start at the inspection, rather than automatically activating the
        // nested copy/action help tooltip. Tab moves to its first action.
        event.preventDefault();
        (initialFocusRef?.current ?? contentRef.current)?.focus({ preventScroll: true });
    }, [initialFocusRef]);

    const handleCloseAutoFocus = React.useCallback((event: Event) => {
        // Don't pull a scrolled-away or recycled subject back into view.
        if (!anchorVisible.current || !anchorRef.current?.isConnected) event.preventDefault();
        onCloseAutoFocus?.(event);
    }, [onCloseAutoFocus]);

    const stopPropagation = React.useCallback((event: React.MouseEvent) => {
        // A portalled inspection belongs to its trigger, not to an enclosing
        // table row's click/selection action.
        event.stopPropagation();
    }, []);

    return (
        <DialogPrimitive.Root modal={false} open={open} onOpenChange={setOpen}>
            <PopperPrimitive.Root>
                <PopperPrimitive.Anchor asChild>
                    <DialogPrimitive.Trigger asChild ref={anchorRef} onClick={stopPropagation}>
                        {trigger}
                    </DialogPrimitive.Trigger>
                </PopperPrimitive.Anchor>
                <DialogPrimitive.Portal>
                    <DialogPrimitive.Content
                        asChild
                        aria-describedby={undefined}
                        onOpenAutoFocus={handleOpenAutoFocus}
                        onCloseAutoFocus={handleCloseAutoFocus}
                        onClick={stopPropagation}
                    >
                        <PopperPrimitive.Content
                            ref={contentRef}
                            side={side}
                            align={align}
                            sideOffset={5}
                            collisionPadding={8}
                            hideWhenDetached
                            className={cn(
                                "z-[60] max-w-[min(calc(100vw-1rem),var(--radix-popper-available-width))] max-h-[var(--radix-popper-available-height)] overflow-auto rounded-md border bg-popover p-2 text-sm text-popover-foreground shadow-lg",
                                className,
                            )}
                        >
                            <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
                            {children}
                        </PopperPrimitive.Content>
                    </DialogPrimitive.Content>
                </DialogPrimitive.Portal>
            </PopperPrimitive.Root>
        </DialogPrimitive.Root>
    );
}
