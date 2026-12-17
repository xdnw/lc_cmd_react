import { type MilitaryUnitName, MILITARY_UNIT_EMOJI_BY_NAME } from "@/lib/militaryUnits";
import { commafy, formatSi } from "@/utils/StringUtil";

/** The same unit identity in inventory comparisons, attack links and compact reads.
 * Spies are not a combat-unit column in militaryUnits. */
export function MilitaryUnitIcon({ unit, label }: { unit: MilitaryUnitName | "SPIES"; label?: string }) {
    const emoji = unit === "SPIES" ? "🕵️" : MILITARY_UNIT_EMOJI_BY_NAME[unit];
    return label
        ? <span role="img" aria-label={label} title={label}>{emoji}</span>
        : <span aria-hidden="true">{emoji}</span>;
}

/** Compact reads retain the exact quantity for assistive technology and hover. */
export function MilitaryQuantity({ value, compact = false, label }: { value: number | null | undefined; compact?: boolean; label?: string }) {
    const known = typeof value === "number" && Number.isFinite(value) && value >= 0;
    const exact = known ? commafy(value) : "—";
    const displayed = known && compact ? formatSi(value) : exact;
    const description = label ? `${label}: ${known ? exact : "unknown"}` : exact;
    return <span className="tabular-nums" title={compact ? description : undefined} aria-label={label || compact ? description : undefined}>{displayed}</span>;
}
