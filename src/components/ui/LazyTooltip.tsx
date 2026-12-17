import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/** Convenience form of the shared short, noninteractive tooltip. */
export default function LazyTooltip({ children, content, delay = 500, className }: {
    children: ReactNode;
    content: ReactNode;
    delay?: number;
    className?: string;
}) {
    return (
        <Tooltip delayDuration={delay}>
            <TooltipTrigger className={className}>{children}</TooltipTrigger>
            <TooltipContent>{content}</TooltipContent>
        </Tooltip>
    );
}
