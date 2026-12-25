import { blitzOpeningFixture } from "./blitzOpeningFixture";
import { grantRequestsEndpoint } from "./grantRequests";
import { multiCheckFixture, multiDetailFixture } from "./multiCheck";
import { multiPatternsFixture, multiEconomicsFixture } from "./multiPatterns";
import { accessEndpoint } from "./memberAccess";
import { preferenceEndpoint, preferencePrivacyState } from "./personalPreferences";
import { readinessValues } from "./readiness";
import { publishedFor, publishPermission, publishRecipientTable } from "./announcementPublish";
import { allianceTable, allianceRosterTable } from './alliance';
import { alliancePeriodFixture } from './alliancePeriod';
import { currentTreatiesFixture, treatyIdentityFixture, treatyPermission } from "./treaties";
import { allianceWarsFixture, exactAllianceWarFixture } from "./allianceWars";
import { settingsTable, settingsAllianceOptions, settingsChannelOptions, settingsValidation, labRegisteredAlliances, labAllianceName } from './settings';
import { spyFixture } from "./spy";
import { analyticsFixture } from "./data03Analytics";
import { marketEndpoint } from "./market";
import { growthTable, growthProjectQuotes } from "./growth";
import { taxEndpoint } from "./taxExpenses";
import type { WebAnnouncement, WebBalance, WebOptions, WebSession, WebAudits, SetGuild, WebTransferResult, WebTable } from '../src/lib/apitypes';
import { guilds, profiles, nations, wars, remainingBuys, myWars, raidTargets, warTargets, damageTargets, unprotectedTargets, rewardTargets, type LabNation } from './nations';
export { guilds, profiles, nations, unitCaps } from './nations';
export type { LabNation } from './nations';

export type Profile = keyof typeof profiles;
export type Args = Record<string, string | string[]>;
interface LabWithdrawal { id: number; nation: number; amount: number[]; time: number }
export interface LabState { profile: Profile; guild: string | null; registrationPending?: boolean; eligibleGuildIds?: string[]; read: Set<string>; withdrawals: LabWithdrawal[]; resetDeposits: Set<number> }
export function seed(profile: Profile): LabState { return { profile, guild: guilds[0].id, read: new Set([`${guilds[0].id}:104`]), withdrawals: [], resetDeposits: new Set() }; }
// Only this synthetic session owns rank changes; other lab identities and resets
// retain their immutable seed. Numeric position IDs are distinct from rank ordinals.
const rankOverrides = new WeakMap<LabState, Map<number, { rank: number; id: number }>>();
export const labCurrentNation = (state: LabState | undefined, n: LabNation): LabNation => {
    const position = state && rankOverrides.get(state)?.get(n.id);
    return position === undefined ? n : { ...n, position: position.rank };
};
export const labCurrentNations = (state?: LabState) => state && rankOverrides.has(state)
    ? nations.map(n => labCurrentNation(state, n)) : nations;
export function labSetPosition(state: LabState, nation: LabNation, rank: number, id: number) {
    let overrides = rankOverrides.get(state);
    if (!overrides) rankOverrides.set(state, overrides = new Map());
    overrides.set(nation.id, { rank, id });
}
function labCurrentPositionId(state: LabState | undefined, n: LabNation): number {
    const position = state && rankOverrides.get(state)?.get(n.id);
    if (position) return position.id;
    return n.position === 2 && n.alliance_id ? n.alliance_id * 10 + 1
        : n.position === 3 && n.alliance_id ? n.alliance_id * 10 + 3 : 0;
}
export function labPositions(state: LabState) {
    return labRegisteredAlliances(state).flatMap(alliance => [
        { id: alliance * 10 + 1, alliance, rank: 2, name: 'Member' },
        { id: alliance * 10 + 2, alliance, rank: 2, name: 'Veteran' },
        { id: alliance * 10 + 3, alliance, rank: 3, name: 'Officer' },
    ]);
}
function alliancePositionOptions(state: LabState): WebOptions {
    const choices = labPositions(state);
    const qualified = labRegisteredAlliances(state).length > 1;
    return { size: choices.length, key_numeric: choices.map(p => p.id), text: choices.map(p => qualified ? p.alliance + ':' + p.name : p.name) };
}
// The lab's personal funding programs share the actual input-options
// and grant-list fixtures. Role access and recipient rules are tested independently.
export const grantTemplates = [
    { type: "CITY", name: "NEXTCITY", min: 1, max: 20, disabled: false, selfProfile: "member", officerOther: true },
    { type: "CITY", name: "GROWTH", min: 20, max: 30, disabled: false, selfProfile: "officer", officerOther: false },
    { type: "CITY", name: "OLD_CITY", min: 1, max: 25, disabled: true, selfProfile: "member", officerOther: true },
    { type: "INFRA", name: "INFRA_UP", target: 2250, disabled: false, selfProfile: "both", officerOther: true },
    { type: "LAND", name: "LAND_UP", target: 2000, disabled: false, selfProfile: "both", officerOther: true },
    { type: "PROJECT", name: "PROJECT_UP", target: "SPACE_PROGRAM", disabled: false, selfProfile: "both", officerOther: true },
    { type: "RESEARCH", name: "RESEARCH_UP", target: "{GROUND_CAPACITY=5}", disabled: false, selfProfile: "both", officerOther: true },
    { type: "BUILD", name: "BUILD_UP", target: "MMR=5553", disabled: false, selfProfile: "both", officerOther: true },
    { type: "RAWS", name: "RAW_SUPPLY", target: 7, disabled: false, selfProfile: "both", officerOther: false },
    { type: "WARCHEST", name: "WAR_RESERVE", allowance: { GASOLINE: 100, MUNITIONS: 150 }, disabled: false, selfProfile: "both", officerOther: false },
] as const;
function grantTemplateOptions(state: LabState): WebOptions {
    const available = state.guild === guilds[0].id ? grantTemplates : [];
    return { size: available.length, key_string: available.map(t => t.name), text: available.map(t => t.type + ":" + t.name) };
}


// Named resource ordinals match ResourceType.values(), not a valuation or stockpile.
export const resourceTypes = ['MONEY','CREDITS','FOOD','COAL','OIL','URANIUM','LEAD','IRON','BAUXITE','GASOLINE','MUNITIONS','STEEL','ALUMINUM'] as const;
const steelIndex = resourceTypes.indexOf('STEEL');

