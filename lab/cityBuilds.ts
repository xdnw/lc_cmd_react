import { assertArgs, findNation, guilds, scalar, self, type Args, type LabState } from "./fixtures";

// Deliberately finite synthetic examples of GetBuild/AssignBuild and the city
// calculators' actual response shapes. No game evaluation or mutation.
const keys = "coalpower oilpower windpower nuclearpower coalmine oilwell uramine leadmine ironmine bauxitemine farm gasrefinery aluminumrefinery munitionsfactory steelmill policestation hospital recyclingcenter subway supermarket bank mall stadium barracks factory hangars drydock".split(" ");
function build(fields: Record<string, number>): Record<string, number> {
    const improvements = Object.fromEntries(keys.map(key => ["imp_" + key, fields[key] ?? 0]));
    const total = Object.values(improvements).reduce((sum, n) => sum + n, 0);
    return { infra_needed: total * 50, imp_total: total, ...improvements };
}
const current = build({ nuclearpower: 1, bauxitemine: 6, aluminumrefinery: 4, hospital: 2, recyclingcenter: 2, bank: 3, mall: 2, barracks: 5, factory: 2, hangars: 5 });
const second = build({ nuclearpower: 1, oilwell: 5, gasrefinery: 4, hospital: 2, bank: 4, barracks: 5, factory: 1, hangars: 5 });
const recommended = build({ nuclearpower: 1, bauxitemine: 8, aluminumrefinery: 5, hospital: 2, recyclingcenter: 2, bank: 4, mall: 2, barracks: 5, factory: 2, hangars: 5 });
const candidate = build({ nuclearpower: 1, bauxitemine: 8, aluminumrefinery: 5, hospital: 2, recyclingcenter: 2, bank: 2, barracks: 5, factory: 2, hangars: 5 });
const tick = String.fromCharCode(96).repeat(3);
const code = (value: object) => tick + "json\n" + JSON.stringify(value, null, 2) + "\n" + tick;
const cityLink = (id: number) => "[" + id + "](<https://politicsandwar.com/city/id=" + id + ">)";
function readBuild(raw: string | undefined): Record<string, number> {
    // The frontend's existing command binding supports unquoted map keys.
    if (!raw || !raw.startsWith("{")) throw new Error("Lab: expected a full build");
    return JSON.parse(raw.replace(/([{,])\s*([a-z_]+)\s*:/g, '$1"$2":'));
}
type PolicyBuild = { min: number; max: number; build: Record<string, number> };
const policies = new WeakMap<LabState, Map<string, PolicyBuild[]>>();
function policy(state: LabState) {
    let configured = policies.get(state);
    if (!configured) {
        configured = new Map([
            ["growth", [{ min:10, max:19, build:recommended }, { min:20, max:2147483647, build:recommended }]],
            ["war", [{ min:1, max:1, build:second }]],
        ]);
        policies.set(state, configured);
    }
    return configured;
}
export function cityBuildCommand(state: LabState, name: string, args: Args): object[] | undefined {
    const path = name.replaceAll("/", " ").toLowerCase();
    if (!["build get","build listall","build add","build delete","build assign","city revenue","building cost","city optimalbuild"].includes(path)) return undefined;
    const member = self(state);
    if (path === "build listall") {
        assertArgs(args);
        return state.guild === guilds[0].id ? [{ content: "**Build Categories**:\n" +
            [...policy(state)].map(([name, entries]) => "**" + name + "**:\n" + entries.map(entry => "- " + entry.min + "-" + entry.max + "\n").join("")).join(""), success: true }] :
            [{ content: "No permission: Requires MEMBER", success:false }];
    }
    if (path === "build add" || path === "build delete") {
        if (state.guild !== guilds[0].id || state.profile !== "officer") return [{ content:"No permission: Requires ECON", success:false }];
        const configured = policy(state);
        const category = (scalar(args, "category") ?? "").toLowerCase();
        const existing = configured.get(category) ?? [];
        if (path === "build delete") {
            assertArgs(args, "category", "minCities");
            const minimum = Number(scalar(args, "minCities"));
            if (!configured.has(category)) return [{ content: "No builds found in category: `" + category + "`. Options: " + [...configured.keys()].join(", ") }];
            if (!existing.some(entry => entry.min === minimum)) return [{ content: "No build found with min-cities: `" + minimum + "`. Options: " + existing.map(entry => entry.min).join(", ") }];
            const remaining = existing.filter(entry => entry.min !== minimum);
            if (remaining.length) configured.set(category, remaining); else configured.delete(category);
            return [{ content: "Deleted builds with min-cities: `" + minimum + "`" }];
        }
        assertArgs(args, "category", "ranges", "build");
        const selected = readBuild(scalar(args, "build"));
        const ranges = (scalar(args,"ranges") ?? "").split(",").map(range => {
            const match = range.match(/^c(\d+)(?:-(\d+)|(\+))?$/i);
            if (!match || !category) throw new Error("Lab: invalid build policy arguments");
            return { min: Number(match[1]), max: match[3] ? 2147483647 : Number(match[2] ?? match[1]), build:selected };
        });
        const next = new Map(existing.map(entry => [entry.min, entry]));
        for (const range of ranges) next.set(range.min, range);
        configured.set(category, [...next.values()]);
        const overlaps = existing.flatMap(old => ranges.filter(range => Math.max(old.min, range.min) <= Math.min(old.max, range.max)).map(() =>
            "- Overlaps with (category, min-city, max-city) " + category + " " + old.min + " " + old.max + ". Use /build delete to delete it."));
        return [{ content: "Added build: " + tick + JSON.stringify(selected) + tick + (overlaps.length ? "\n" + overlaps.join("\n") : "") }];
    }
    if (path === "build get" || path === "build assign" || path === "city revenue") {
        const target = findNation(scalar(args, "nation") ?? String(member.id));
        if (target.id !== 92001 && (path === "city revenue" || target.id !== 92002)) return [{ content: "Lab: build data not seeded for this nation", success:false }];
    }
    if (path === "build get") {
        assertArgs(args, "nation");
        const target = findNation(scalar(args, "nation") ?? String(member.id));
        const ids = Array.from({ length: target.cities }, (_, i) => (target.id === 92001 ? 810001 : 820001) + i);
        return [{ content: target.nation + " has 2 unique builds in " + ids.length + " cities:", embeds: [
            { title: (ids.length - 1) + " cities", description: ids.slice(0,-1).map(cityLink).join(", ") + code({ ...current, age:401, land:3400 }) },
            { title: "1 cities", description: cityLink(ids.at(-1)!) + code(second) },
        ] }];
    }
    if (path === "build assign") {
        assertArgs(args, "category", "nation", "cities");
        if (state.guild !== guilds[0].id) return [{ content: "No permission: Requires MEMBER", success:false }];
        const category = scalar(args, "category") ?? "";
        const target = findNation(scalar(args, "nation") ?? String(member.id));
        const cities = Number(scalar(args, "cities") ?? target.cities);
        const configured = policy(state).get(category.toLowerCase());
        const selected = category.startsWith("{") ? readBuild(category) : configured?.find(entry => entry.min <= cities && entry.max >= cities)?.build;
        if (configured && !selected) return [{ content: "Invalid build: " + category, success:false }];
        if (!selected) return [{ content: "No category for: " + category + ". Available categories are: " + [...policy(state).keys()].join(", "), success:false }];
        if (category.startsWith("{") && (selected.imp_bank !== 4 && selected.imp_bank !== 2 || selected.imp_nuclearpower !== 1)) throw new Error("Lab: conversion only seeded for edited example or candidate");
        const cost = selected.imp_bank === 2 ? "{MONEY=1,200,000, STEEL=40, ALUMINUM=88}" : "{MONEY=1,850,000, STEEL=64, ALUMINUM=104}";
        return [{ embeds: [{ title: "Build", description:
            "1. Ensure you have the following resources:\n" + tick + cost + tick +
            "\n2. Go to <https://politicsandwar.com/city/improvements/bulk-import/>\n3. Copy the following build:\n" + code(selected) +
            "\n4. Check the checkbox and click the submit import button\n7. Repurchase military units." }] }];
    }
    if (path === "city optimalbuild") {
        assertArgs(args, "build", "days", "buildMMR", "age", "infra", "baseReducedInfra", "land", "radiation",
            "diseaseCap", "crimeCap", "minPopulation", "useRawsForManu", "moneyPositive", "nationalProjects",
            "geographicContinent", "taxRate", "writePlaintext", "calc_time");
        if (scalar(args, "build") !== "city/id=810001") return [{ content: "Lab: optimizer only seeded for city 810001", success:false }];
        return [{ embeds: [{ title: "$318,000 / day", description: code(candidate) +
            "\n Disease: 1.4\n Pollution: 60\n Crime: 0\n Commerce: 48/100\n Population: 160000\n Click Grant to request a grant" }] }];
    }
    if (path === "city revenue") {
        assertArgs(args, "city", "nation", "age", "land", "excludeNationBonus");
        const city = scalar(args,"city");
        const selected = city === "city/id=810001" ? current : city === "city/id=810001{imp_bank:0}" ? { ...current, imp_bank:0, imp_total:current.imp_total-3 } : readBuild(city);
        if (selected.imp_bank !== 0 && selected.imp_bank !== 2 && selected.imp_bank !== 3 && selected.imp_bank !== 4) throw new Error("Lab: revenue not seeded for this build");
        const comparative = scalar(args, "age") != null || scalar(args, "land") != null;
        if (comparative) {
            if (scalar(args, "age") !== "210" || scalar(args, "land") !== "2200") throw new Error("Lab: comparison must use the selected city's age and land");
        }
        const targetRevenue = selected.imp_bank === 2 ? "$318,000" : selected.imp_bank === 4 && selected.imp_bauxitemine === 8 ? "$310,000" : "$294,000";
        const resources = selected.imp_bank === 2 ? "{MONEY=225,000, ALUMINUM=28, COAL=-2}" : targetRevenue === "$310,000" ? "{MONEY=226,000, ALUMINUM=24}" : "{MONEY=210,000, ALUMINUM=24}";
        return [{ content: "Daily city revenue " + code(selected) + tick + resources + tick +
            "Converted total: " + targetRevenue + "\nAge: 210\nLand: 2200\nPopulation: 158000\nCommerce: 54", success:true }];
    }
    assertArgs(args, "build");
    const selected = readBuild(scalar(args, "build"));
    if (selected.imp_bank !== 4 && !(selected.imp_bank === 2 && selected.imp_bauxitemine === 8 && selected.imp_mall === 0)) throw new Error("Lab: cost only seeded for edited build or candidate");
    return [{ content: "{money:450000,steel:125,aluminum:252}", success:true }];
}
