import { buildArgsQueryString, type RouteArgValues } from "@/lib/routeArgs";

export type ProfileComparisonOrigin = { kind: "nation" | "alliance"; id: number; name: string };
const validId = (id: unknown): id is number => typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2147483647;
export function readProfileComparisonOrigin(state: unknown): ProfileComparisonOrigin | undefined {
    if (!state || typeof state !== "object" || !("profileComparisonOrigin" in state)) return;
    const origin = state.profileComparisonOrigin;
    if (!origin || typeof origin !== "object" || !("kind" in origin) || !("id" in origin) || !("name" in origin)) return;
    if ((origin.kind === "nation" || origin.kind === "alliance") && validId(origin.id) && typeof origin.name === "string" && origin.name.trim())
        return { kind: origin.kind, id: origin.id, name: origin.name };
}
export function profileComparisonState(origin: ProfileComparisonOrigin) {
    return { profileComparisonOrigin: origin };
}
export const profileComparisonPath = (origin: ProfileComparisonOrigin) => `/${origin.kind}/${origin.id}`;
export const TIER_GROUP_KEYS = ["coalition1", "coalition2", "coalition3", "coalition4", "coalition5", "coalition6", "coalition7", "coalition8", "coalition9", "coalition10"] as const;
export const tierGroupLimit = TIER_GROUP_KEYS.length;
export function allianceTierHref(ids: readonly number[]): string | undefined {
    if (!ids.length || ids.length > tierGroupLimit || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) return;
    const args: RouteArgValues = { metric: "{getNations}", groupBy: "{getCities}", total: "True" };
    ids.forEach((id, index) => { args[TIER_GROUP_KEYS[index]] = `AA:${String(id).padStart(2, "0")}`; });
    return `/edit_graph/comparetierstats?${buildArgsQueryString(args)}`;
}
export function explicitProfileIds(value: string, kind: ProfileComparisonOrigin["kind"]): number[] | undefined {
    if (!value.trim()) return [];
    const pattern = kind === "nation"
        ? /^(?:nation:|(?:https:\/\/politicsandwar\.com\/)?nation\/id=)?(\d+)\/?$/i
        : /^(?:aa:|alliance:|(?:https:\/\/politicsandwar\.com\/)?alliance\/id=)?(\d+)\/?$/i;
    const ids = value.split(",").map(token => Number(pattern.exec(token.trim())?.[1]));
    return ids.every(validId) ? [...new Set(ids)] : undefined;
}

export const TIER_METRICS = [
    ["Nations", "{getNations}"], ["Infrastructure per city", "{getAvg_infra}"],
    ["Land per city", "{getAvgLand}"], ["Score", "{getScore}"], ["Soldiers", "{getSoldiers}"],
    ["Tanks", "{getTanks}"], ["Aircraft", "{getAircraft}"], ["Ships", "{getShips}"],
] as const;
/** The tier endpoint sums numeric nation attributes or averages them per nation.
 * Only known integral totals are safe to put on an integer axis. */
export function tierChartLabels(args: RouteArgValues | undefined) {
    const expression = String(args?.metric).toLowerCase();
    const metric = TIER_METRICS.find(([, value]) => value.toLowerCase() === expression)?.[0];
    const total = String(args?.total).toLowerCase() === "true";
    const cityCount = String(args?.groupBy).toLowerCase() === "{getcities}";
    const count = expression === "{getnations}" && total;
    const integerY = total && ["{getnations}", "{getsoldiers}", "{gettanks}", "{getaircraft}", "{getships}", "{getcities}"].includes(expression);
    const perCity = expression === "{getavg_infra}" || expression === "{getavgland}";
    const measure = !metric ? undefined : count ? "Nations"
        : perCity && total ? "Sum of " + metric.toLowerCase()
        : expression === "{getnations}" ? "Nations per nation"
        : total ? "Total " + metric.toLowerCase() : "Average " + metric.toLowerCase();
    const y = !metric ? undefined : count ? "Nations" : perCity && total ? measure
        : total ? metric : expression === "{getnations}" ? "Nations per nation" : perCity ? "Avg. " + metric.toLowerCase() : metric + " per nation";
    return { x: cityCount ? "City count" : undefined, y, title: cityCount && measure ? measure + " by city count" : undefined, cityCount, count, integerY };
}

export function tierGroupIdentity(value: string) {
    const text = value.trim();
    return /^AA:\d+$/i.test(text) ? "AA:" + Number(text.slice(3)) : text;
}
export function tierMissingGroups(args: RouteArgValues | undefined, labels: readonly string[]) {
    const returned = new Set(labels.map(tierGroupIdentity));
    return TIER_GROUP_KEYS.flatMap(key => {
        const value = args?.[key];
        const text = Array.isArray(value) ? value.join(",") : value;
        return text && !returned.has(tierGroupIdentity(text)) ? [text] : [];
    });
}
