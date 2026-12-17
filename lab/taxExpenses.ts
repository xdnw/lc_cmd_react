import type { Args, LabState } from './fixtures';
import { assertArgs, scalar, resourceTypes } from './fixtures';
import { guilds, nations, profiles, type LabNation } from './nations';
import { labRegisteredAlliances, labTaxSetting, parseLabTaxRate, parseLabTaxRules } from './settings';
import type { TaxExpenseBracket, TaxExpenseBracketRow, TaxExpenseBracketRows, TaxExpenseNation, TaxExpenses, WebTaxBracket } from '../src/lib/apitypes';

// Bounded fixture for the tax expenses workflow. Historical receipts are fixed;
// current game bracket membership is separate, per isolated lab session.
const homeGuild = guilds[0];
const dateFetched = Date.now();
// Isolated tax-only scale scenario: realistic comparison pressure without
// changing the ordinary fixture or any other activity's population.
const scaleScenario = process.env.LAB_TAX_SCENARIO === 'scale';
const scaleMembers = scaleScenario ? Array.from({ length: 128 }, (_, i): LabNation => ({
    ...nations[0], id: 92600 + i, nation: `Cedar ${String(i + 1).padStart(3, '0')}`,
    leader: `Steward ${i + 1}`, cities: 7 + i % 33, avg_infra: 850 + (i % 17) * 85,
    projects: 2 + i % 9, score: 1050 + i * 63,
})) : [];
const taxMembers = [...nations, ...scaleMembers];
const scaleTaxId = (index: number) => index < 80 ? 97001 : 97201 + (index - 80) % 18;
const brackets: WebTaxBracket[] = [
    { taxId: 97001, allianceId: homeGuild.alliance, name: 'Standard', moneyRate: 25, rssRate: 25, dateFetched },
    { taxId: 97002, allianceId: homeGuild.alliance, name: 'Relief', moneyRate: 10, rssRate: 15, dateFetched },
    { taxId: 97003, allianceId: homeGuild.alliance, name: 'Growth', moneyRate: 0, rssRate: 0, dateFetched },
    { taxId: 97004, allianceId: homeGuild.alliance, name: 'Recovery', moneyRate: 50, rssRate: 35, dateFetched },
    { taxId: 97005, allianceId: homeGuild.alliance, name: 'Reserve', moneyRate: 15, rssRate: 0, dateFetched },
    { taxId: 97006, allianceId: homeGuild.alliance, name: 'Veteran', moneyRate: 5, rssRate: 10, dateFetched },
    { taxId: 97101, allianceId: guilds[1].alliance, name: 'Harbor', moneyRate: 40, rssRate: 30, dateFetched },
    ...(scaleScenario ? Array.from({ length: 18 }, (_, i) => ({ taxId: 97201 + i, allianceId: homeGuild.alliance,
        name: `Tier ${String(i + 1).padStart(2, '0')}`, moneyRate: i * 5, rssRate: (i % 8) * 10, dateFetched })) : []),
];
const bracketById = new Map(brackets.map(bracket => [bracket.taxId, bracket]));
const rates = [1, 0, 115, 2700, 2800, 3100, 2500, 2900, 2800, 3600, 2100, 4400, 3200];
const vector = (money: number, food = 0, steel = 0) => rates.map((_, i) => i === 0 ? money : i === 2 ? food : i === 11 ? steel : 0);
const value = (amount: number[]) => amount.reduce((sum, v, i) => sum + v * rates[i], 0);
const sumVectors = (vectors: number[][]) => rates.map((_, i) => vectors.reduce((sum, v) => sum + (v[i] ?? 0), 0));

