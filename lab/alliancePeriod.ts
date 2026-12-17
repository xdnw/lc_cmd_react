// Source-shaped period rows for the isolated comparison walkthrough only.
// No simulation of historical acquisition or market prices.
const rows = [
    { name: "Copper Coast", id: 91001, now: 20, end: 10, score: 62000, netMembers: 2, netCities: 20, values: [600e6, 180e6, 60e6, -40e6], buys: 8, investment: [400e6, 200e6, 100e6, -20e6], revenue: 1400e6 },
    { name: "Harbor Council", id: 91002, now: 25, end: 40, score: 95000, netMembers: -5, netCities: -20, values: [-200e6, 800e6, 120e6, -300e6], buys: 12, investment: [600e6, 400e6, 200e6, -100e6], revenue: 2400e6 },
    { name: "Quiet Harbor", id: 91100, now: 0, end: 0, score: 0, netMembers: -3, netCities: -12, values: [-100e6, -200e6, -60e6, -40e6], buys: 0, investment: [0, 0, 0, 0], revenue: 0 },
    { name: "Silver Union", id: 91101, now: 2, end: 2, score: 900, netMembers: 0, netCities: 0, values: [0, 0, 0, -20e6], buys: 0, investment: [0, 0, 0, -20e6], revenue: -5000 },
    { name: "Amber League", id: 91102, now: 0, end: null, score: 0, netMembers: 0, netCities: 0, values: [0, 0, 0, 0], buys: 0, investment: [0, 0, 0, 0], revenue: null },
];
// Distinct event counts, unique nations and boundary assets: a rejoining
// nation can contribute multiple events; recruited cities are not join cities.
const boundaries = [
    { cityCount: 420, grossBuys: 10, grossBuyValue: 500e6, joinCityValue: 400e6,
        unique: { recruited: 2, joined: 3, left: 2, deleted: 0, vm_left: 1, vm_returned: 0 },
        joinEvents: 6, leaveEvents: 3,
        cities: { recruited: 2, joined: 23, left: 10, deleted: 0, vm_left: 5, vm_returned: 0 } },
    { cityCount: 850, grossBuys: 15, grossBuyValue: 750e6, joinCityValue: 350e6,
        unique: { recruited: 1, joined: 1, left: 5, deleted: 1, vm_left: 2, vm_returned: 1 },
        joinEvents: 2, leaveEvents: 5,
        cities: { recruited: 1, joined: 20, left: 40, deleted: 5, vm_left: 20, vm_returned: 9 } },
    { cityCount: 0, grossBuys: 0, grossBuyValue: 0, joinCityValue: 0,
        unique: { recruited: 0, joined: 0, left: 2, deleted: 1, vm_left: 0, vm_returned: 0 },
        joinEvents: 0, leaveEvents: 2,
        cities: { recruited: 0, joined: 0, left: 10, deleted: 2, vm_left: 0, vm_returned: 0 } },
    { cityCount: 30, grossBuys: 0, grossBuyValue: 0, joinCityValue: 0,
        unique: { recruited: 0, joined: 0, left: 0, deleted: 0, vm_left: 0, vm_returned: 0 },
        joinEvents: 0, leaveEvents: 0,
        cities: { recruited: 0, joined: 0, left: 0, deleted: 0, vm_left: 0, vm_returned: 0 } },
    { cityCount: 0, grossBuys: 0, grossBuyValue: 0, joinCityValue: 0,
        unique: { recruited: 0, joined: 0, left: 0, deleted: 0, vm_left: 0, vm_returned: 0 },
        joinEvents: 0, leaveEvents: 0,
        cities: { recruited: 0, joined: 0, left: 0, deleted: 0, vm_left: 0, vm_returned: 0 } }
];
const assetNames = ['cities', 'projects', 'land', 'infra'];
const sum = (values: number[]) => values.reduce((a,b)=>a+b,0);

const tierRanges = ["", ",#cities>=1,#cities<=9", ",#cities>=10,#cities<=19", ",#cities>=20,#cities<=29", ",#cities>=30,#cities<=39", ",#cities>=40,#cities<=49", ",#cities>=50"];
const tierSnapshots: Array<[number[], number[] | null]> = [
    [[2,4,6,5,2,1], [2,6,6,3,1,0]],
    [[1,3,5,6,6,4], [3,6,7,7,5,2]],
    [[0,0,0,0,0,0], [0,1,2,0,0,0]],
    [[0,1,1,0,0,0], [0,1,1,0,0,0]],
    [[0,0,0,0,0,0], null],
];