const announcements: WebAnnouncement[] = [
    { id: 101, type: 0, active: true, title: 'December city grants', content: 'Members at city 15–19: check your deposit balance before requesting growth funding. Ask Econ if you need approval for a city grant.\n\nGame: https://politicsandwar.com/' },
    { id: 102, type: 0, active: true, title: 'Warchest review', content: 'Keep enough gasoline and munitions for your current military. Review your own stockpile in-game; holdings here represent alliance deposits, not nation stockpiles.' },
    { id: 103, type: 0, active: true, title: 'Raid policy reminder', content: 'Check current alliance DNR policy before declaring. A finder result is not permission to raid.' },
    { id: 104, type: 1, active: false, title: 'Discord invitation', content: 'An existing invitation (not a MESSAGE announcement).' },
];
const restricted = (): never => { throw new Error('Lab fixture: member access is not available in this guild.'); };
const requireHomeGuild = (state: LabState) => { if (state.guild !== guilds[0].id) restricted(); };
export const scalar = (args: Args, key: string) => {
    const value = args[key];
    if (Array.isArray(value)) throw new Error(`Lab fixture: ${key} must be a single value`);
    return value;
};
export const assertArgs = (args: Args, ...allowed: string[]) => {
    for (const key of Object.keys(args)) if (!allowed.includes(key)) throw new Error(`Lab fixture: unsupported argument ${key}`);
};
export const findNation = (value: string | undefined) => {
    const result = nations.find(n => String(n.id) === value || `nation:${n.id}` === value?.toLowerCase() || `https://politicsandwar.com/nation/id=${n.id}` === value || n.nation.toLowerCase() === value?.toLowerCase());
    if (!result) throw new Error(`Lab fixture: unknown nation ${value ?? '(empty)'}`);
    return result;
};
export const self = (state: LabState) => findNation(String(profiles[state.profile].nation));
const access = (state: LabState) => state.guild === guilds[0].id ? Object.fromEntries((state.profile === 'officer' ? labRegisteredAlliances(state) : [guilds[0].alliance]).map(id => [String(id), state.profile === 'officer' ? 0 : 1])) : {};
// Only the opt-in bank resolution walkthrough starts with a locked officer account.
const unlockedBank = new WeakSet<LabState>();
export function unlockFixtureBank(state: LabState) {
    unlockedBank.add(state);
}
const emptyIcon = '/favicon.ico';
export function eligibleGuilds(state: LabState) {
    return guilds.filter(g => !state.eligibleGuildIds || state.eligibleGuildIds.includes(g.id));
}
const session = (state: LabState): WebSession => {
    const p = profiles[state.profile];
    const guild = guilds.find(g => g.id === state.guild);
    if (state.registrationPending) return { user: p.id, user_name: p.name, user_valid: true, privacy_opt_out: preferencePrivacyState(state),
        registered: false, expires: Date.now() + 86400000, guild: guild?.id, guild_name: guild?.name,
        delegates_to: 0, fa_server: 0, ma_server: 0 };
    return { user: p.id, user_name: p.name, user_valid: true, privacy_opt_out: preferencePrivacyState(state), nation: p.nation, nation_name: p.nationName,
        alliance: guilds[0].alliance, alliance_name: guilds[0].allianceName, nation_valid: true, registered: true,
        registered_nation: p.nation, expires: Date.now() + 86400000, guild: guild?.id, guild_name: guild?.name,
        guild_alliances: labRegisteredAlliances(state), guild_alliances_names: labRegisteredAlliances(state).map(labAllianceName), delegates_to: 0, fa_server: 0, ma_server: 0 };
};
export function seededLedger(inspected: ReturnType<typeof self>) {
    // ResourceType ordinal order from generated metadata: MONEY, CREDITS, FOOD, COAL, OIL, URANIUM, LEAD, IRON, BAUXITE, GASOLINE, MUNITIONS, STEEL, ALUMINUM.
    const officer = inspected.id === profiles.officer.nation;
    const deposits = officer ? [33200000,0,9200,1800,1500,230,1200,900,1600,2400,2200,3500,1900] : [11350000,0,4800,510,800,110,300,600,450,1250,850,1400,960];
    const tax = officer ? [2000000,0,1200,90,0,0,0,100,0,0,0,0,0] : [1500000,0,900,0,80,0,0,0,0,150,100,0,0];
    // An unexpired grant issued by the alliance is a debit; the seeded guild excludes
    // it from the withdrawal balance (IAEndpoints.balance).
    const grant = officer ? [-9000000,0,0,0,0,0,0,0,0,0,0,0,0] : [-4000000,0,0,0,0,0,0,0,0,-350,-200,0,0];
    return { deposits, tax, grant };
}
// Ledger corrections are accounting entries, not physical withdrawals.
const corrections = new WeakMap<LabState, Map<number, number[]>>();
export function labAdjustDeposits(state: LabState, nation: number, delta: number[]) {
    let accounts = corrections.get(state);
    if (!accounts) corrections.set(state, accounts = new Map());
    const previous = accounts.get(nation) ?? delta.map(() => 0);
    accounts.set(nation, previous.map((amount, i) => amount + delta[i]));
}
export function balance(state: LabState, inspected = self(state)): WebBalance {
    requireHomeGuild(state);
    const { deposits, tax, grant } = seededLedger(inspected);
    for (const transfer of state.withdrawals) {
        if (transfer.nation === inspected.id) {
            transfer.amount.forEach((value, i) => { deposits[i] -= value; });
        }
    }
    if (state.resetDeposits.has(inspected.id)) { deposits.fill(0); tax.fill(0); grant.fill(0); }
    corrections.get(state)?.get(inspected.id)?.forEach((amount, i) => { deposits[i] += amount; });
    const total = deposits.map((v,i)=>v+tax[i]);
    return { id: inspected.id, is_aa: false, total, include_grants: false, access: access(state), breakdown: { DEPOSIT: deposits, TAX: tax, GRANT: grant } };
}
// Deliberately bounded fixture: actual IAEndpoints.withdraw binds the authenticated
// bank account, allows wider receivers/notes, performs offshore and role checks.
// The personal-bank interaction here only exercises self + DEPOSIT. No live settlement.
function withdraw(state: LabState, args: Args): WebTransferResult {
    requireHomeGuild(state);
    assertArgs(args, 'receiver','amount','note');
    const nation = self(state);
    if (findNation(scalar(args, 'receiver')).id !== nation.id) throw new Error('Lab fixture: only self withdrawals are seeded');
    if (!['DEPOSIT','#deposit'].includes(scalar(args, 'note') ?? '')) throw new Error('Lab fixture: only DEPOSIT withdrawals are seeded');
    const parsed: unknown = JSON.parse(scalar(args,'amount') ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Lab fixture: expected resource vector object');
    const amount = resourceTypes.map(() => 0);
    for (const [resource, value] of Object.entries(parsed)) {
        const index = resourceTypes.indexOf(resource.toUpperCase() as typeof resourceTypes[number]);
        if (index < 0 || resource.toUpperCase() === 'CREDITS' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Lab fixture: invalid resource amount');
        amount[index] = value;
    }
    if (!amount.some(v => v > 0)) throw new Error('Please provide a non-zero amount.');
    const result = (success: boolean, messages: string[]): WebTransferResult => ({
        status: success ? 'SUCCESS' : 'INSUFFICIENT_FUNDS',
        status_msg: success ? 'You successfully transferred funds from the alliance bank.' : 'Insufficient funds',
        status_success: success, receiver_id: nation.id, receiver_is_aa: false,
        receiver_name: nation.nation, messages, amount, note: '#deposit',
    });
    if (process.env.LAB_BANK_RESOLUTION === "1" && state.profile === "officer") {
        if (!unlockedBank.has(state)) return { ...result(false, [
            "Transfers are temporarily disabled for this account due to an error.",
            "Have a server admin use " + "`/bank unlocktransfers nationorallianceorguild: " + nation.id + "` in Guild:" + guilds[0].name + "(id=" + guilds[0].id + ")"
        ]), status: "AUTHORIZATION", status_msg: "You are not authorized to make that request" };
        const missing = amount[2] - balance(state).total[2];
        if (missing > 0) return result(false, [
            "[" + nation.nation + "](<https://politicsandwar.com/nation/id=" + nation.id + ">) is missing `{food=" + missing + "}`. (see `/deposits check nationorallianceorguild: https://politicsandwar.com/nation/id=" + nation.id + "` ).",
            "ALLOW_NEGATIVE_RESOURCES is disabled (see `/settings_bank_access allow_negative_resources enabled: true`)"
        ]);
    }
    // Seed a partially funded offshore stock (80 steel), distinct from a member's
    // 1,400+ steel ledger. A valid-looking request may thus fail at the bank.
    const offshoreSteel = 80 - state.withdrawals.reduce((used,t) => used+t.amount[steelIndex],0);
    if (amount[steelIndex] > offshoreSteel) return result(false, ['Alliance bank has insufficient steel for this transfer.']);
    if (amount.some((v,i) => v > balance(state).total[i])) return result(false, ['Your deposits are insufficient for this transfer.']);
    // Source-shaped incomplete-route receipt: no confirmed recipient record. This fixture
    // exercises presentation/recovery and does not simulate the intermediate bank ledger.
    if (amount[0] === 12345 && amount[2] === 17 && amount.filter(v => v > 0).length === 2) {
        return { ...result(true, ["Routed transfer incomplete; check bank transactions before retrying.", "Final withdrawal outcome unknown."]),
            status: "SENT_TO_ALLIANCE_BANK", status_msg: "Routed transfer incomplete after funds moved via alliance bank" };
    }
    state.withdrawals.push({ id: 98000+state.withdrawals.length, nation: nation.id, amount, time: Date.now() });
    return result(true, []);
}

function records(state: LabState, inspected = self(state)): WebTable {
    requireHomeGuild(state);
    // SpreadSheet.generateTransactionsListCells(... includeHeader=true, useBytes=true):
    // exact column order, descending time and binary #deposit tag. The fixed
    // two-byte structured note contains one ordinal-zero valueless entry.
    const resources = resourceTypes.filter(r => r !== 'CREDITS');
    const cells: unknown[][] = [['id','type','date','sender_id','sender_type','receiver_id','receiver_type','banker','note',...resources]];
    for (const transfer of [...state.withdrawals].reverse()) {
        if (transfer.nation !== inspected.id) continue;
        cells.push([transfer.id, 'BANK', new Date(transfer.time).toISOString().replace('T',' ').slice(0,19),
            String(guilds[0].alliance), 2, String(transfer.nation), 1, transfer.nation, Uint8Array.of(3,0),
            ...transfer.amount.filter((_,i)=>i!==1)]);
    }
    // Representative historical deposits, taxes and an excluded grant, carried
    // from the same fixture vectors used by balance (not independent totals).
    const ledger = seededLedger(inspected);
    const allianceId = String(guilds[0].alliance);
    const nationId = String(inspected.id);
    const startId = inspected.id === profiles.officer.nation ? 97950 : 97900;
    for (const [i, values] of [ledger.grant, ledger.tax, ledger.deposits].entries()) {
        const fromAlliance = i === 0;
        const tag = Uint8Array.of(3 + ([3,1,0][i] << 6),0);
        cells.push([startId+i, 'BANK', `2026-12-${14-i} 09:00:00`,
            fromAlliance ? allianceId : nationId, fromAlliance ? 2 : 1,
            fromAlliance ? nationId : allianceId, fromAlliance ? 1 : 2,
            inspected.id, tag, ...values.filter((_,j)=>j!==1).map(Math.abs)]);
    }
    return { cells };
}
function options(type: string | undefined): WebOptions {
    if (type === 'Guild') return { size: guilds.length, key_string: guilds.map(g => g.id), text: guilds.map(g => g.name), icon: guilds.map(() => emptyIcon), subtext: guilds.map(g => g.allianceName) };
    if (type === 'DBNation') {
        const extra = process.env.LAB_LARGE_ENTITY_OPTIONS === "1" ? 6000 : 0;
        return { size: nations.length + extra,
            key_numeric: [...nations.map(n => n.id), ...Array.from({length: extra}, (_, i) => 200000 + i)],
            text: [...nations.map(n => n.nation), ...Array.from({length: extra}, (_, i) => `Unrelated fixture nation ${i}`)],
            subtext: [...nations.map(n => `${n.alliance} • ${n.cities} cities`), ...Array(extra).fill("")] };
    }
    if (type === 'DBAlliance') return settingsAllianceOptions();
    throw new Error(`Lab fixture: input_options type ${type ?? '(empty)'} not implemented`);
}
// The DBNation option binding is public in Locutus; guest lookups must use
// the same synthetic identities as signed-in command inputs.
export const publicEntityOptions = (type: 'DBNation' | 'DBAlliance') => options(type);
const isRead = (state: LabState, id: number) => state.read.has(`${state.guild}:${id}`);
const mark = (state: LabState, id: number, read: boolean) => {
    const key = `${state.guild}:${id}`;
    if (read) state.read.add(key); else state.read.delete(key);
};
function finderNumber(args:Args,key:string,fallback:number,integer=true):number {
    const value=scalar(args,key);
    const v=value==null || value===''?fallback:Number(value);
    if (!Number.isFinite(v)||(integer&&!Number.isInteger(v))) throw new Error('Lab fixture: invalid '+key);
    return v;
}
function finderOptionalNumber(args:Args,key:string):number|undefined {
    const value=scalar(args,key);
    if (value==null||value==='') return undefined;
    return finderNumber(args,key,0,false);
}
function finderFlag(args:Args,key:string):boolean {
    const value=scalar(args,key)?.trim().toLowerCase();
    if (value==null||value===''||value==='false') return false;
    if (value==='true') return true;
    throw new Error('Lab fixture: invalid '+key);
}
function finderActor(state:LabState,args:Args) {
    const me=scalar(args,'nation')?findNation(scalar(args,'nation')):self(state);
    // Locutus uses selected policy when membership is established, otherwise
    // no DNR. With no selection it can consult the nation's guild.
    const homePolicy=state.guild===guilds[0].id || (state.guild==null && me.alliance_id===guilds[0].alliance);
    return { me,homePolicy };
}
const recipientAnnouncements = (state: LabState) => [...publishedFor(state), ...announcements];
const getAnnouncement = (state: LabState, args: Args) => {
    const id = Number(scalar(args, 'ann_id'));
    const announcement = recipientAnnouncements(state).find(a => a.id === id);
    if (!announcement) throw new Error('Lab fixture: announcement not found');
    return announcement;
};
// Public membership/identity reads only. No session-dependent table fields.
export function publicRosterTable(args: Args, state?: LabState): unknown | undefined {
    const population = labCurrentNations(state);
    assertArgs(args, 'type', 'selection_str', 'columns');
    const type = scalar(args, 'type');
    const selection = scalar(args, 'selection_str');
    const columns = Array.isArray(args.columns) ? args.columns : [args.columns];
    const mmrKey = '{correctalliancemmr}', totalKey = '{getnetdepositsconverted}', cityKey = '{getdepositvaluepercity}';
    const finance = columns.includes(totalKey) || columns.includes(cityKey);
    const privateMeasures = finance || columns.includes(mmrKey);
    const memberOnly = !!(finance && selection?.endsWith(',#position>1'));
    const baseSelection = memberOnly ? selection!.slice(0, -',#position>1'.length) : selection;
    if (privateMeasures && (!state || !state.guild || (finance && !memberOnly))) throw new Error('Lab fixture: private roster projection requires managed scope');
    const treatyIdentity = treatyIdentityFixture(type, selection, columns);
    if (treatyIdentity !== undefined) return treatyIdentity;
    if (type === 'DBAlliance') {
        const period = alliancePeriodFixture(selection, columns);
        if (period !== undefined) return period;
    }
    if (type === 'Alliance' || (type === 'DBAlliance' && selection === '*')) return allianceTable(selection, columns, population);
    if (type === 'DBNation' && /^nation:\d+$/.test(selection ?? '') && columns.includes('{getalliancepositionid}')) {
        const n = population.find(n => 'nation:' + n.id === selection);
        if (!n) throw new Error('Lab fixture: unknown position readback nation');
        const values: Record<string, number> = {
            '{getnation_id}': n.id, '{getalliance_id}': n.alliance_id,
            '{getposition}': n.position, '{getalliancepositionid}': labCurrentPositionId(state, n),
        };
        if (columns.some(key => !key || !(key in values))) throw new Error('Lab fixture: unsupported exact position readback column');
        return { cells: [columns, columns.map(key => values[key!])], renderers: columns.map(() => 'comma'), errors: [] };
    }
    if (type === 'DBNation' && !privateMeasures) {
        const allianceRoster = allianceRosterTable(selection, columns, population);
        if (allianceRoster) return allianceRoster;
    }
    if (type === 'DBNation' && baseSelection && /^(?:AA:\d+|https:\/\/politicsandwar\.com\/nation\/id=\d+)(?:,(?:AA:\d+|https:\/\/politicsandwar\.com\/nation\/id=\d+))*$/.test(baseSelection)) {
        const tokens = baseSelection.split(',');
        const allianceIds = tokens.filter(s=>s.startsWith('AA:')).map(s=>Number(s.slice(3)));
        const nationIds = tokens.filter(s=>s.startsWith('https:')).map(s=>Number(s.split('id=')[1]));
        const authorizedRoster = !!state && !nationIds.length && allianceIds.every(id => labRegisteredAlliances(state).includes(id));
        const denied = columns.flatMap((key, i) => {
            if (key === mmrKey) return authorizedRoster ? [] : [i];
            if (key === totalKey || key === cityKey) return authorizedRoster && state?.profile === 'officer' && state.guild === guilds[0].id &&
                (key !== totalKey || process.env.LAB_ROSTER_FINANCE !== 'per-city') ? [] : [i];
            return [];
        });
        const deposits: Record<number, number> = {92001: 30000000, 92002: -5000000, 92003: 0};
        const values = (n: (typeof nations)[number]): Record<string, string | number | boolean | null> => ({
            ...(privateMeasures ? {
                [mmrKey]: n.position <= 1 || n.vm_turns > 0 ? true : n.id === 92001 || n.id === 92003 ? false : true,
                [totalKey]: deposits[n.id] ?? null,
                [cityKey]: n.cities > 0 && deposits[n.id] !== undefined ? deposits[n.id] / n.cities : null,
            } : {}),
            ...readinessValues(n),
            '{getnation_id}': n.id, '{getnation}': n.nation, '{getleader}': n.leader,
            '{getalliance_id}': n.alliance_id, '{getalliancename}': n.alliance, '{getposition}': n.position,
            '{getcities}': n.cities, '{getactive_m}': Math.floor((Date.now() - n.active_ms) / 60000),
            '{getvm_turns}': n.vm_turns, '{getscore}': n.score,
            '{isbeige}': n.beige_turns > 0, '{getoff}': n.off, '{getmaxoff}': n.max_off,
            '{getdef}': n.def, '{getmaxdef}': 3,
            '{getsoldiers}': n.soldier, '{gettanks}': n.tank, '{getaircraft}': n.aircraft, '{getships}': n.ship, '{getavg_infra}': n.avg_infra,
            '{getunits(unit:aircraft)}': n.aircraft, '{getunits(unit:tank)}': n.tank,
        });
        const available = values(nations[0]);
        // Simulate the actual TABLE contract for a rejected formatter on the
        // isolated large roster: an otherwise valid response with col, no row.
        const unavailable = allianceIds.includes(91003) ? columns.indexOf("{getspies}") : -1;
        if (columns.some((col, i) => i !== unavailable && (!col || !(col in available)))) throw new Error('Lab fixture: unsupported roster column');
        // Isolated large comparison population; never participates in other
        // fixture endpoints, ordinary guild rosters, or mutable lab state.
        const large = allianceIds.includes(91003) ? Array.from({length: 512}, (_, i) => ({
            ...nations[i % nations.length], id: 95000 + i, nation: `Cedar ${String(i + 1).padStart(3, "0")}`,
            leader: i === 476 ? 'Orchid Steward' : `Leader ${i + 1}`, alliance_id: 91003, alliance: "Cedar League",
            position: i % 13 === 0 ? 1 : 2, cities: 5 + (i % 36), aircraft: (i * 47) % 3000,
            soldier: (i * 3719) % 300000, tank: (i * 197) % 40000, score: 800 + i * 14,
        })) : [];
        const unavailableColumns = new Set([...denied, ...(unavailable >= 0 ? [unavailable] : [])]);
        return { cells: [columns, ...[...population, ...large].filter(n => (allianceIds.includes(n.alliance_id) || nationIds.includes(n.id)) && (!memberOnly || n.position > 1)).map(n => columns.map((col, i) => unavailableColumns.has(i) ? null : values(n)[col!]))],
            renderers: columns.map((col, i) => unavailableColumns.has(i) ? null : typeof available[col!] === "number" ? "comma" : "normal"),
            errors: [...unavailableColumns].map(col => ({ col, msg: "Lab fixture: column unavailable" })) };
    }
    return undefined;
}

export function endpoint(state: LabState, name: string, args: Args): unknown {
    const blitzOpening = blitzOpeningFixture(name, args);
    if (blitzOpening !== undefined) return blitzOpening;
    const grantRequest = grantRequestsEndpoint(state, name, args);
    if (grantRequest !== undefined) return grantRequest;
    const preferences = preferenceEndpoint(state, name, args);
    if (preferences !== undefined) return preferences;
    const accessFixture = accessEndpoint(state, name, args);
    if (accessFixture !== undefined) return accessFixture;
    if (name === "projectcost") return growthProjectQuotes(args);
    if (name === "table") { const growth = growthTable(args); if (growth !== undefined) return growth; }
    const tax = taxEndpoint(state, name, args);
    if (tax !== undefined) return tax;
    if (name === 'permission' && scalar(args, 'command') === 'announcement create') {
        assertArgs(args, 'command');
        return publishPermission(state, args);
    }
    const market = marketEndpoint(name, args);
    if (market !== undefined) return market;
    const analytics = analyticsFixture(name, args);
    if (analytics !== undefined) return analytics;
    switch (name) {
        case 'settings_validation_cheapness':
        case 'settings_validation_errors': return settingsValidation(state, name, args);
        case 'current_treaties': return currentTreatiesFixture(state, args);
        case 'session': assertArgs(args); return session(state);
        case 'permission': {
            assertArgs(args, 'command');
            if (scalar(args, 'command') === 'war counter nation') {
                const allowed = state.profile === 'officer' && state.guild === guilds[0].id;
                return {success: allowed, message: allowed ? null : 'MILCOM role required'};
            }
            if (['escrow add','escrow set'].includes(scalar(args,'command') ?? '')) {
                const allowed = state.profile === 'officer' && state.guild === guilds[0].id;
                return {success: allowed, message: allowed ? null : 'ECON role required'};
            }
            if (process.env.LAB_BANK_RESOLUTION === "1" && ["bank unlocktransfers","deposits convert"].includes(scalar(args, 'command') ?? "")) {
                const allowed = state.profile === "officer" && state.guild === guilds[0].id;
                return { success: allowed, message: allowed ? null : "ADMIN or ECON role required" };
            }
            if (/^grant_template (enable|disable|delete|create \w+)$/.test(scalar(args, 'command') ?? '')) {
                const allowed = state.profile === "officer" && state.guild === guilds[0].id;
                return { success: allowed, message: allowed ? null : "ECON role required" };
            }
            if (/^build (add|delete)$/.test(scalar(args, 'command') ?? '')) {
                const allowed = state.profile === "officer" && state.guild === guilds[0].id;
                return { success: allowed, message: allowed ? null : "ECON role required" };
            }
            const treaty = treatyPermission(state, scalar(args, 'command'));
            if (treaty !== undefined) return treaty;
            if (scalar(args, 'command') === 'audit run') {
                const allowed = process.env.LAB_AUDIT_SCENARIO !== 'denied' && state.profile === 'officer' && state.guild === guilds[0].id;
                return { success: allowed, message: allowed ? null : 'MEMBER role required' };
            }
            if (scalar(args, 'command') === 'nation set rank') {
                const allowed = state.profile === 'officer' && state.guild === guilds[0].id;
                return { success: allowed, message: allowed ? null : 'INTERNAL_AFFAIRS role required' };
            }
            return publishPermission(state, args) ?? { success: false, message: 'Permission not seeded' };
        }
        case 'input_options': {
            assertArgs(args, 'type');
            const type = scalar(args, 'type');
            if (type === 'SessionGuild') {
                const available = eligibleGuilds(state);
                return { size: available.length, key_string: available.map(g => g.id), text: available.map(g => g.name), icon: available.map(() => emptyIcon), subtext: available.map(g => g.allianceName) };
            }
            if (type === 'AGrantTemplate') return grantTemplateOptions(state);
            if (type === 'Role') {
                if (state.guild !== guilds[0].id) return { size: 0, key_string: [], text: [] };
                return { size: 5, key_string: ["900000000000000701", "900000000000000702", "900000000000000703", "900000000000000704", "900000000000000705"],
                    text: ["Economy staff", "Growth member", "Economy officer", "Treasury", "Alliance member"], color: ["#60A5FA", "#22C55E", "#60A5FA", "#F59E0B", "#A3A3A3"] };
            }
            if (type === 'DBAlliancePosition') return alliancePositionOptions(state);
            return type === 'TextChannel' ? settingsChannelOptions(state) : options(type);
        }
        case 'register': {
            assertArgs(args, 'nation', 'confirm');
            if (!state.registrationPending || scalar(args, 'confirm') !== 'true') throw new Error('Lab fixture: registration not available');
            // One seeded proof success and one failure; no live game lookup or simulated general registration.
            if (scalar(args, 'nation') !== String(profiles[state.profile].nation)) {
                return { error: "Set your nation's Discord Username to your Discord ID, save it, then try again" };
            }
            state.registrationPending = false;
            return { success: true };
        }
        case 'set_guild': {
            assertArgs(args, 'guild'); const guild = eligibleGuilds(state).find(g => g.id === scalar(args, 'guild'));
            if (!guild) throw new Error('Lab fixture: guild not available to this account');
            state.guild = guild.id; return { id: guild.id, name: guild.name, icon: emptyIcon } satisfies SetGuild;
        }
        case 'unset_guild': assertArgs(args); state.guild = null; return { success: true };
        case 'balance': {
            assertArgs(args, 'nation'); const requested = scalar(args, 'nation');
            requireHomeGuild(state);
            if (!requested) return balance(state);
            // Mirrors the current explicit-nation ECON_STAFF check; only the two
            // fixture accounts have a seeded ledger, others fail instead of returning zero.
            if (state.profile !== 'officer') throw new Error('You can only view your own balance.');
            const inspected = findNation(requested);
            if (!Object.values(profiles).some(p=>p.nation===inspected.id)) throw new Error('Lab fixture: no ledger seeded for this nation');
            return balance(state, inspected);
        }
        case 'withdraw': return withdraw(state,args);
        case 'records': {
            assertArgs(args,'nation'); const requested = scalar(args,'nation');
            if (!requested) return records(state);
            requireHomeGuild(state);
            if (state.profile !== 'officer') throw new Error('You can only view your own bank records.');
            const inspected = findNation(requested);
            if (!Object.values(profiles).some(p => p.nation === inspected.id)) throw new Error('Lab fixture: no ledger seeded for this nation');
            return records(state,inspected);
        }
        case 'bank_access': assertArgs(args); return { access: access(state) };
        case 'audit_report': {
            if (process.env.LAB_AUDIT_SCENARIO === 'legacy') throw new Error('Unknown endpoint: audit_report');
            assertArgs(args, 'nations', 'includeAudits', 'excludeAudits', 'verbose', 'forceUpdate', 'warningOrHigher', 'skipApiAudits', 'skipDiscordAudits');
            requireHomeGuild(state);
            if (state.profile !== 'officer') throw new Error('Internal Affairs staff role required.');
            const selector = scalar(args, 'nations');
            if (!selector || !/^nation:\d+(,nation:\d+)*$/.test(selector)) throw new Error('Lab requires exact selected nation IDs.');
            const checks = scalar(args, 'includeAudits')?.split(',');
            const scale = process.env.LAB_AUDIT_SCENARIO === 'scale';
            const supportedChecks = ['BUY_SPIES','INACTIVE','INCORRECT_MMR', ...(scale ? ['FINISH_OBJECTIVES','FIX_COLOR','BUY_LAND','UNPOWERED','CHECK_DEPOSITS','NEGATIVE_REVENUE'] : [])];
            if (!checks?.length || checks.some(check => !supportedChecks.includes(check)) || scalar(args, 'excludeAudits')) throw new Error('Lab fixture covers BUY_SPIES, INACTIVE and INCORRECT_MMR only.');
            if (scalar(args, 'verbose')?.toLowerCase() !== 'true') throw new Error('Lab expects remedy descriptions.');
            const header = ['Nation ID', 'Nation', 'Audit status', 'Interview', 'Discord user', 'Active minutes', 'Cities', 'Avg. infra', 'Offensive wars', ...checks];
            const rows = selector.split(',').map(findNation).map(n => {
                const skipped = n.alliance_id !== guilds[0].alliance ? 'Outside the guild alliance' : n.position < 2 ? 'Not a member' : n.vm_turns ? 'Vacation mode' : null;
                if (skipped) return [n.id, n.nation, skipped, ...Array(header.length - 3).fill(null)];
                if (scale) {
                    // Source-shaped representative observations, not an IACheckup emulator.
                    const objectives = n.cities === 1 ? 'Finish the in-game objectives before continuing.' : null;
                    const direct: Record<string, string | null> = {
                        FINISH_OBJECTIVES: objectives,
                        INACTIVE: (Date.now()-n.active_ms)/3600000 > 48 ? "Hasn't logged in for 3 days. Please log in." : null,
                        BUY_SPIES: n.spies < 60 ? `You have ${n.spies} spies. You should always purchase max spies every day` : null,
                        INCORRECT_MMR: n.buildingMMR !== '5050' ? 'The allowed/recommended MMR to be on are the following:\nmmr=5050 (5 barracks, 0 factories, 5 hangars, 0 drydocks in each city)' : null,
                        FIX_COLOR: null, BUY_LAND: null, CHECK_DEPOSITS: null, NEGATIVE_REVENUE: null,
                        UNPOWERED: n.id % 7 === 0 ? 'Some of your cities are unpowered. Check the power plants in your cities.' : null,
                    };
                    const dependent = new Set(['BUY_SPIES','INCORRECT_MMR','FIX_COLOR','BUY_LAND','UNPOWERED','NEGATIVE_REVENUE']);
                    const findings = checks.map(check => objectives && dependent.has(check) ? 'Blocked by FINISH_OBJECTIVES: ' + objectives : direct[check] ?? null);
                    return [n.id,n.nation,findings.some(Boolean) ? 'Findings reported' : 'No failed checks reported',
                        n.id === 92001 ? `https://discord.com/channels/${state.guild}/900000000000000812` : null,
                        null,Math.round((Date.now()-n.active_ms)/60000),n.cities,n.avg_infra,n.off,...findings];
                }
                if (n.id !== 92001 && n.id !== 92002 && n.id !== 92003) throw new Error('Lab fixture: selected audit not seeded for this nation.');
                const finding = n.id === 92001 && checks.includes('BUY_SPIES') ? 'You have 20 spies. Spies can perform various operations, (like destroying planes), and can do so daily, without using a war slot, or bringing you out of beige. You should always purchase max spies every day' : null;
                const mmr = checks.includes('INCORRECT_MMR') && n.buildingMMR !== '5050' ? 'The allowed/recommended MMR to be on are the following:\nmmr=5050 (5 barracks, 0 factories, 5 hangars, 0 drydocks in each city)' : null;
                return [n.id, n.nation, finding || mmr ? 'Findings reported' : 'No failed checks reported',
                    n.id === 92001 ? `https://discord.com/channels/${state.guild}/900000000000000812` : null,
                    n.id === 92001 ? profiles.member.name : n.id === 92002 ? profiles.officer.name : null, Math.round((Date.now() - n.active_ms) / 60000),
                    n.cities, n.avg_infra, n.off, ...checks.map(check => check === 'BUY_SPIES' ? finding : check === 'INCORRECT_MMR' ? mmr : null)];
            });
            return { cells: [header, ...(process.env.LAB_AUDIT_SCENARIO === 'invalid' ? rows.slice(0, -1) : rows)] } satisfies WebTable;
        }
        case 'my_audits': {
            assertArgs(args); requireHomeGuild(state);
            // BUY_SPIES: seeded member has 20/60 spies, last purchase >1 day ago;
            // officer has 60/60. This is a checkup result, not a fabricated stockpile audit.
            const me = self(state);
            return { values: state.profile === 'member' ? [{ audit: 'BUY_SPIES', severity: 1, value: String(me.spies),
                description: `You have ${me.spies} spies. Spies can perform various operations, (like destroying planes), and can do so daily, without using a war slot, or bringing you out of beige. You should always purchase max spies every day` }] : [] } satisfies WebAudits;
        }
        case 'table': {
            const publishRecipients = publishRecipientTable(state, args);
            if (publishRecipients !== undefined) return publishRecipients;
            assertArgs(args, 'type', 'selection_str', 'columns');
            const type = scalar(args, 'type');
            const selection = scalar(args, 'selection_str');
            const columns = Array.isArray(args.columns) ? args.columns : [args.columns];
            const settings = settingsTable(state, type, selection, columns);
            if (settings !== undefined) return settings;
            const treatyIdentity = treatyIdentityFixture(type, selection, columns);
            if (treatyIdentity !== undefined) return treatyIdentity;
            // The general transaction viewer resolves only the distinct game parties in its returned records.
            if (columns.join('|') === '{getid}|{getname}' && selection) {
                if (type === 'DBNation' && /^\d+(?:,\d+)*$/.test(selection)) {
                    const ids = new Set(selection.split(',').map(Number));
                    return { cells: [columns, ...labCurrentNations(state).filter(n => ids.has(n.id)).map(n => [n.id, n.nation])], renderers: ['number', 'normal'], errors: [] };
                }
                if (type === 'DBAlliance' && /^AA:\d+(?:,AA:\d+)*$/.test(selection)) {
                    const ids = new Set(selection.split(',').map(token => Number(token.slice(3))));
                    return { cells: [columns, ...guilds.filter(g => ids.has(g.alliance)).map(g => [g.alliance, g.allianceName])], renderers: ['number', 'normal'], errors: [] };
                }
            }
            if (type === 'Alliance' || type === 'DBAlliance') return allianceTable(selection, columns, labCurrentNations(state));
            const publicRoster = publicRosterTable(args, state);
            if (publicRoster) return publicRoster;
            if (type === 'DBWar') {
                const exact = exactAllianceWarFixture(selection, columns);
                if (exact) return exact;
            }
            if (type === 'DBWar' && columns.join('|') === '{getwarid}|{getwartype}') {
                const war = wars.find(w => String(w.id) === selection);
                if (!war || war.warType == null) throw new Error('Lab fixture: no war type seeded for selected war');
                return { cells: [columns, [war.id, war.warType]], renderers: ['number', 'enum:WarType'] };
            }
            const buyColumns = ['{getid}', ...['SOLDIER','TANK','AIRCRAFT','SHIP','SPIES','MISSILE','NUKE'].map(unit => '{getremainingunitbuy(unit:' + unit + ')}')];
            if (type === 'DBNation' && columns.join('|') === buyColumns.join('|')) {
                const n = findNation(selection);
                if (n.id !== self(state).id) throw new Error('Lab fixture: recruitment table is only seeded for your own nation');
                return { cells: [columns, [n.id, ...remainingBuys(n), 0, 0]] };
            }
            throw new Error('Lab fixture: only exact war type, own recruitment and roster reads are seeded');
        }
        case 'multi_buster': {
            assertArgs(args, 'nation', 'forceUpdate');
            return multiDetailFixture(state, findNation(scalar(args, 'nation')), scalar(args, 'forceUpdate') === 'true');
        }
        case 'multi_v2': {
            assertArgs(args, 'nation', 'forceUpdate');
            return multiCheckFixture(state, findNation(scalar(args, 'nation')), scalar(args, 'forceUpdate') === 'true');
        }
        case 'multi_overview': return multiPatternsFixture(state, args);
        case 'multi_economics': return multiEconomicsFixture(state, args);
        case 'warsinvolving': return allianceWarsFixture(args);
        case 'my_wars': {
            assertArgs(args); requireHomeGuild(state); return myWars(self(state));
        }
        case 'spyops':
        case 'intel': {
            if (name === 'intel') {
                requireHomeGuild(state);
                assertArgs(args, 'attacker', 'dnrTopX', 'ignoreDNR', 'score', 'numResults');
            } else assertArgs(args, 'attacker', 'targets', 'operations', 'requiredSuccess', 'prioritizeKills', 'numResults');
            const actor = scalar(args, 'attacker') ? findNation(scalar(args, 'attacker')) : self(state);
            return spyFixture(actor, name, {targets: scalar(args, 'targets'), operations: scalar(args, 'operations'),
                success: finderNumber(args, 'requiredSuccess', 40), limit: finderNumber(args, 'numResults', name === 'intel' ? 8 : 5),
                prioritizeKills: finderFlag(args, 'prioritizeKills')});
        }
        case 'treasure':
        case 'bounty': {
            assertArgs(args, 'nation', 'onlyWeaker', 'ignoreDNR', 'numResults', ...(name === 'bounty' ? ['bountyTypes'] : []));
            const {me,homePolicy} = finderActor(state,args);
            const rawTypes = scalar(args,'bountyTypes');
            const types = rawTypes ? rawTypes.split(',') : [];
            if (types.some(type => !['RAID','ORD','ATT','NUCLEAR'].includes(type))) throw new Error('Lab fixture: invalid bounty type');
            return rewardTargets(me,name,{homePolicy,numResults:finderNumber(args,'numResults',5),
                onlyWeaker:finderFlag(args,'onlyWeaker'),ignoreDnr:finderFlag(args,'ignoreDNR'),types});
        }
        case 'raid': {
            assertArgs(args, 'nation', 'nations', 'num_results', 'weak_ground', 'vm_turns', 'beige_turns', 'ignore_dnr', 'time_inactive', 'min_loot');
            const {me,homePolicy}=finderActor(state,args);
            const selected=scalar(args,'nations')??'*,#position<=1';
            const duration = scalar(args, 'time_inactive') || '7d';
            const timediff = /^timediff:(\d+)$/.exec(duration.trim());
            const parts = /^(\d+(?:\.\d+)?)\s*(s|m|h|d|w)$/.exec(duration.trim());
            if (!timediff && !parts) throw new Error('Lab fixture: time_inactive must be a timediff value or simple s/m/h/d/w duration');
            const inactiveMinutes = timediff ? Number(timediff[1])/60000 :
                Number(parts![1]) * ({ s:1/60, m:1, h:60, d:1440, w:10080 } as Record<string, number>)[parts![2]];
            return raidTargets(me,{selector:selected,numResults:Math.max(0,finderNumber(args,'num_results',8)),inactiveMinutes,
                beigeTurns:finderNumber(args,'beige_turns',0),vmTurns:finderNumber(args,'vm_turns',0),weakGround:finderFlag(args,'weak_ground'),
                ignoreDnr:finderFlag(args,'ignore_dnr'),minLoot:finderNumber(args,'min_loot',-1,false)},homePolicy);
        }
        case 'war': {
            assertArgs(args,'nation','nations','numResults','attackerScore','includeInactives','includeApplicants','onlyPriority','onlyWeak','onlyEasy','onlyLessCities','includeStrong');
            const {me,homePolicy}=finderActor(state,args);
            return warTargets(me,{
                selector:scalar(args,'nations')??'*',homePolicy,numResults:finderNumber(args,'numResults',8),
                attackerScore:finderOptionalNumber(args,'attackerScore'),
                includeInactives:finderFlag(args,'includeInactives'),includeApplicants:finderFlag(args,'includeApplicants'),
                onlyPriority:finderFlag(args,'onlyPriority'),onlyWeak:finderFlag(args,'onlyWeak'),onlyEasy:finderFlag(args,'onlyEasy'),
                onlyLessCities:finderFlag(args,'onlyLessCities'),includeStrong:finderFlag(args,'includeStrong'),
            });
        }
        case 'damage': {
            assertArgs(args,'nation','nations','numResults','includeApps','includeInactives','filterWeak','noNavy','targetMeanInfra','targetCityMax','targetBeigeMax','includeBeige','relativeNavalStrength','warRange');
            const {me,homePolicy}=finderActor(state,args);
            return damageTargets(me,{
                selector:scalar(args,'nations')??'*',homePolicy,numResults:finderNumber(args,'numResults',15),
                includeApps:finderFlag(args,'includeApps'),includeInactives:finderFlag(args,'includeInactives'),
                filterWeak:finderFlag(args,'filterWeak'),noNavy:finderFlag(args,'noNavy'),includeBeige:finderFlag(args,'includeBeige'),
                targetMeanInfra:finderFlag(args,'targetMeanInfra'),targetCityMax:finderFlag(args,'targetCityMax'),targetBeigeMax:finderFlag(args,'targetBeigeMax'),
                relativeNavalStrength:finderOptionalNumber(args,'relativeNavalStrength'),warRange:finderOptionalNumber(args,'warRange'),
            });
        }
        case 'unprotected': {
            assertArgs(args,'nation','nations','num_results','includeAllies','ignoreODP','ignore_dnr','maxRelativeTargetStrength','maxRelativeCounterStrength');
            const {me,homePolicy}=finderActor(state,args);
            return unprotectedTargets(me,{
                selector:scalar(args,'nations')??'*',homePolicy,numResults:finderNumber(args,'num_results',8),
                includeAllies:finderFlag(args,'includeAllies'),ignoreODP:finderFlag(args,'ignoreODP'),ignoreDnr:finderFlag(args,'ignore_dnr'),
                maxRelativeTargetStrength:finderNumber(args,'maxRelativeTargetStrength',1.2,false),
                maxRelativeCounterStrength:finderNumber(args,'maxRelativeCounterStrength',1.2,false),
            });
        }
        case 'announcement_titles': {
            assertArgs(args, 'read'); requireHomeGuild(state);
            return { values: recipientAnnouncements(state).filter(a => a.type === 0 && (scalar(args, 'read')?.toLowerCase() === 'true' || !isRead(state,a.id))).map(a => ({ ...a, content: null, active: !isRead(state,a.id) })) };
        }
        case 'view_announcement': case 'read_announcement': case 'unread_announcement': {
            assertArgs(args, 'ann_id'); requireHomeGuild(state); const a = getAnnouncement(state, args);
            const wasUnread = !isRead(state, a.id);
            mark(state, a.id, name !== 'unread_announcement');
            return name === 'view_announcement' ? { ...a, active: wasUnread } : { success: true };
        }
        case 'mark_all_read': assertArgs(args); requireHomeGuild(state); recipientAnnouncements(state).forEach(a => mark(state,a.id,true)); return { success: true };
        case 'unread_count': assertArgs(args); requireHomeGuild(state); return { value: recipientAnnouncements(state).filter(a => !isRead(state,a.id)).length };
        default: throw new Error(`Lab fixture: endpoint ${name} not implemented`);
    }
}