type Receipt = { nationId: number; taxId: number; income: number[]; expense: number[]; daysAgo: number };
const historical: Receipt[] = [
    { nationId: 92001, taxId: 97001, income: vector(5_800_000, 1500, 240), expense: vector(1_200_000, 0, 100), daysAgo: 5 },
    { nationId: 92002, taxId: 97001, income: vector(8_500_000, 2500, 450), expense: vector(2_200_000, 0, 150), daysAgo: 11 },
    { nationId: 92003, taxId: 97001, income: vector(2_100_000, 800, 100), expense: vector(950_000, 100, 70), daysAgo: 12 },
    { nationId: 92102, taxId: 97002, income: vector(900_000, 300), expense: vector(800_000, 0, 30), daysAgo: 6 },
    { nationId: 92001, taxId: 97004, income: vector(2_000_000, 175), expense: vector(4_750_000, 0, 180), daysAgo: 20 },
    { nationId: 92002, taxId: 97009, income: vector(550_000, 50), expense: vector(0), daysAgo: 25 },
    ...scaleMembers.map((member, i) => ({ nationId: member.id, taxId: scaleTaxId(i),
        income: vector(60_000 + i * 19_000, i * 8, i * 2), expense: vector(i % 4 * 900_000, 0, i * 3), daysAgo: 1 + i % 25 })),
];
const historicalOnlyBracket: WebTaxBracket = { taxId: 97009, allianceId: homeGuild.alliance, name: '', moneyRate: 20, rssRate: 10, dateFetched };
type TaxDataset = { id: number; days: number; receiptRows: Receipt[]; roster: Map<number, number> };
const datasets = new WeakMap<LabState, Map<string, TaxDataset>>();
const sessions = new WeakMap<LabState, Map<number, number>>();
function current(state: LabState) {
    let assigned = sessions.get(state);
    if (!assigned) {
        // Meridian Vale already moved out of its historical bracket.
        assigned = new Map([[92001, 97001], [92002, 97001], [92003, 97002], [92102, 97002]]);
        scaleMembers.forEach((member, i) => assigned!.set(member.id, scaleTaxId(i)));
        sessions.set(state, assigned);
    }
    return assigned;
}
// Internal rate metadata is deliberately distinct from in-game bracket membership and receipts.
const credits = new WeakMap<LabState, Map<number, string>>();
function internalRates(state: LabState) {
    let assigned = credits.get(state);
    if (!assigned) {
        assigned = new Map([[92001, '25/25'], [92002, '10/20'], [92003, '4/6']]);
        credits.set(state, assigned);
    }
    return assigned;
}
function effectiveRate(state: LabState, id: number): string {
    const pair = parseLabTaxRate(internalRates(state).get(id) ?? '-1/-1');
    const base = parseLabTaxRate(labTaxSetting(state, 'TAX_BASE') ?? '-1/-1');
    return pair.map((rate, i) => rate === -1 ? base[i] : rate).join('/');
}
const policyKeys = { bracket: 'REQUIRED_TAX_BRACKET', credit: 'REQUIRED_INTERNAL_TAXRATE' } as const;
function matchingRule(state: LabState, kind: keyof typeof policyKeys, n: LabNation) {
    const key = policyKeys[kind];
    const config = labTaxSetting(state, key);
    if (!config) return undefined;
    return parseLabTaxRules(config, key).find(rule => {
        if (rule.filter === '*') return true;
        const [, op, threshold] = /^#cities(>=|<=|>|<|=)(\d+)$/.exec(rule.filter) ?? [];
        const cities = Number(threshold);
        return op === '>=' ? n.cities >= cities : op === '<=' ? n.cities <= cities
            : op === '>' ? n.cities > cities : op === '<' ? n.cities < cities : n.cities === cities;
    });
}
function requiredTaxRates(state: LabState) {
    const alliances = labRegisteredAlliances(state);
    return {
        cells: [
            ['Nation', 'Cities', 'Required bracket', 'Bracket rate', 'Internal rate', 'Bracket ID', 'Bracket rule', 'Internal rule'],
            ...taxMembers.filter(n => alliances.includes(n.alliance_id)).map(n => {
                const bracketRule = matchingRule(state, 'bracket', n);
                const creditRule = matchingRule(state, 'credit', n);
                const bracket = bracketById.get(Number(bracketRule?.target));
                return [markup(n.id, n.nation, 'nation'), n.cities, bracket?.name ?? null,
                    bracket ? bracket.moneyRate + '/' + bracket.rssRate : null, creditRule?.target ?? null,
                    bracket?.taxId ?? null, bracketRule?.filter ?? null, creditRule?.filter ?? null];
            }),
        ],
        renderers: ['normal', 'text', 'text', 'text', 'text', 'text', 'text', 'text'],
    };
}
const canRead = (state: LabState) => state.guild === homeGuild.id && state.profile === 'officer';
function requireRead(state: LabState) {
    if (!canRead(state)) throw new Error('Economics staff role required.');
}
const parseIds = (selection: string | undefined): number[] => {
    if (!selection || !/^\d+(?:,\d+)*$/.test(selection)) throw new Error('Lab fixture: expected explicit nation IDs');
    return [...new Set(selection.split(',').map(Number))];
};
function getDataset(state: LabState, args: Args): TaxDataset {
    const start = scalar(args, 'start');
    if (!start || !['7d', '30d', '90d'].includes(start) || scalar(args, 'end')) {
        throw new Error('Lab fixture: only 7/30/90 day windows are seeded');
    }
    const flag = (name: string) => ['true', '1', 'yes'].includes(scalar(args, name)?.toLowerCase() ?? '');
    const population = scalar(args, 'nationList');
    const ids = population ? parseIds(population) : Array.from(current(state).keys());
    const key = JSON.stringify([start, ids.sort((a,b) => a-b), ...['dontRequireGrant', 'dontRequireTagged', 'dontRequireExpiry', 'includeDeposits'].map(flag)]);
    let cache = datasets.get(state);
    if (!cache) { cache = new Map(); datasets.set(state, cache); }
    const cached = cache.get(key);
    if (cached) return cached;
    // Snapshot current eligible membership separately from period attribution.
    const roster = new Map([...current(state)].filter(([id]) => ids.includes(id)));
    const days = Number(start.slice(0, -1));
    const optional: Receipt[] = [];
    if (flag('dontRequireGrant')) optional.push({nationId: 92001, taxId: 97001, income: vector(0), expense: vector(300_000), daysAgo: 4});
    if (flag('dontRequireExpiry')) optional.push({nationId: 92001, taxId: 97001, income: vector(0), expense: vector(200_000), daysAgo: 3});
    if (flag('dontRequireTagged')) optional.push({nationId: 92001, taxId: 97001, income: vector(0), expense: vector(100_000), daysAgo: 2});
    if (flag('includeDeposits')) optional.push({nationId: 92001, taxId: 97001, income: vector(400_000), expense: vector(0), daysAgo: 1});
    const receiptRows = [...historical, ...optional].filter(row => ids.includes(row.nationId) && row.daysAgo <= days);
    const dataset = { id: 98000 + cache.size, days, receiptRows, roster };
    cache.set(key, dataset);
    return dataset;
}
function rowsFor(dataset: TaxDataset, taxId: number, nationId?: number) {
    return dataset.receiptRows.filter(row => (taxId === -1 || row.taxId === taxId) && (nationId === undefined || row.nationId === nationId));
}
function membersFor(dataset: TaxDataset, taxId: number) {
    return [...dataset.roster].filter(([, currentTaxId]) => taxId === -1 || currentTaxId === taxId).map(([id]) => id);
}
function summarize(dataset: TaxDataset, taxId: number): TaxExpenseBracket {
    const rows = rowsFor(dataset, taxId);
    const income = sumVectors(rows.map(row => row.income));
    const expense = sumVectors(rows.map(row => row.expense));
    return {
        taxId, bracket: bracketById.get(taxId) ?? (taxId === historicalOnlyBracket.taxId ? historicalOnlyBracket : undefined), nationCount: membersFor(dataset, taxId).length,
        income, expense, incomeValue: value(income), expenseValue: value(expense),
        netValue: value(income) - value(expense),
    };
}
function memberRow(dataset: TaxDataset, taxId: number, nationId: number): TaxExpenseBracketRow {
    const rows = rowsFor(dataset, taxId, nationId);
    const income = sumVectors(rows.map(row => row.income));
    const expense = sumVectors(rows.map(row => row.expense));
    return {
        nationId, currentTaxId: dataset.roster.get(nationId),
        incomeValue: value(income), expenseValue: value(expense),
        netValue: value(income) - value(expense),
    };
}
const markup = (id: number, label: string, type: 'nation' | 'alliance') => '[' + label + '](https://politicsandwar.com/' + type + '/id=' + id + ')';
function memberValues(state: LabState, n: LabNation): Record<string, string | number | undefined> {
    return {
        '{getid}': n.id, '{getmarkdownurl}': markup(n.id, n.nation, 'nation'),
        '{getallianceurlmarkup}': n.alliance_id ? markup(n.alliance_id, n.alliance, 'alliance') : '',
        '{getcities}': n.cities, '{getfreeprojectslots}': 2, '{projectslots}': n.projects + 2,
        '{getnumprojects}': n.projects, '{getavg_infra}': n.avg_infra, '{getavgland}': 2600,
        '{getcolor}': n.color_id, '{getscore}': n.score, '{gettax_id}': current(state).get(n.id),
        '{getalliance_id}': n.alliance_id, '{getposition}': n.position,
    };
}
function taxTable(state: LabState, args: Args): unknown | undefined {
    const type = scalar(args, 'type');
    const raw = args.columns;
    const columns = (Array.isArray(raw) ? raw : [raw]).filter((item): item is string => typeof item === 'string');
    const selection = scalar(args, 'selection_str');
    if (type === 'TaxBracket') {
        assertArgs(args, 'type', 'selection_str', 'columns');
        if (selection !== '*') throw new Error('Lab fixture: expected the bracket catalog');
        const fields = {
            '{getid}': 'taxId', '{getalliance_id}': 'allianceId', '{getname}': 'name',
            '{getmoneyrate}': 'moneyRate', '{getrssrate}': 'rssRate',
        } as const;
        if (!columns.length || columns.some(column => !(column in fields))) throw new Error('Lab fixture: unsupported tax bracket column');
        const scoped = brackets.filter(bracket => bracket.allianceId === guilds.find(g => g.id === state.guild)?.alliance);
        return { cells: [columns, ...scoped.map(bracket => columns.map(column => bracket[fields[column as keyof typeof fields]]))], errors: [] };
    }
    if (type === 'ResourceType' && columns.join('|') === '{getname}|{getmarketvalue}') {
        assertArgs(args, 'type', 'selection_str', 'columns');
        if (selection !== resourceTypes.join(',')) throw new Error('Lab fixture: expected the tax resource selection');
        return { cells: [columns, ...resourceTypes.map((name, i) => [name, rates[i]])], errors: [] };
    }
    if (type !== 'DBNation' || !(columns.includes('{gettax_id}') || columns.includes('{getfreeprojectslots}') && columns.includes('{getmarkdownurl}'))) return undefined;
    assertArgs(args, 'type', 'selection_str', 'columns');
    const ids = parseIds(selection);
    const fields = memberValues(state, nations[0]);
    if (!columns.length || columns.some(column => !(column in fields))) throw new Error('Lab fixture: unsupported tax member column');
    return {
        cells: [columns, ...taxMembers.filter(n => ids.includes(n.id)).map(n => {
            const row = memberValues(state, n);
            return columns.map(column => row[column] ?? null);
        })], errors: [],
    };
}
const timeCategories = [
    { name: 'Tax', expense: false },
    { name: 'Deposit', expense: false },
    { name: 'Withdrawal', expense: true },
    { name: 'Grant', expense: true },
];
function timeTimestamps(dataset: TaxDataset) {
    // P&W turn intervals are two hours; endpoint timestamps are epoch seconds.
    const end = Math.floor(dateFetched / 7200000) * 7200;
    return Array.from({ length: dataset.days * 12 + 1 }, (_, i) => end - (dataset.days * 12 - i) * 7200);
}
function resourceTimeSeries(dataset: TaxDataset, taxId: number) {
    const points = timeTimestamps(dataset).length;
    const series = rates.map(() => timeCategories.map(() => Array(points).fill(0) as number[]));
    for (const row of rowsFor(dataset, taxId)) {
        const point = points - 1 - row.daysAgo * 12;
        const incomeCategory = historical.includes(row) ? 0 : 1;
        const expenseCategory = historical.includes(row) ? 3 : 2;
        rates.forEach((_, ordinal) => {
            series[ordinal][incomeCategory][point] += row.income[ordinal];
            series[ordinal][expenseCategory][point] += row.expense[ordinal];
        });
    }
    return series;
}
function timeSummary(dataset: TaxDataset, taxId: number) {
    const { income: _income, expense: _expense, ...summary } = summarize(dataset, taxId);
    return summary;
}
function timeBracket(dataset: TaxDataset, taxId: number) {
    const resources = resourceTimeSeries(dataset, taxId);
    const overallByCategory = timeCategories.map((_, category) => timeTimestamps(dataset).map((_, i) =>
        resources.reduce((sum, byCategory, ordinal) => sum + byCategory[category][i] * rates[ordinal], 0)));
    return { ...timeSummary(dataset, taxId), overallByCategory };
}

