import { useCallback, useSyncExternalStore } from "react";
import { formatDiscordTimestamp, type DiscordTimestampStyle } from "@/lib/discordTimestamp";
import { formatTimeRelative } from "../../utils/StringUtil";
import { BlockCopyButton } from "./block-copy-button";
import { AnchoredInspection } from "./anchored-inspection";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

function ExactTime({ millis }: { millis: number }) {
    const date = new Date(millis);
    return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, {
        year: "numeric", month: "short", day: "numeric",
        hour: "numeric", minute: "2-digit", second: "2-digit",
        ...(date.getMilliseconds() ? { fractionalSecondDigits: 3 } : {}),
        timeZoneName: "short",
    })}</time>;
}

function TimestampDetails({ millis, copyText }: { millis: number; copyText?: string }) {
    const getText = useCallback(() => copyText ?? ("timestamp:" + millis), [millis, copyText]);
    return (
        <>
            <div className="font-medium tabular-nums"><ExactTime millis={millis} /></div>
            <div className="mt-1 flex items-center justify-between gap-2">
                <code className="min-w-0 wrap-anywhere text-xs text-muted-foreground select-text">{getText()}</code>
                <BlockCopyButton getText={getText} variant="ghost" size="iconSm"
                    className="shrink-0 [@media(pointer:coarse)]:size-10" aria-label="Copy timestamp" />
            </div>
        </>
    );
}

export default function Timestamp({ millis, displayText, copyText, compact = false, wrap = false, tabIndex }: { millis: number; displayText?: string; copyText?: string; compact?: boolean; wrap?: boolean; tabIndex?: number }) {
    const date = new Date(millis);
    if (!Number.isFinite(millis) || !Number.isFinite(date.getTime())) return <span>—</span>;

    const relative = displayText ?? (Math.abs(Date.now() - millis) < 1000
        ? "just now"
        : formatTimeRelative(millis, 2).replace(/([ywdhms])(?=\d)/g, "$1 "));

    return (
        <Tooltip key={millis} delayDuration={400}>
            <AnchoredInspection
                subjectKey={millis}
                label="Exact time"
                trigger={
                    <TooltipTrigger asChild tabIndex={tabIndex}>
                        <button
                            type="button"
                            className={"inline-flex max-w-full items-center rounded-sm text-inherit underline decoration-dotted decoration-muted-foreground underline-offset-3 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-ring " + (compact ? "[@media(pointer:coarse)]:min-h-8" : "[@media(pointer:coarse)]:min-h-10")}
                            aria-label={relative + ", inspect exact time"}
                        >
                            <time className={wrap ? "whitespace-normal" : "truncate"} dateTime={date.toISOString()}>{relative}</time>
                        </button>
                    </TooltipTrigger>
                }
            >
                <TimestampDetails millis={millis} copyText={copyText} />
            </AnchoredInspection>
            <TooltipContent><ExactTime millis={millis} /></TooltipContent>
        </Tooltip>
    );
}

// One clock for all mounted relative Discord timestamps. React compares the
// formatted snapshot, so a day-old timestamp doesn't rerender every second.
const relativeListeners = new Set<() => void>();
let relativeTimer: ReturnType<typeof setInterval> | undefined;
function subscribeRelative(listener: () => void) {
    relativeListeners.add(listener);
    if (relativeTimer === undefined) {
        relativeTimer = setInterval(() => relativeListeners.forEach(notify => notify()), 1000);
    }
    return () => {
        relativeListeners.delete(listener);
        if (relativeListeners.size === 0) {
            clearInterval(relativeTimer);
            relativeTimer = undefined;
        }
    };
}
const subscribeStatic = () => () => {};

export function DiscordTimestamp({ seconds, style, disableTabStop }: {
    seconds: number;
    style: DiscordTimestampStyle;
    disableTabStop?: boolean;
}) {
    const millis = seconds * 1000;
    const snapshot = useCallback(() => formatDiscordTimestamp(millis, style), [millis, style]);
    const displayText = useSyncExternalStore(style === "R" ? subscribeRelative : subscribeStatic, snapshot, snapshot);
    return <Timestamp millis={millis} displayText={displayText} copyText={`<t:${seconds}${style ? ":" + style : ""}>`}
        compact wrap tabIndex={disableTabStop ? -1 : undefined} />;
}