function tierFixture(columns: (string | undefined)[], selected: ReadonlySet<number>) {
    const packed = columns.find(col => col?.includes("|~|"));
    const period = packed?.match(/timestamp: ([^)}]+)\)\.countnations\}\|~\|\{getnations\(filter: #ismember[^ ]* timestamp: ([^)}]+)\)\.countnations\}/);
    if (!period) throw new Error("Lab fixture: invalid packed tier period");
    const [, current, baseline] = period;
    const count = (range: string, timestamp: string) => `{getnations(filter: #ismember${range} timestamp: ${timestamp}).countnations}`;
    const expressions = tierRanges.map(range => `${count(range, current)}|~|${count(range, baseline)}`);
    const result = rows.map((row, rowIndex) => {
        const [currentCounts, baselineCounts] = tierSnapshots[rowIndex];
        return columns.map(col => {
            if (col === "{getmarkdownurl}") return `[${row.name}](https://politicsandwar.com/alliance/id=${row.id})`;
            const tier = expressions.indexOf(col ?? "");
            if (tier < 0) throw new Error("Lab fixture: unsupported tier expression: " + col);
            const n = tier === 0 ? sum(currentCounts) : currentCounts[tier - 1];
            const old = baselineCounts == null ? "NA" : tier === 0 ? sum(baselineCounts) : baselineCounts[tier - 1];
            return `${n}|~|${old}`;
        });
    });
    // Packed strings from the native table endpoint have no builtin numeric renderer.
    return { cells: [columns, ...result.filter((_, i) => selected.has(rows[i].id))], renderers: columns.map(() => "normal"), errors: [] };
}

export function alliancePeriodFixture(selection: string | undefined, columns: (string | undefined)[]) {
    if (process.env.LAB_ALLIANCE_PERIOD !== "1") return undefined;
    const selected = selection === "*" ? new Set(rows.map(row => row.id)) :
        /^(AA:\d+)(,AA:\d+)*$/.test(selection ?? "") ? new Set(selection!.split(",").map(part => Number(part.slice(3)))) : undefined;
    if (!selected || [...selected].some(id => !rows.some(row => row.id === id))) return undefined;
    if (columns.some(c => c?.includes("|~|") && c.includes("getnations(filter: #ismember"))) return tierFixture(columns, selected);
    if (!columns.some(c=>c?.includes("getnetassetvalue(") || c?.includes("geteffectivespendingvalue(") || c?.includes("getmembershipchangeuniquenationsbyreason("))) return undefined;
    // Exercise the requested expressions, including the period and both operands.
    // The guarded division is represented by its intended numeric/null response;
    // the real Locutus parser is inspected separately, not executed in the lab.
    const period = columns.join(" ").match(/start: ([^ )}]+) end: ([^ )}]+)/);
    if (!period) throw new Error("Lab fixture: missing period");
    const [, start, end] = period;
    const time = `start: ${start} end: ${end}`;
    const members = `{getnations(filter: #ismember timestamp: ${end}).countnations}`;
    const cityBuys = `{geteffectiveboughtassetcount(assets: cities ${time})}`;
    const spend = `{geteffectivespendingvalue(assets: cities,projects,land ${time})}`;
    const revenue = `{getcumulativerevenuevalue(${time})}`;
    const quotient = (n: string,d: string) => `${n}/(${d}>0?${d}:NA)`;
    const divide = (n: number,d: number | null) => d != null && d > 0 ? n / d : null;
    const result = rows.map((row, rowIndex) => {
        const boundary = boundaries[rowIndex];
        const investment = sum(row.investment.slice(0,3));
        const values: Record<string,string|number|null> = {
            '{getmarkdownurl}': `[${row.name}](https://politicsandwar.com/alliance/id=${row.id})`,
            '{countmembers}':row.now, '{getscore}':row.score, '{getcities}':boundary.cityCount,
            [`{getboughtassetcount(assets: cities ${time})}`]:boundary.grossBuys,
            [`{getspendingvalue(assets: cities ${time})}`]:boundary.grossBuyValue,
            [`{getmembershipchangesbyreason(reasons: recruited,joined ${time})}`]:boundary.joinEvents,
            [`{getmembershipchangesbyreason(reasons: left ${time})}`]:boundary.leaveEvents,
            [`{getmembershipchangeassetvalue(reasons: joined assets: cities ${time})}`]:boundary.joinCityValue,
            [`{getnetmembersacquired(${time})}`]:row.netMembers,
            [`{getnetasset(asset: cities ${time})}`]:row.netCities,
            [`{getnetassetvalue(asset: * ${time})}`]:sum(row.values),
            [members]:row.end, [cityBuys]:row.buys, [spend]:investment, [revenue]:row.revenue,
            [quotient(cityBuys,members)]:divide(row.buys,row.end),
            [quotient(spend,members)]:divide(investment,row.end),
            [quotient(spend,revenue)]:divide(investment,row.revenue),
        };
        for (const [reason, count] of Object.entries(boundary.unique)) {
            values[`{getmembershipchangeuniquenationsbyreason(reasons: ${reason} ${time})}`] = count;
        }
        for (const [reason, count] of Object.entries(boundary.cities)) {
            values[`{getmembershipchangeassetcount(reasons: ${reason} assets: cities ${time})}`] = count;
        }
        assetNames.forEach((asset,i) => {
            values[`{getnetassetvalue(asset: ${asset} ${time})}`] = row.values[i];
            values[`{geteffectivespendingvalue(assets: ${asset} ${time})}`] = row.investment[i];
        });
        if (columns.some(col=>!col || !(col in values))) throw new Error("Lab fixture: unsupported comparison expression: " + columns.filter(c=>!c || !(c in values)).join(", "));
        return columns.map(col=>values[col!]);
    });
    return { cells: [columns, ...result.filter((_, i) => selected.has(rows[i].id))], renderers: columns.map(c=>c==='{getmarkdownurl}'?'normal':'comma'), errors: [] };
}