export function taxEndpoint(state: LabState, name: string, args: Args): unknown | undefined {
    const permissionPath = scalar(args, 'command')?.replaceAll('/', ' ').trim().toLowerCase() ?? '';
    if (name === 'permission' && ['nation set taxbracket', 'nation set taxinternal', 'nation set taxinternalauto', 'tax setnationbracketauto', 'tax info'].includes(permissionPath)) {
        assertArgs(args, 'command');
        const allowed = permissionPath === 'tax info' ? state.guild === homeGuild.id : canRead(state);
        return { success: allowed, message: allowed ? '' : 'Economics staff role required.' };
    }
    if (name === 'table') return taxTable(state, args);
    if (name === 'required_tax_rates') { assertArgs(args); requireRead(state); return requiredTaxRates(state); }
    if (!['tax_expense', 'tax_expense_bracket_rows', 'tax_expense_nation', 'tax_expense_by_time', 'tax_expense_by_time_bracket', 'tax_expense_by_time_resources'].includes(name)) return undefined;
    requireRead(state);
    if (name === 'tax_expense_by_time') {
        assertArgs(args, 'start', 'end', 'nationFilter', 'dontRequireGrant', 'dontRequireTagged', 'dontRequireExpiry', 'includeDeposits');
        const { nationFilter, ...rest } = args;
        const dataset = getDataset(state, { ...rest, nationList: nationFilter });
        const ids = [...new Set(dataset.receiptRows.map(row => row.taxId))];
        return {
            datasetId: dataset.id, timestamps: timeTimestamps(dataset), categories: timeCategories,
            total: timeBracket(dataset, -1), brackets: ids.map(id => timeSummary(dataset, id)),
        };
    }
    if (name === 'tax_expense') {
        assertArgs(args, 'start', 'end', 'nationList', 'dontRequireGrant', 'dontRequireTagged', 'dontRequireExpiry', 'includeDeposits');
        const dataset = getDataset(state, args);
        const historicalBrackets = [...new Set(dataset.receiptRows.map(row => row.taxId))];
        return {
            datasetId: dataset.id, total: summarize(dataset, -1), brackets: historicalBrackets.map(id => summarize(dataset, id)),
            alliances: [homeGuild.alliance], taxRecordCount: dataset.receiptRows.filter(row => historical.includes(row) && row.income.some(Boolean)).length,
        } satisfies TaxExpenses;
    }
    const datasetId = Number(scalar(args, 'datasetId'));
    const dataset = [...(datasets.get(state)?.values() ?? [])].find(entry => entry.id === datasetId);
    if (!dataset) throw new Error('Unknown lab tax dataset');
    const taxId = Number(scalar(args, 'taxId'));
    if (name === 'tax_expense_by_time_resources') {
        assertArgs(args, 'datasetId');
        return { byResourceOrdinalByCategory: resourceTimeSeries(dataset, -1) };
    }
    if (name === 'tax_expense_by_time_bracket') {
        assertArgs(args, 'datasetId', 'taxId');
        if (!dataset.receiptRows.some(row => row.taxId === taxId)) throw new Error('Tax bracket not in dataset');
        return timeBracket(dataset, taxId);
    }
    if (name === 'tax_expense_bracket_rows') {
        assertArgs(args, 'datasetId', 'taxId');
        return { taxId, rows: membersFor(dataset, taxId).map(id => memberRow(dataset, taxId, id)) } satisfies TaxExpenseBracketRows;
    }
    assertArgs(args, 'datasetId', 'taxId', 'nation');
    const nationId = Number(scalar(args, 'nation'));
    if (!membersFor(dataset, taxId).includes(nationId)) throw new Error('Lab fixture: nation not present in current report membership');
    const rows = rowsFor(dataset, taxId, nationId);
    const transactions = rows.filter(row => row.expense.some(Boolean)).map((row, index) => ({
        txId: 99000 + nationId * 10 + index, txDatetime: Date.now() - row.daysAgo * 86400000, note: '#grant #expire=60d',
        senderId: homeGuild.alliance, senderType: 2, receiverId: nationId, receiverType: 1,
        bankerNationId: 92002, resources: row.expense,
    }));
    return {
        ...memberRow(dataset, taxId, nationId), taxId, depositCount: rows.filter(row => row.income.some(Boolean)).length, transactionCount: transactions.length,
        income: sumVectors(rows.map(row => row.income)), expense: sumVectors(rows.map(row => row.expense)), transactions,
    } satisfies TaxExpenseNation;
}

