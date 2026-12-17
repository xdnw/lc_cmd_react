import type { WebTable } from "../src/lib/apitypes";
import type { Args, LabState } from "./fixtures";
import { guilds, nations, wars } from "./nations";

const columns = ["{getwarid}", "{getattacker_id}", "{getdefender_id}", "{getattacker_aa}", "{getdefender_aa}",
    "{getstatus}", "{getwartype}", "{getdate}", "{getnation(attacker:true).getnation}", "{getnation(attacker:false).getnation}",
    "{getnation(attacker:true).getalliance_id}", "{getnation(attacker:false).getalliance_id}",
    "{getnation(attacker:true).getalliancename}", "{getnation(attacker:false).getalliancename}"];
const referenceTime = Date.now();

// Ended fixtures are separate from the own-war seeds.
const historical = [
    [93090, 92007, 92001, 91002, 91001, 2, 2, Date.parse("2026-10-12T23:40:00Z")],
    [93091, 92003, 92017, 0, 91002, 3, 0, Date.parse("2026-10-12T09:00:00Z")],
];

function warRows() {
    const current = wars.map((war, i) => {
        const att = nations.find(n => n.id === war.attacker)!;
        const def = nations.find(n => n.id === war.defender)!;
        return [war.id, att.id, def.id, war.id === 93004 ? 0 : att.alliance_id, def.alliance_id,
            war.peace === 1 ? 5 : war.peace === -1 ? 4 : 0, war.warType ?? null, referenceTime - (i + 4) * 3600000];
    });
    return [...current, ...historical].map(row => {
        const att = nations.find(n => n.id === row[1])!;
        const def = nations.find(n => n.id === row[2])!;
        return [...row, att.nation, def.nation, att.alliance_id, def.alliance_id, att.alliance, def.alliance];
    });
}

export function exactAllianceWarFixture(selection: string, requested: unknown[]): WebTable | undefined {
    if (requested.join("|") !== columns.join("|")) return undefined;
    if (!/^\d+$/.test(selection)) throw new Error("Lab fixture: exact war ID required.");
    return { cells: [columns, ...warRows().filter(row => String(row[0]) === selection)] };
}

export function allianceWarsFixture(args: Args): WebTable {
    const allianceId = /^AA:(\d+)$/.exec(String(args.coalition1 ?? ""))?.[1];
    const id = Number(allianceId);
    const tokens = String(args.coalition1 ?? "").split(",");
    const group = tokens.every(token => /^nation:\d+$/.test(token))
        ? new Set(tokens.map(token => Number(token.slice(7)))) : null;
    const validGroup = group && [...group].every(nationId => nations.some(n => n.id === nationId));
    const history = args.includeInactiveWars === "true";
    const start = Number(args.startTime), end = Number(args.endTime);
    const validPeriod = history
        ? args.allowedWarStatuses === undefined && Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end
        : args.includeInactiveWars === "false" && args.allowedWarStatuses === "ACTIVE,DEFENDER_OFFERED_PEACE,ATTACKER_OFFERED_PEACE" && args.startTime === undefined && args.endTime === undefined;
    if (!(validGroup || guilds.some(g => g.alliance === id)) || !validPeriod ||
        args.onlyOffensiveWars !== "false" || args.onlyDefensiveWars !== "false" ||
        Object.keys(args).some(k => !["coalition1", "columns", "includeInactiveWars", "allowedWarStatuses", "onlyOffensiveWars", "onlyDefensiveWars", "startTime", "endTime"].includes(k)) ||
        !Array.isArray(args.columns) || args.columns.join("|") !== columns.join("|")) {
        throw new Error("Lab fixture: expected explicit scope, war columns and current statuses or declaration dates.");
    }
    return { cells: [columns, ...warRows().filter(row => {
        if (group ? !group.has(Number(row[1])) && !group.has(Number(row[2])) : row[3] !== id && row[4] !== id) return false;
        return history ? Number(row[7]) >= start && Number(row[7]) <= end : [0, 4, 5].includes(Number(row[5]));
    })] };
}

