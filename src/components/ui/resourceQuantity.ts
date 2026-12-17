// Read quantities retain the precision of the supplied JS number. Transfer input
// validation/rounding is a separate operation and must not affect copied holdings.
export function decimalResourceAmount(value: number): string {
    const text = String(value);
    const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
    if (!match) return text;
    const [, sign, integer, fraction = "", exponent] = match;
    const digits = integer + fraction;
    const point = integer.length + Number(exponent);
    if (point <= 0) return sign + "0." + "0".repeat(-point) + digits;
    if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
    return sign + digits.slice(0, point) + "." + digits.slice(point);
}

export function formatResourceQuantity(key: string, value: number | null | undefined): string {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const negative = value < 0;
    const [integer, fraction] = decimalResourceAmount(Math.abs(value)).split(".");
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (negative ? "-" : "") + (key.toUpperCase() === "MONEY" ? "$" : "") + grouped + (fraction ? "." + fraction : "");
}

/** Recognizable resource identities shared by numeric summaries. */
export const RESOURCE_EMOJIS: Readonly<Partial<Record<string, string>>> = {
    MONEY: "💵", FOOD: "🌾", COAL: "🪨", OIL: "🛢️", URANIUM: "☢️",
    LEAD: "⚫", IRON: "🟤", BAUXITE: "🟠", GASOLINE: "⛽", MUNITIONS: "🧨",
    STEEL: "⚙️", ALUMINUM: "🥫",
};