export function taxCommand(state: LabState, name: string, args: Args): object[] | undefined {
    const command = name.replaceAll('/', ' ').trim().toLowerCase();
    if (command === 'tax info') {
        assertArgs(args, 'nation');
        const id = Number(scalar(args, 'nation') ?? profiles[state.profile].nation);
        if (id !== profiles[state.profile].nation && !canRead(state)) throw new Error("No permission to check other nation's tax info.");
        const n = taxMembers.find(nation => nation.id === id);
        if (!n || !labRegisteredAlliances(state).includes(n.alliance_id)) throw new Error('Nation is not in an alliance');
        const assigned = bracketById.get(current(state).get(id) ?? 0);
        if (!assigned) throw new Error('Lab fixture: no current bracket for ' + n.nation);
        const rate = effectiveRate(state, id);
        return [{ content: '**Bracket** ' + assigned.name + ': ' + assigned.moneyRate + '/' + assigned.moneyRate + ' (tax_id:' + assigned.taxId + ')\n'
            + (rate === '-1/-1' ? '`note: your taxes do NOT go into your deposits`' : '**Internal tax rate:** ' + rate), success: true }];
    }
    if (command === 'nation set taxinternal') {
        assertArgs(args, 'nations', 'taxRate');
        if (!canRead(state)) return [{ content: 'You do not have the required role: ECON', success: false }];
        const value = parseLabTaxRate(scalar(args, 'taxRate') ?? '').join('/');
        const ids = parseIds(scalar(args, 'nations'));
        const result: string[] = [];
        const alliances = labRegisteredAlliances(state);
        // Like the command, validate each member when mutating; a later invalid
        // ID can fail the command after an earlier ID was changed.
        for (const id of ids) {
            const n = taxMembers.find(nation => nation.id === id);
            if (!n || !alliances.includes(n.alliance_id)) throw new Error('Nation: https://politicsandwar.com/nation/id=' + id + ' is not in alliances: ' + alliances.join(','));
            if (n.position <= 1) throw new Error('Nation: https://politicsandwar.com/nation/id=' + id + ' is not a member');
            internalRates(state).set(id, value);
            result.push('Set https://politicsandwar.com/nation/id=' + id + ' internal taxrate to ' + value);
        }
        return [{ content: result.join('\n') + '\nDone!', success: true }];
    }
    if (command === 'nation set taxinternalauto' || command === 'tax setnationbracketauto') {
        assertArgs(args, 'nations', 'ping');
        if (!canRead(state)) return [{ content: 'You do not have the required role: ECON_STAFF', success: false }];
        const kind = command === 'tax setnationbracketauto' ? 'bracket' : 'credit';
        if (!labTaxSetting(state, policyKeys[kind])) throw new Error('Please configure ' + policyKeys[kind]);
        const alliances = labRegisteredAlliances(state);
        const selection = scalar(args, 'nations');
        // Preserve the dangerous server default so the walkthrough detects accidental
        // omission by checking actual affected nations and exact request arguments.
        const ids = selection ? parseIds(selection) : taxMembers.filter(n => alliances.includes(n.alliance_id)).map(n => n.id);
        const ping = scalar(args, 'ping') === 'true';
        const result: string[] = [];
        for (const n of taxMembers.filter(n => ids.includes(n.id) && alliances.includes(n.alliance_id) && n.position > 1 && n.beige_turns === 0 && n.vm_turns === 0)) {
            const rule = matchingRule(state, kind, n);
            if (!rule) continue;
            if (kind === 'bracket') {
                const bracket = bracketById.get(Number(rule.target));
                if (!bracket || current(state).get(n.id) === bracket.taxId) continue;
                current(state).set(n.id, bracket.taxId);
                result.push('- ' + n.nation + ': moved city bracket to `' + bracket.name + '` for reason: `' + rule.filter + '`');
            } else {
                if (effectiveRate(state, n.id) === rule.target) continue;
                internalRates(state).set(n.id, rule.target);
                result.push('- ' + n.nation + ': moved internal rates to `' + rule.target + '` for reason: `' + rule.filter + '`');
            }
            const user = Object.values(profiles).find(p => p.nation === n.id);
            if (ping && user) result[result.length - 1] += ' | <@' + user.id + '>';
        }
        return [{ content: result.length ? 'Result:\n' + result.join('\n') : 'Done! No changes made to ' + (kind === 'credit' ? 'internal tax rates' : 'ingame brackets'), success: true }];
    }
    if (command !== 'nation set taxbracket') return undefined;
    assertArgs(args, 'nations', 'bracket');
    if (!canRead(state)) return [{ content: 'You do not have the required role: ECON_STAFF', success: false }];
    const target = bracketById.get(Number(scalar(args, 'bracket')));
    const ids = parseIds(scalar(args, 'nations'));
    if (!target || target.allianceId !== homeGuild.alliance) throw new Error('Lab fixture: tax bracket is not in the selected alliance');
    const assigned = current(state);
    if (ids.some(id => !assigned.has(id))) throw new Error('Lab fixture: only seeded current alliance members may be assigned');
    const result = ids.map(id => {
        assigned.set(id, target.taxId);
        return 'Set bracket to ' + homeGuild.allianceName + '- ' + target.name + '- #' + target.taxId +
            ' (' + target.moneyRate + '/' + target.rssRate + ') for ' + taxMembers.find(n => n.id === id)?.nation + ': true';
    });
    return [{ content: result.join('\n') + '\nSee also: /tax set_from_sheet', success: true }];
}
