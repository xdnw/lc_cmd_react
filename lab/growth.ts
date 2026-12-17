import { nations, type LabNation } from "./nations";
import type { Args } from "./fixtures";

// Synthetic public city records, deliberately uneven and with a fractional level.
// No production price law in the browser. The lab has a fixed city average.
const projectKeys = ["GOVERNMENT_SUPPORT_AGENCY", "BUREAU_OF_DOMESTIC_AFFAIRS",
    "ADVANCED_ENGINEERING_CORPS", "CENTER_FOR_CIVIL_ENGINEERING", "ARABLE_LAND_AGENCY"];
const domesticPolicies = ["MANIFEST_DESTINY", "OPEN_MARKETS", "TECHNOLOGICAL_ADVANCEMENT", "IMPERIALISM", "URBANIZATION", "RAPID_EXPANSION"];
const nationColumns = ["{getnation_id}", "{getnation}", "{getcities}", "{getdomesticpolicy}",
    ...projectKeys.map(p => "{hasproject(project:" + p + ")}")];
const researchKinds = ["GROUND_EFFICIENCY", "AIR_EFFICIENCY", "NAVAL_EFFICIENCY", "GROUND_CAPACITY", "AIR_CAPACITY", "NAVAL_CAPACITY"];
const researchColumns = ["{getnation_id}", "{hasproject(project:MILITARY_DOCTRINE)}", ...researchKinds.map(r => "{getresearch(research:" + r + ")}")];
const researchLevels = (n: LabNation) => n.id === 92001 ? [2, 3, 1, 4, 5, 0] : [1, 2, 3, 4, 5, 6];
const cityColumns = ["{getid}", "{getnationid}", "{getinfra}", "{getland}"];
const cityRows = (n: LabNation) => Array.from({ length: n.cities }, (_, i) =>
    [n.id * 100 + i + 1, n.id, n.avg_infra + [-300.25, -150, 0, 100, 200][i % 5], 1700 + (i % 5) * 200 + (i === 0 ? .25 : 0)]);