// Representative source-shaped recommendations, not a competing counter
// algorithm. The synthetic officer has MILCOM for this case; no live role claim.
export function counterFixture(state: LabState, args: Args): object[] {
    const target = String(args.target ?? "");
    if (!["nation:92007", "92007", "https://politicsandwar.com/nation/id=92007"].includes(target) ||
        state.guild !== guilds[0].id || state.profile !== "officer") {
        throw new Error("Lab fixture: no counter recommendation for this scope or target.");
    }
    if (Object.entries(args).some(([key, value]) => key !== "target" &&
        !(key === "filterWeak" && /^(true|false)$/i.test(String(value))) &&
        !(/^(allowMaxOffensives|onlyOnline|requireDiscord|allowSameAlliance|includeInactive|includeNonMembers|ping)$/.test(key) && /^false$/i.test(String(value))))) {
        throw new Error("Lab fixture: counter options not seeded for this exact case.");
    }
    const facts = (score: number, active: string, cities: number, infra: number, soldiers: number, tanks: number, aircraft: number, ships: number, off: number, def: number, spies: number) =>
        '\n```' + `${score} ns | ${active} 🕒 | ${cities} 🏙 | ${infra} 🏗 | ${soldiers} 💂 | ${tanks} ⚙ | ${aircraft} ✈ | ${ships} ⛵ | ${off} 🗡 | ${def} 🛡 | ${spies} 🔍` + '```';
    return [{ id: 93410, timestamp: Date.now(), author: "900000000000000001", content: "**Enemy: **<https://politicsandwar.com/nation/id=92007> |    Iron Shoals |    Iron Dominion" +
        facts(2350, "1h2m", 17, 1700, 280000, 9000, 1100, 35, 1, 2, 0) + "\n**Counters**\n" +
        "ONLINE | Rowan / `<@900000000000000202>` <https://politicsandwar.com/nation/id=92002> |       Northglass |     Copper Coast" +
        facts(2480, "4m", 18, 1750, 270000, 10500, 1500, 40, 2, 0, 60) + "\n" +
        "<https://politicsandwar.com/nation/id=92003> |    Meridian Vale |     Copper Coast" +
        facts(2600, "2h", 20, 1900, 330000, 13000, 1300, 50, 1, 1, 0) + "\n\n" +
        "__**note:**__\n- Removed `1` nations in active wars" }];
}

/** Source-shaped spy-counter result for the same selected enemy. The fixture
 * does not reproduce spy count refresh, eligibility or the damage algorithm. */
export function spyCounterFixture(state: LabState, args: Args): object[] {
    const ops = String(args.operations ?? "").split(",");
    if (!["92007", "nation:92007", "https://politicsandwar.com/nation/id=92007", "Iron Shoals"].includes(String(args.enemy)) ||
        state.guild !== guilds[0].id || !["officer", "member"].includes(state.profile) ||
        !ops.length || ops.some(op => !["SPIES","SOLDIER","TANKS","AIRCRAFT","SHIPS","MISSILE","NUKE"].includes(op)) ||
        Object.keys(args).some(key => !["enemy", "operations", "counterWith", "minSuccess"].includes(key))) {
        throw new Error("Lab fixture: expected exact enemy and supported operation choices.");
    }
    const population = String(args.counterWith ?? "");
    if (population && !["92002", "nation:92002", "https://politicsandwar.com/nation/id=92002", "AA:91001"].includes(population))
        throw new Error("Lab fixture: unseeded spy counter population.");
    const minimum = Number(args.minSuccess ?? 0);
    if (!Number.isInteger(minimum) || minimum < 0 || minimum > 100) throw new Error("Lab fixture: invalid success cutoff.");
    const link = (id: number, name: string, allianceId: number, alliance: string) =>
        "[" + name + "](<https://politicsandwar.com/nation/id=" + id + ">) | [" + alliance + "](<https://politicsandwar.com/alliance/id=" + allianceId + ">)";
    const ranked = [
        { id: 92002, name: "Northglass", operation: "SPIES", odds: 92, text: "SPIES (covert) with 48 spies (92% for $610,000net damage) killing 12 spies" },
        { id: 92003, name: "Meridian Vale", operation: "AIRCRAFT", odds: 96.25, text: "AIRCRAFT (normal) with 40 spies (96.25% for $495,120.75net damage) killing 15.5 aircraft" },
        { id: 92001, name: "Alder Reach", operation: "SHIPS", odds: 71.5, text: "SHIPS (covert) with 20 spies (71.5% for $-120.25net damage) killing .75 navy" },
    ].filter(row => ops.includes(row.operation) && (!population || population === "AA:91001" || row.id === 92002));
    const progress = {content: "Please wait...", id: 93410, timestamp: Date.now(), author: "900000000000000001", buttons: []};
    if (!ranked.length) return [progress, {content: "No nations found", buttons: []}];
    const candidates = ranked.filter(row => row.odds > minimum)
        .map(row => link(row.id, row.name, 91001, "Copper Coast") + "\n" + row.text + "\n").join("");
    const enemy = "**Enemy:** " + link(92007, "Iron Shoals", 91002, "Harbor Council") + "\n**Spies: **24\n" +
        "``` 2350 ns | Online | 17 🏙 | 1700 🏗 | FORTRESS | 1🗡 | 2🛡`````` 280000 💂 | 9000 ⚙ | 1100 ✈ | 35 ⛵ | 24 🔎```";
    return [progress, {id: 93411, timestamp: Date.now(), author: "900000000000000001",
        embeds: [{title: "Recommended ops", description: candidates + enemy}], buttons: []}];
}

