import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

export const DIALOG_LOCAL_ESCAPE_ATTR = "data-dialog-local-escape";

const DIALOG_POPUP_OPEN_SELECTOR = '[data-command-popup-open="true"]';
const DIALOG_LOCAL_ESCAPE_SELECTOR = `[${DIALOG_LOCAL_ESCAPE_ATTR}='true']`;
const DIALOG_EDITABLE_ESCAPE_SELECTORS = [
    'input:not([type="hidden"]):not([disabled])',
    'textarea:not([disabled])',
    '[contenteditable="true"]',
    '[contenteditable="plaintext-only"]',
    '[role="textbox"]:not([aria-disabled="true"])',
].join(", ");

export const DIALOG_CHROME_BUTTON_CLASS_NAME = cn(
    "inline-flex h-7 w-7 items-center justify-center rounded-md border shadow-sm transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    "disabled:pointer-events-none disabled:opacity-50",
);

export const DIALOG_EXPAND_BUTTON_CLASS_NAME = cn(
    DIALOG_CHROME_BUTTON_CLASS_NAME,
    "border-primary/35 bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground",
);

export const DIALOG_CLOSE_BUTTON_CLASS_NAME = cn(
    DIALOG_CHROME_BUTTON_CLASS_NAME,
    "border-destructive/35 bg-destructive/10 text-destructive hover:bg-destructive hover:text-destructive-foreground",
);

// A focused editor can shrink/recenter its dialog on blur. Keep the pointer
// press on the chrome button until its normal click; keyboard focus and
// activation remain unchanged (and dragging away still cancels the click).
export function preserveDialogChromeFocus(event: React.MouseEvent<HTMLButtonElement>): void {
    if (event.button === 0) event.preventDefault();
}

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

function isHtmlEditorFullscreenTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement
        && target.closest('[data-html-editor-fullscreen="true"]') !== null;
}

function isDialogOwnedPopupTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement
        && target.closest(DIALOG_POPUP_OPEN_SELECTOR) !== null;
}

type DialogInteractOutsideEvent = Parameters<
    NonNullable<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>["onInteractOutside"]>
>[0];

type DialogPointerDownOutsideEvent = Parameters<
    NonNullable<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>["onPointerDownOutside"]>
>[0];

type DialogFocusOutsideEvent = Parameters<
    NonNullable<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>["onFocusOutside"]>
>[0];

type DialogEscapeKeyDownEvent = Parameters<
    NonNullable<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>["onEscapeKeyDown"]>
>[0];

export function getDialogEscapeDeferralAction(target: EventTarget | null): "local-owner" | "focus-fallback" | null {
    if (!(target instanceof HTMLElement)) {
        return null;
    }

    if (target.closest(DIALOG_POPUP_OPEN_SELECTOR) || target.closest(DIALOG_LOCAL_ESCAPE_SELECTOR)) {
        return "local-owner";
    }

    if (target.closest(DIALOG_EDITABLE_ESCAPE_SELECTORS)) {
        return "focus-fallback";
    }

    return null;
}

const DialogOverlay = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Overlay>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
    <DialogPrimitive.Overlay
        ref={ref}
        className={cn(
            "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
            className,
        )}
        {...props}
    />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Content>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
        headerActions?: React.ReactNode;
        showCloseButton?: boolean;
    }