const read = (v: string | string[] | undefined) => Array.isArray(v) ? v[0] : v;
const price = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
function infra(from: number, to: number) {
    let cents = 0;
    for (let upper = Math.round(to * 100); upper >= Math.round(from * 100); upper -= 10000) {
        const amt = Math.min(10000, upper - Math.round(from * 100));
        const rate = Math.round(100 * (300 + Math.pow(Math.max((upper - amt) * .01 - 10, 20), 2.2) / 710));
        cents += rate * amt;
    }
    return Math.round(cents / 100) / 100;
}
function land(from: number, to: number) {
    let total = 0;
    for (let i = from; i < to; i += 500) total += (.002 * Math.pow(Math.max(20, i - 20), 2) + 50) * Math.min(500, to - i);
    return total;
}
export function growthTable(args: Args) {
    const cols = Array.isArray(args.columns) ? args.columns : [args.columns];
    const type = read(args.type);
    const selection = read(args.selection_str);
    if (!selection) return undefined;
    const id = /^https:\/\/politicsandwar\.com\/nation\/id=(\d+)$/.exec(selection)?.[1] ??
        /^nation:(\d+)$/.exec(selection)?.[1];
    const selected = /^nation:(\d+),#getid=(\d+)$/.exec(selection);
    const selectedId = selected?.[2];
    const n = nations.find(n => n.id === Number(selected?.[1] ?? id));
    if (type === "DBCity" && cols.join("|") === cityColumns.join("|"))
        return { cells: [cols, ...(n ? cityRows(n) : [])], errors: [] };
    if (type !== "DBNation" && type !== "DBCity") return undefined;
    if (type === "DBNation" && cols.join("|") === researchColumns.join("|"))
        return { cells: [cols, ...(n ? [[n.id, n.projectNames.includes("MILITARY_DOCTRINE"), ...researchLevels(n)]] : [])], errors: [] };
    if (type === "DBNation" && cols.join("|") === nationColumns.join("|"))
        return { cells: [cols, ...(n ? [[n.id, n.nation, n.cities, domesticPolicies.indexOf(n.domesticPolicy), ...projectKeys.map(p => n.projectNames.includes(p))]] : [])], errors: [] };
    const selectedQuote = type === "DBCity" && cols.length === 4 && cols[0] === "{getid}" && cols[1] === "{getnationid}";
    const aggregate = type === "DBNation" && cols.length === 2 && cols[0] === "{getnation_id}";
    const column = selectedQuote ? cols[3] : aggregate ? cols[1] : undefined;
    const match = typeof column === "string" ? /^\{getbuy(infra|land)cost\((.*)\)\}$/.exec(column) : null;
    if (!match) return undefined;
    if (!n) return { cells: [cols], errors: [] };
    const flags = Object.fromEntries(match[2].split(" ").map(s => s.split(":")));
    const isInfra = match[1] === "infra";
    const target = Number(flags[isInfra ? "toInfra" : "toLand"]);
    const force = (key: string, project: string) => flags[key] === "true" || n.projectNames.includes(project);
    const policy = flags[isInfra ? "forceUrbanization" : "forceRAPolicy"] === "true" ||
        n.domesticPolicy === (isInfra ? "URBANIZATION" : "RAPID_EXPANSION");
    const factor = 1 - .05 * Number(force("forceAEC", "ADVANCED_ENGINEERING_CORPS"))
        - .05 * Number(force(isInfra ? "forceCFCE" : "forceALA", isInfra ? "CENTER_FOR_CIVIL_ENGINEERING" : "ARABLE_LAND_AGENCY"))
        - (policy ? .05 + .025 * Number(force("forceGSA", "GOVERNMENT_SUPPORT_AGENCY")) + .0125 * Number(force("forceBDA", "BUREAU_OF_DOMESTIC_AFFAIRS")) : 0);
    if (!Number.isFinite(target) || target <= 0 || target > 20000) throw new Error("Lab fixture: invalid growth target");
    const quote = (from: number) => from < target ? (isInfra ? infra : land)(from, target) * factor : 0;
    if (selectedQuote) {
        const city = cityRows(n).find(row => row[0] === Number(selectedId));
        if (!city || cols[2] !== (isInfra ? "{getinfra}" : "{getland}")) return { cells: [cols], errors: [] };
        const from = city[isInfra ? 2 : 3];
        return { cells: [cols, [city[0], n.id, from, quote(from)]], errors: [] };
    }
    const value = cityRows(n).reduce((total, row) => total + quote(row[isInfra ? 2 : 3]), 0);
    return { cells: [cols, [n.id, value]], errors: [] };
}
export function growthCommand(name: string, args: Args) {
    const cmd = name.replaceAll("/", " ");
    if (cmd === "research cost") {
        const id = Number(read(args.nation)?.match(/(?:id=)?(\d+)$/)?.[1]);
        const n = nations.find(n => n.id === id);
        if (!n || args.start_level) throw new Error("Lab fixture: known nation expected");
        const upgrades: string[] = [];
        let money = 0, steel = 0;
        const levels = researchLevels(n);
        for (const [_, kind, raw] of (read(args.end_level) ?? "").matchAll(/([A-Z_]+)\s*=\s*(\d+)/g)) {
            const i = researchKinds.indexOf(kind), target = Number(raw), start = levels[i];
            if (i < 0 || target < start || target > 20) throw new Error("Lab fixture: invalid research levels");
            const count = target - start;
            const cost = Math.round(count * 1200000 * (read(args.military_doctrine) === "true" ? .95 : 1));
            money += cost; steel += count * 350;
            upgrades.push(`**${kind}:** ${start} -> ${target}: worth ~$ `.trimEnd() + `${(cost + count * 350 * 4000).toLocaleString("en-US")}\n- cost: \x60{money=${cost},steel=${count * 350}}\x60\n`);
        }
        if (!upgrades.length) throw new Error("Lab fixture: no upgrades");
        return [{ content: upgrades.join("") + `\n**Total Cost:** worth~$${(money + steel * 4000).toLocaleString("en-US")}\n- cost: \x60{money=${money},steel=${steel}}\x60\n` }];
    }
    if (cmd === "city cost") {
        const from = Number(read(args.currentCity)), to = Number(read(args.maxCity));
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > 100) throw new Error("Lab fixture: invalid city range");
        let total = 0;
        for (let i = from; i < to; i++) {
            const d = i + 1 - 40.8216 * .25;
            total += Math.max(100000 * (i + 1) ** 2, 100000 * d ** 3 + 150000 * d + 75000);
        }
        if (read(args.manifestDestiny) === "true") total *= 1 - .05 - (read(args.governmentSupportAgency) === "true" ? .025 : 0) - (read(args.domestic_affairs) === "true" ? .0125 : 0);
        return [{ content: price(total) }];
    }
    if (cmd === "infra roi" || cmd === "land roi") {
        const city = Number(read(args.city)?.replace("city/id=", ""));
        const level = Number(read(args[cmd === "infra roi" ? "infraLevel" : "landLevel"]));
        if (!nations.some(n => cityRows(n).some(row => row[0] === city)) || !Number.isFinite(level))
            throw new Error("Lab fixture: unknown city or ROI level");
        // Source-shaped synthetic optimized-build return, not a reproduction of the optimizer.
        return [{ content: `${cmd === "infra roi" ? "Infra" : "Land"}: ${level - 50}->${level} will break even in 38 days` }];
    }
    return undefined;
}

