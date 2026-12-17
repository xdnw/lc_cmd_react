// Isolated LAB-01 analytics cases; only the supported synthetic measures are evaluated.
import type { RankingResult, WebGraph, WebTable } from "../src/lib/apitypes";
import { guilds, nations } from "./nations";
import type { Args } from "./fixtures";
import { labDirectoryComparisonRows } from "./alliance";

const period = 7_200_000;
const scalar = (args: Args, key: string) => {
    const value = args[key];
    if (Array.isArray(value)) throw new Error("Lab analytics: expected a single " + key);
    return value;
};
function validateArgs(args: Args, allowed: readonly string[]) {
    for (const name of Object.keys(args)) if (!allowed.includes(name)) throw new Error("Lab analytics: unsupported argument " + name);
}
const allianceNames = new Map(guilds.map(g => [g.alliance, g.allianceName]));
const directoryRows = new Map(labDirectoryComparisonRows().map(row => [row[0], row]));
const directoryNames = new Map([...allianceNames, ...[...directoryRows.values()].map(row => [row[0], row[1]] as const)]);
const numeric = (value: string) => Number(value.replace(/^AA:|^nation:/i, ""));
function ids(value: string | undefined, allowed: number[]): number[] {
    if (!value) throw new Error("Lab analytics: choose explicit entities");
    return [...new Set(value.split(",").map(part => {
        const id = numeric(part.trim());
        if (!allowed.includes(id)) throw new Error("Lab analytics: unsupported selector " + part);
        return id;
    }))];
}
function nationIds(value: string | undefined): number[] {
    if (!value) throw new Error("Lab analytics: choose explicit nations or alliances");
    const selected = new Set<number>();
    for (const token of value.split(",").map(v => v.trim())) {
        if (/^AA:/i.test(token)) {
            const id = numeric(token);
            if (!allianceNames.has(id)) throw new Error("Lab analytics: unsupported alliance " + token);
            for (const nation of nations) if (nation.alliance_id === id) selected.add(nation.id);
        } else {
            for (const id of ids(token, nations.map(n => n.id))) selected.add(id);
        }
    }
    return [...selected];
}
const attr = (value: string | undefined): "cities" | "score" => {
    if (value?.toLowerCase() === "{getcities}") return "cities";
    if (value?.toLowerCase() === "{getscore}") return "score";
    throw new Error("Lab analytics fixture only supports cities and score");
};
function timestamp(value: string | undefined, fallback: number): number {
    if (!value) return fallback;
    const relative = /^(\d+)d$/.exec(value);
    if (relative) return Date.now() - Number(relative[1]) * 86400000;
    const parsed = Number(value.replace(/^timestamp:/, ""));
    if (Number.isFinite(parsed)) return parsed;
    const date = Date.parse(value);
    if (!Number.isFinite(date)) throw new Error("Lab analytics: invalid date");
    return date;
}
function compare(args: Args): WebGraph {
    validateArgs(args, ["metric", "alliances", "start", "end"]);
    const chosen = ids(scalar(args, "alliances"), [...directoryNames.keys()]);
    const metric = scalar(args, "metric");
    if (metric !== "CITY" && metric !== "SCORE" && metric !== "AIRCRAFT_PCT") throw new Error("Lab analytics fixture only supports CITY, SCORE and AIRCRAFT_PCT");
    const end = Math.floor(timestamp(scalar(args, "end"), Date.now()) / period);
    const start = Math.floor(timestamp(scalar(args, "start"), Date.now() - 30 * 86400000) / period);
    if (end < start || end - start > 32767 || end > Math.floor(Date.now() / period)) throw new Error("Lab analytics: invalid comparison interval");
    const steps = Math.min(121, end - start + 1);
    const xs = Array.from({ length: steps }, (_, i) => steps === 1 ? 0 : Math.round(i * (end - start) / (steps - 1)));
    const series = chosen.map((id, j) => {
        const members = nations.filter(n => n.alliance_id === id && n.position > 1 && n.vm_turns === 0);
        const seed = directoryRows.get(id);
        const total = metric === "AIRCRAFT_PCT"
            ? seed ? .35 + (id % 13) * .04 : members.reduce((sum, n) => sum + n.aircraft, 0) / Math.max(1, members.reduce((sum, n) => sum + n.cities * 75, 0))
            : seed ? seed[metric === "CITY" ? 4 : 3] : members.reduce((sum, n) => sum + (metric === "CITY" ? n.cities : n.score), 0);
        // Synthetic history approaching the fixture snapshot, not real historical data.
        return xs.map(t => {
            const value = total * (0.73 + 0.27 * (t / Math.max(1, end - start))) * (1 + 0.025 * Math.sin((t - (end - start)) / 37 + j) * (1 - t / Math.max(1, end - start)));
            return metric === "AIRCRAFT_PCT" ? value : Math.round(value);
        });
    });
    const label = metric === "CITY" ? "Cities" : metric === "SCORE" ? "Score" : "Aircraft capacity %";
    return { title: label + " by alliance", x: "Date", y: label,
        time_format: "TURN_TO_DATE", number_format: metric === "AIRCRAFT_PCT" ? "PERCENTAGE_ONE" : "SI_UNIT", type: "LINE", origin: start, labels: chosen.map(id => directoryNames.get(id)!), data: [xs, ...series] };
}
function compareTier(args: Args): WebGraph {
    const keys = Array.from({length: 10}, (_, i) => "coalition" + (i+1));
    validateArgs(args, ["metric", "groupBy", "total", "includeApps", "includeVm", "includeInactive", "snapshotDate", ...keys]);
    if (scalar(args,"snapshotDate")) throw new Error("Lab tier snapshot is not seeded");
    if (scalar(args,"groupBy")?.toLowerCase() !== "{getcities}") throw new Error("Lab tier grouping supports cities only");
    const metric = scalar(args,"metric")?.toLowerCase();
    const metricValue = (n: typeof nations[number]) => {
        switch (metric) {
            case "{getnations}": return 1;
            case "{getavg_infra}": return n.avg_infra;
            case "{getscore}": return n.score;
            case "{getaircraft}": return n.aircraft;
            case "{getsoldiers}": return n.soldier;
            case "{gettanks}": return n.tank;
            case "{getships}": return n.ship;
            default: throw new Error("Lab tier measure not seeded");
        }
    };
    const flag = (name: string) => scalar(args,name)?.toLowerCase() === "true";
    const labels = keys.flatMap(key => scalar(args,key) ? [scalar(args,key)!] : []);
    const populations = labels.map(label => {
        const selected = new Set(nationIds(label));
        return nations.filter(n => selected.has(n.id) && (flag("includeApps") || n.position > 1)
            && (flag("includeVm") || n.vm_turns === 0) && (flag("includeInactive") || Date.now()-n.active_ms <= 5*86400000));
    });
    const cities = populations.flatMap(group => group.map(n => n.cities));
    const min = cities.length ? Math.min(...cities) : 0, max = cities.length ? Math.max(...cities) : 0;
    const xs = Array.from({length:max-min+1}, (_,i)=>min+i);
    return { title: "Tier comparison", x: "Cities", y: metric === "{getnations}" ? "Nations" : scalar(args,"metric")!,
        time_format: "SI_UNIT", number_format: "SI_UNIT", type: "LINE", origin: min, labels,
        data: [xs.map(x => x-min), ...populations.map(group => xs.map(cities => {
            const cohort = group.filter(n => n.cities === cities);
            const sum = cohort.reduce((total,n) => total + metricValue(n), 0);
            return flag("total") ? sum : sum / Math.max(1,cohort.length);
        }))] };
}
function rank(name: string, args: Args): RankingResult {
    validateArgs(args, name === "allianceattributeranking" ? ["attribute", "alliances", "reverseOrder", "highlight"] : ["nations", "attribute", "groupByAlliance", "reverseOrder", "snapshotDate", "total", "title"]);
    if (scalar(args, "snapshotDate")) throw new Error("Lab analytics: historical nation snapshots are not seeded");
    const field = attr(scalar(args, "attribute"));
    const byAlliance = name === "allianceattributeranking" || scalar(args, "groupByAlliance")?.toLowerCase() === "true";
    const allianceEndpoint = name === "allianceattributeranking";
    const selected = allianceEndpoint
        ? (scalar(args, "alliances") ? ids(scalar(args, "alliances"), [...allianceNames.keys()]) : [...allianceNames.keys()])
        : nationIds(scalar(args, "nations"));
    const population = allianceEndpoint
        ? nations.filter(n => selected.includes(n.alliance_id) && n.position > 1)
        : nations.filter(n => selected.includes(n.id));
    const values = new Map<number, number[]>();
    for (const n of population) {
        const id = byAlliance ? n.alliance_id : n.id;
        if (id <= 0) continue;
        const list = values.get(id) ?? [];
        list.push(n[field]);
        values.set(id, list);
    }
    const rows = [...values].map(([id, list]) => ({ id, value: list.reduce((a,b) => a+b,0) / (byAlliance && !allianceEndpoint && scalar(args, "total")?.toLowerCase() !== "true" ? list.length : 1) }));
    rows.sort((a,b) => (scalar(args,"reverseOrder")?.toLowerCase() === "true" ? a.value-b.value : b.value-a.value) || a.id-b.id);
    const keyType = byAlliance ? "ALLIANCE" : "NATION";
    const highlight = scalar(args,"highlight");
    return { kind: allianceEndpoint ? "ALLIANCE_ATTRIBUTE" : "NATION_ATTRIBUTE", keyType, keyIds:rows.map(r=>r.id),
        valueColumns:[{kind:"PRIMARY",format:"NUMBER",values:rows.map(r=>r.value)}],
        sectionRanges:[{kind:byAlliance?"ALLIANCES":"NATIONS",rowOffset:0,rowCount:rows.length}],
        highlightedIds:highlight ? ids(highlight,[...allianceNames.keys()]) : [], asOfMs:Date.now() };
}
// Only the exact typed hydration recipe belongs here; all other TABLE behavior stays
// with the existing lab fixture.
function hydration(args: Args): WebTable | undefined {
    const columns = Array.isArray(args.columns) ? args.columns : [args.columns];
    const kind = scalar(args,"type");
    const expected = kind === "DBAlliance" ? ["{getid}","{getname}"] : ["{getid}","{getname}","{getalliance_id}","{getalliancename}"];
    if (columns.join(",") !== expected.join(",")) return undefined;
    const selector = scalar(args,"selection_str");
    if (!selector) return undefined;
    if (kind === "DBAlliance") {
        const selected = ids(selector,[...directoryNames.keys()]);
        return { cells: [expected,...selected.map(id=>[id,directoryNames.get(id)!])], errors:[] };
    }
    if (kind === "DBNation" && /^\d+(,\d+)*$/.test(selector)) {
        const selected = ids(selector,nations.map(n=>n.id));
        return {cells:[expected,...nations.filter(n=>selected.includes(n.id)).map(n=>[n.id,n.nation,n.alliance_id,n.alliance])],errors:[]};
    }
    return undefined;
}
export function analyticsFixture(name: string, args: Args): WebGraph | RankingResult | WebTable | undefined {
    const key = name.toLowerCase();
    if (key === "metric_compare_by_turn") return compare(args);
    if (key === "comparetierstats") return compareTier(args);
    if (key === "allianceattributeranking" || key === "nationattributeranking") return rank(key,args);
    if (key === "table") return hydration(args);
    return undefined;
}

// The Locutus viewable metric endpoint and DBAlliance option/identity reads
// have no account or guild parameter. Keep this guest fixture narrowly scoped.
export function publicAllianceAnalysisFixture(name: string, args: Args) {
    if (name === "metric_compare_by_turn") return compare(args);
    if (name === "comparetierstats") return compareTier(args);
    if (name === "table" && scalar(args, "type") === "DBAlliance") return hydration(args);
    if (name === "input_options" && scalar(args, "type") === "DBAlliance") {
        validateArgs(args, ["type"]);
        return { size: directoryNames.size, key_numeric: [...directoryNames.keys()], text: [...directoryNames.values()] };
    }
    return undefined;
}
