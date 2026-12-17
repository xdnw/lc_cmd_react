export const CITY_RANGE_MAX = 2147483647;
export type CityRangePair = [number | null, number | null];

export function parseCityRangePairs(raw: string): CityRangePair[] | undefined {
    if (!raw.trim()) return [[null, null]];
    const ranges: CityRangePair[] = [];
    for (const part of raw.split(",")) {
        const match = part.trim().match(/^c?(\d+)(?:-(\d+)|(\+))?$/i);
        if (!match) return undefined;
        const min = Number(match[1]);
        const max = match[3] ? null : Number(match[2] ?? match[1]);
        if (min < 1 || min > CITY_RANGE_MAX || (max !== null && (max < min || max > CITY_RANGE_MAX))) return undefined;
        ranges.push([min, max]);
    }
    return ranges;
}

export function serializeCityRangePairs(ranges: readonly CityRangePair[]): string {
    if (!ranges.length || ranges.some(([min, max]) => min === null || !Number.isInteger(min) || min < 1 || min > CITY_RANGE_MAX ||
        (max !== null && (!Number.isInteger(max) || max < min || max > CITY_RANGE_MAX)))) return "";
    return ranges.map(([min, max]) => max === null || max === CITY_RANGE_MAX ? `c${min}+` : `c${min}-${max}`).join(",");
}
