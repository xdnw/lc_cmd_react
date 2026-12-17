import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Slot as TriggerSlot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

type TooltipPosition = "top" | "right" | "bottom" | "left";
const PositionContext = React.createContext<TooltipPosition>("top");
const ProviderContext = React.createContext(false);

export function TooltipProvider({ children, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
    return (
        <ProviderContext.Provider value={true}>
            <TooltipPrimitive.Provider {...props}>{children}</TooltipPrimitive.Provider>
        </ProviderContext.Provider>
    );
}

type TooltipProps = React.ComponentProps<typeof TooltipPrimitive.Root> & {
    position?: TooltipPosition;
};

export function Tooltip({ children, position = "top", ...props }: TooltipProps) {
    const hasProvider = React.useContext(ProviderContext);
    const root = (
        <PositionContext.Provider value={position}>
            <TooltipPrimitive.Root {...props}>{children}</TooltipPrimitive.Root>
        </PositionContext.Provider>
    );
    // Existing callers also use Tooltip directly (e.g. standalone copy buttons).
    return hasProvider ? root : <TooltipProvider>{root}</TooltipProvider>;
}

type TooltipTriggerProps = React.HTMLAttributes<HTMLElement> & { asChild?: boolean };

export const TooltipTrigger = React.forwardRef<HTMLElement, TooltipTriggerProps>(
    ({ asChild = false, children, tabIndex, ...props }, ref) => (
        <TooltipPrimitive.Trigger asChild ref={ref as React.Ref<HTMLButtonElement>}>
            {asChild
                ? <TriggerSlot {...props} tabIndex={tabIndex}>{children}</TriggerSlot>
                : <span tabIndex={tabIndex ?? 0} {...props}>{children}</span>}
        </TooltipPrimitive.Trigger>
    ),
);
TooltipTrigger.displayName = "TooltipTrigger";

type TooltipContentProps = React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>;

export const TooltipContent = React.forwardRef<HTMLDivElement, TooltipContentProps>(
    ({ className, side, sideOffset = 4, collisionPadding = 8, ...props }, ref) => {
        const position = React.useContext(PositionContext);
        return (
            <TooltipPrimitive.Portal>
                <TooltipPrimitive.Content
                    ref={ref}
                    side={side ?? position}
                    sideOffset={sideOffset}
                    collisionPadding={collisionPadding}
                    className={cn(
                        "z-[70] max-w-[min(24rem,calc(100vw-1rem))] whitespace-normal wrap-break-word rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md",
                        className,
                    )}
                    {...props}
                />
            </TooltipPrimitive.Portal>
        );
    },
);
TooltipContent.displayName = "TooltipContent";
