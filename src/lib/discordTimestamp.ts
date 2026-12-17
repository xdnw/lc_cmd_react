// Discord timestamps carry Unix seconds on the wire; formatting always uses milliseconds.
export const DISCORD_TIMESTAMP_STYLES = ["", "t", "T", "d", "D", "f", "F", "s", "S", "R"] as const;
export type DiscordTimestampStyle = typeof DISCORD_TIMESTAMP_STYLES[number];

export function isDiscordTimestampStyle(style: string): style is DiscordTimestampStyle {
    return (DISCORD_TIMESTAMP_STYLES as readonly string[]).includes(style);
}

const relativeUnits = [
    ["year", 365 * 86400], ["month", 30 * 86400], ["week", 7 * 86400],
    ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1],
] as const;
const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "always" });

export function formatDiscordTimestamp(millis: number, style: DiscordTimestampStyle, now = Date.now()): string {
    const date = new Date(millis);
    if (!Number.isFinite(date.getTime())) return "—";
    switch (style) {
        case "t": return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        case "T": return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
        case "d": return date.toLocaleDateString();
        case "D": return date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
        case "s":
        case "S": return date.toLocaleString(undefined, { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", ...(style === "S" ? { second: "2-digit" } : {}) });
        case "F": return date.toLocaleString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
        case "R": {
            const seconds = (millis - now) / 1000;
            const magnitude = Math.abs(seconds);
            if (magnitude < 1) return "just now";
            const [unit, size] = relativeUnits.find(([, size]) => magnitude >= size) ?? relativeUnits[relativeUnits.length - 1];
            return relativeFormat.format(Math.sign(seconds) * Math.floor(magnitude / size), unit);
        }
        default: return date.toLocaleString(undefined, { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
    }
}