const quoteHeaders = [
    "nationId", "project", "owned", "requiredCities", "maxCities", "missingProjects", "freeSlots", "projectTurns",
    "cost", "value", "blockers", "technologicalAdvancement", "governmentSupportAgency", "domesticAffairs",
    "baseCost", "baseValue", "requiredProjects", "additionalRequirementsMet", "hasRoi",
];
export function growthProjectQuotes(args: Args) {
    const id = Number(read(args.nation)?.match(/(?:id=)?(\d+)$/)?.[1]);
    const n = nations.find(n => n.id === id);
    if (!n) throw new Error("Lab fixture: unknown nation");
    const ta = read(args.technologicalAdvancement) === "true" || n.domesticPolicy === "TECHNOLOGICAL_ADVANCEMENT";
    const gsa = read(args.governmentSupportAgency) === "true" || n.projectNames.includes("GOVERNMENT_SUPPORT_AGENCY");
    const bda = read(args.domesticAffairs) === "true" || n.projectNames.includes("BUREAU_OF_DOMESTIC_AFFAIRS");
    const factor = ta ? 1 - .05 - (gsa ? .025 : 0) - (bda ? .0125 : 0) : 1;
    // Representative synthetic rows, not live project prices or real eligibility.
    const projects = [
        ["CENTER_FOR_CIVIL_ENGINEERING", 0, [], 3e6, 1000, true],
        ["ADVANCED_ENGINEERING_CORPS", 0, ["CENTER_FOR_CIVIL_ENGINEERING"], 10e6, 2500, true],
        ["ARABLE_LAND_AGENCY", 0, [], 4e6, 1500, true],
        ["INTERNATIONAL_TRADE_CENTER", 0, [], 8e6, 2000, true],
        ["IRON_DOME", 0, [], 15e6, 1000, false],
        ["INTELLIGENCE_AGENCY", 0, [], 5e6, 2000, false],
        ["BUREAU_OF_DOMESTIC_AFFAIRS", 0, ["GOVERNMENT_SUPPORT_AGENCY"], 25e6, 4500, false],
        ["GOVERNMENT_SUPPORT_AGENCY", 0, [], 20e6, 2000, true],
        ["MILITARY_DOCTRINE", 0, [], 20e6, 3500, false],
        ["SPACE_PROGRAM", 10, [], 10e6, 2000, false],
        ["MILITARY_RESEARCH_CENTER", 11, [], 30e6, 2500, false],
        ["SURVEILLANCE_NETWORK", 16, ["SPY_SATELLITE"], 50e6, 4000, false],
        ["NUCLEAR_LAUNCH_FACILITY", 21, ["NUCLEAR_RESEARCH_FACILITY"], 100e6, 5000, false],
    ] as const;
    return { cells: [quoteHeaders, ...projects.map(([project, min, required, money, steel, roi]) => {
        const owned = n.projectNames.includes(project), missing = required.filter(p => !n.projectNames.includes(p));
        const blockers = [...(owned ? ["Already has: " + project] : []), ...(n.cities < min ? ["Requires " + min + " cities"] : []), ...(missing.length ? ["Missing required projects"] : [])];
        return [n.id, project, owned, min, 2147483647, missing, 2, Math.max(0, n.projectTurns),
            { MONEY: money * factor, STEEL: steel * factor }, (money + steel * 4000) * factor, blockers,
            ta, gsa, bda, { MONEY: money, STEEL: steel }, money + steel * 4000, required, true, roi];
    })], errors: [] };
}
