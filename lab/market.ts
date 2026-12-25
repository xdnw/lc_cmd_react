// LAB-01 only: synthetic standing offers and stored subscriptions, no executions or delivery.
import type { WebGraph, WebTable } from "../src/lib/apitypes";
import type { Args, LabState } from "./fixtures";
import { guilds } from "./nations";

const prices: Record<string, [number, number]> = {
    MONEY: [1, 1], CREDITS: [0, 2147483647], FOOD: [124, 131], COAL: [2203, 2250],
    OIL: [3180, 3231], URANIUM: [3920, 4050], LEAD: [1845, 1912], IRON: [2250, 2290],
    BAUXITE: [0, 2145], GASOLINE: [2890, 2948], MUNITIONS: [1810, 1865],
    STEEL: [3910, 4010], ALUMINUM: [2785, 2840],
};
const keys = Object.keys(prices);
const raws = ["FOOD","COAL","OIL","URANIUM","LEAD","IRON","BAUXITE"];
const manu = ["GASOLINE","MUNITIONS","STEEL","ALUMINUM"];
const scalar = (args: Args, key: string) => {
    const value = args[key];
    if (Array.isArray(value)) throw new Error("Lab market: expected single " + key);
    return value;
};
function validate(args: Args, allowed: string[]) {
    if (Object.keys(args).some(key => !allowed.includes(key))) throw new Error("Lab market: unsupported argument");
}
function resource(value: string | undefined): string {
    const name = value?.toUpperCase();
    if (!name || !Object.hasOwn(prices, name)) throw new Error("Lab market: unknown resource");
    return name;
}
export function marketEndpoint(name: string, args: Args): WebTable | WebGraph | undefined {
    if (name === "table" && scalar(args, "type") === "ResourceType") {
        const columns = Array.isArray(args.columns) ? args.columns : [args.columns];
        const supported = new Set(["{getname}","{gethigh}","{getlow}","{getmargin}","{gethighaverage}","{getlowaverage}","{getaveragemargin}"]);
        if (!columns.every(column => supported.has(column))) return undefined;
        validate(args, ["type", "selection_str", "columns"]);
        const sel = scalar(args, "selection_str");
        const selected = sel === "*" ? keys : sel === "raws" ? raws : sel === "manu" ? manu : [resource(sel)];
        return { cells: [columns, ...selected.map(key => columns.map(column => {
            const [sell, buy] = prices[key];
            switch (column) {
                case "{getname}": return key;
                case "{gethigh}": return buy;
                case "{getlow}": return sell;
                case "{getmargin}": return buy - sell;
                case "{gethighaverage}": return buy === 2147483647 ? 0 : buy - 25.5;
                case "{getlowaverage}": return sell === 0 ? 0 : sell - 20.5;
                case "{getaveragemargin}": return buy - sell - 5;
                default: throw new Error("Unrecognized market measure");
            }
        }))], errors: [] };
    }
    if (name !== "tradepricebyday" && name !== "tradevolumebyday") return undefined;
    const isPrice = name === "tradepricebyday";
    validate(args, isPrice ? ["resources", "numDays"] : ["resource", "start", "end"]);
    const chosen = resource(scalar(args, isPrice ? "resources" : "resource"));
    if (chosen === "MONEY" || chosen === "CREDITS") throw new Error("Lab market: no history for this resource");
    const end = Math.floor(Date.now() / 86400000);
    const start = isPrice ? end - Number(scalar(args, "numDays")) : Math.floor(Number(scalar(args, "start")?.replace(/^timestamp:/, "")) / 86400000);
    if (!Number.isFinite(start) || end - start < 1 || end - start > 100) throw new Error("Lab market: unsupported period");
    const xs = Array.from({ length: end - start + 1 }, (_, i) => i);
    const p = prices[chosen][1];
    return { title: isPrice ? "Trade price by day" : "Trade volume by day", x: "Date", y: isPrice ? "Price per unit" : "Quantity",
        origin: start, time_format: "DAYS_TO_DATE", number_format: isPrice ? "DECIMAL_ROUNDED" : "SI_UNIT", type: "LINE",
        labels: isPrice ? [chosen] : ["Buy", "Sell"],
        data: [xs, ...isPrice
            ? [xs.map(i => Math.round(p * (0.96 + 0.038 * Math.sin(i / 5) + 0.018 * Math.cos(i / 2))))]
            : [xs.map(i => 38000 + Math.round(12000 * Math.sin(i / 4))), xs.map(i => 46000 + Math.round(15000 * Math.cos(i / 5)))]] };
}

type Rule = { resource: string; side: string; operator: string; ppu: number; expires: number };
const bySession = new WeakMap<LabState, Rule[]>();
export function marketCommand(state: LabState, path: string, args: Args): object[] | undefined {
    const name = path.replaceAll("/", " ").toLowerCase();
    if (!["alerts trade price", "alerts trade list", "alerts trade unsubscribe"].includes(name)) return undefined;
    const rules = (bySession.get(state) ?? []).filter(r => r.expires > Date.now());
    bySession.set(state, rules);
    if (name.endsWith("list")) {
        validate(args, []);
        if (!rules.length) return [{ content: "No subscriptions.", success: true }];
        return [...new Set(rules.map(r => r.resource))].map(r => ({
            id: Date.now(), timestamp: Date.now(), embeds: [{ title: r,
                description: rules.filter(rule => rule.resource === r).map(rule => `${rule.side} ${r.toLowerCase()} ${rule.operator} ${rule.ppu} until ${new Date(rule.expires).toISOString()} (UTC)`).join("\n") }],
            buttons: [{ label: "Unsubscribe", cmd: "=" + JSON.stringify({ "": "alerts trade unsubscribe", resource: r }) }],
        }));
    }
    const chosen = resource(scalar(args, "resource"));
    if (name.endsWith("unsubscribe")) {
        validate(args, ["resource"]);
        bySession.set(state, rules.filter(r => r.resource !== chosen));
        return [{ content: "Unsubscribed from " + chosen + " alerts", success: true }];
    }
    validate(args, ["resource", "buyOrSell", "aboveOrBelow", "ppu", "duration"]);
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{ content: "No permission: Requires TRADE_ALERT in this guild", success: false }];
    const side = scalar(args, "buyOrSell")?.toUpperCase();
    const compare = scalar(args, "aboveOrBelow");
    const ppu = Number(scalar(args, "ppu"));
    const rawDuration = scalar(args,"duration") ?? "";
    const duration = rawDuration.startsWith("timediff:") ? Number(rawDuration.slice(9)) : /^\d+d$/.test(rawDuration) ? Number(rawDuration.slice(0, -1))*86400000 : NaN;
    if (!side || !["BUY","SELL"].includes(side) || !compare || ![">",">=","<","<="].includes(compare) ||
        !Number.isSafeInteger(ppu) || !Number.isFinite(duration) || duration <= 0 || duration > 30*86400000) throw new Error("Lab market: invalid threshold settings");
    const operator = compare[0];
    const stored = ppu + (compare.includes("=") ? (operator === ">" ? -1 : 1) : 0);
    bySession.set(state, [...rules.filter(r => r.resource !== chosen || r.side !== side || r.operator !== operator),
        { resource: chosen, side, operator, ppu: stored, expires: Date.now()+duration }]);
    return [{ content: `Subscribed to ABSOLUTE: ${chosen} ${side} PPU ${compare} $${stored} for ${duration/86400000}d\nCheck your subscriptions with: /alerts trade list`, success: true }];
}