/** Exact single-war cost/reimbursement fixture. Deliberately not a war
 * valuation or eligibility simulator; one source-shaped eligible counter
 * and one old war, with a per-guild duplicate marker. */
const reimbursedWars = new WeakMap<LabState, Set<string>>();
export function warCostFixture(state: LabState, args: Args): object[] {
    if (Object.keys(args).some(key => key !== "war" && key !== "reimburse") ||
        typeof args.war !== "string" || !["93002", "93090"].includes(args.war) ||
        (args.reimburse !== undefined && args.reimburse !== "true")) {
        throw new Error("Lab fixture: unsupported exact-war cost request");
    }
    const id = args.war;
    const eligible = id === "93002" && state.guild === guilds[0].id && state.profile === "officer";
    const key = state.guild + ":" + id;
    const reimbursed = reimbursedWars.get(state) ?? new Set<string>();
    const already = "Already reimbursed:\n{money=350000,gasoline=40,munitions=20} to https://politicsandwar.com/nation/war/timeline/war=" + id;
    if (args.reimburse === "true") {
        if (!eligible) return [{ content: "This war is not eligible for reimbursement.", success: false }];
        if (reimbursed.has(key)) return [{ content: already, success: true }];
        reimbursed.add(key); reimbursedWars.set(state, reimbursed);
        return [{ content: "Done:\n- Added {money=350000,gasoline=40,munitions=20} to https://politicsandwar.com/nation/id=92001 note:`#deposit`\nTotal added: `{money=350000,gasoline=40,munitions=20}` worth: ~$560,000", success: true }];
    }
    const frames: object[] = [];
    if (eligible && reimbursed.has(key)) frames.push({ content: already });
    else if (eligible) frames.push({
        embeds: [{ title: "Reimburse: ~$560,000", description: "Type: defensive counter\nAmt: {money=350000,gasoline=40,munitions=20}" }],
        buttons: [
            { label: "Reimburse", cmd: JSON.stringify({ war: id, reimburse: "true", "": "stats_war warcost" }) },
            { label: "War Info", cmd: JSON.stringify({ warId: id, "": "war card" }) },
        ],
    });
    const side = (name: string, units: string, infra: string, consumption: string, loot: string, buildings: string, total: string, converted: string) =>
        "**" + name + " losses:** (1 nations)\nUnits: ```" + units + "```Infra: `$" + infra + "`\nConsumption: ```" + consumption +
        "```Loot: ```" + loot + "```Buildings: ```" + buildings + "```Total: ```" + total + "```Converted Total: `$" + converted + "`\n";
    frames.push({ content: side("Iron Shoals", "{SOLDIER=1800,TANK=23}", "655,000", "{gasoline=60,munitions=50}", "{money=-200000}", "{}", "{money=455000,steel=23,gasoline=60,munitions=50}", "820,000") +
        "\n" + side("Alder Reach", "{SOLDIER=800}", "350,000", "{gasoline=40,munitions=20}", "{}", "{}", "{money=350000,gasoline=40,munitions=20}", "560,000"), success: true });
    return frames;
}