>(({ className, children, headerActions, showCloseButton = true, onInteractOutside, onPointerDownOutside, onFocusOutside, onEscapeKeyDown, ...props }, ref) => {
    const contentRef = React.useRef<React.ElementRef<typeof DialogPrimitive.Content> | null>(null);
    const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);

    const setContentRef = React.useCallback((node: React.ElementRef<typeof DialogPrimitive.Content> | null) => {
        contentRef.current = node;

        if (typeof ref === "function") {
            ref(node);
            return;
        }

        if (ref) {
            ref.current = node;
        }
    }, [ref]);

    const handleInteractOutside = React.useCallback((event: DialogInteractOutsideEvent) => {
        if (isHtmlEditorFullscreenTarget(event.target)) {
            event.preventDefault();
            return;
        }

        if (isDialogOwnedPopupTarget(event.target)) {
            event.preventDefault();
            return;
        }

        onInteractOutside?.(event);
    }, [onInteractOutside]);

    const handlePointerDownOutside = React.useCallback((event: DialogPointerDownOutsideEvent) => {
        if (isHtmlEditorFullscreenTarget(event.target)) {
            event.preventDefault();
            return;
        }

        if (isDialogOwnedPopupTarget(event.target)) {
            event.preventDefault();
            return;
        }

        onPointerDownOutside?.(event);
    }, [onPointerDownOutside]);

    const handleFocusOutside = React.useCallback((event: DialogFocusOutsideEvent) => {
        if (isHtmlEditorFullscreenTarget(event.target)) {
            event.preventDefault();
            return;
        }

        if (isDialogOwnedPopupTarget(event.target)) {
            event.preventDefault();
            return;
        }

        onFocusOutside?.(event);
    }, [onFocusOutside]);

    const handleEscapeKeyDown = React.useCallback((event: DialogEscapeKeyDownEvent) => {
        if (isHtmlEditorFullscreenTarget(event.target)) {
            event.preventDefault();
            onEscapeKeyDown?.(event);
            return;
        }

        if (event.defaultPrevented) {
            onEscapeKeyDown?.(event);
            return;
        }

        const deferralAction = getDialogEscapeDeferralAction(event.target);
        if (deferralAction === "local-owner") {
            event.preventDefault();
            onEscapeKeyDown?.(event);
            return;
        }

        if (deferralAction === "focus-fallback") {
            event.preventDefault();
            const fallbackTarget = closeButtonRef.current ?? contentRef.current;
            if (fallbackTarget && fallbackTarget !== document.activeElement) {
                fallbackTarget.focus();
            }
            onEscapeKeyDown?.(event);
            return;
        }

        onEscapeKeyDown?.(event);
    }, [onEscapeKeyDown]);

    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
                ref={setContentRef}
                className={cn(
                    "fixed inset-x-2 top-2 z-50 grid max-h-[calc(100dvh-1rem)] w-auto gap-2 overflow-y-auto border bg-popover p-3 text-popover-foreground shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-top-[2%] data-[state=open]:slide-in-from-top-[2%] sm:left-[50%] sm:right-auto sm:top-[50%] sm:max-h-[calc(100dvh-2rem)] sm:w-full sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%] sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%] sm:overflow-hidden sm:rounded-lg",
                    className,
                )}
                tabIndex={props.tabIndex ?? -1}
                onPointerDownOutside={handlePointerDownOutside}
                onFocusOutside={handleFocusOutside}
                onInteractOutside={handleInteractOutside}
                onEscapeKeyDown={handleEscapeKeyDown}
                {...props}
            >
                {children}
                {(headerActions || showCloseButton) && (
                    <div className="absolute right-0.5 top-0.5 flex items-center gap-1">
                        {headerActions}
                        {showCloseButton && (
                            <DialogPrimitive.Close ref={closeButtonRef} className={DIALOG_CLOSE_BUTTON_CLASS_NAME} onMouseDown={preserveDialogChromeFocus}>
                                <X className="h-4 w-4" />
                                <span className="sr-only">Close</span>
                            </DialogPrimitive.Close>
                        )}
                    </div>
                )}
            </DialogPrimitive.Content>
        </DialogPortal>
    );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
    <div
        className={cn(
            "flex flex-col space-y-2 text-center sm:text-left",
            className,
        )}
        {...props}
    />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
    <div
        className={cn(
            "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
            className,
        )}
        {...props}
    />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Title>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
    <DialogPrimitive.Title
        ref={ref}
        className={cn("text-lg font-semibold", className)}
        {...props}
    />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
    React.ElementRef<typeof DialogPrimitive.Description>,
    React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
    <DialogPrimitive.Description
        ref={ref}
        className={cn("text-sm text-muted-foreground", className)}
        {...props}
    />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
    Dialog,
    DialogPortal,
    DialogOverlay,
    DialogTrigger,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogFooter,
    DialogTitle,
    DialogDescription,
};
