import { grantRequestsCommand } from "./grantRequests";
import { accessCommand } from "./memberAccess";
import { assignmentCommand } from "./assignmentSheets";
import { warRoomFixture } from "./warRooms";
import { treatyCommand } from "./treaties";
import { interviewFixture } from "./interviews";
import { personalAlertFixture } from "./personalAlerts";
import { preferenceCommand } from "./personalPreferences";
import { growthCommand } from "./growth";
import { taxCommand } from "./taxExpenses";
import { marketCommand } from "./market";
import { bankAlertCommand } from "./bankAlerts";
import { guilds, profiles, nations, self, findNation, scalar, assertArgs, unitCaps, balance, resourceTypes, labCurrentNation, labPositions, labSetPosition, labAdjustDeposits, unlockFixtureBank, type LabNation, type LabState, type Args } from './fixtures';
import { wars, WAR_MIN, WAR_MAX, remainingBuys } from './nations';
import { counterFixture, spyCounterFixture, warCostFixture } from "./allianceWars";
import { publishAnnouncement } from "./announcementPublish";
import { settingsCommand } from './settings';
import { cityBuildCommand } from './cityBuilds';
import { economyCommand } from './personalEconomy';
import { bulkTransfer } from './bulkTransfer';

type Button = { label: string; cmd: string };
type Alliance = typeof guilds[number];
type Subject = LabNation | Alliance;
const unitFields = ['soldier', 'tank', 'aircraft', 'ship', 'spies'] as const;
const unitEmoji = ['💂', '⚙', '✈', '🚢', '🔎'];
const buildingUnitCap = [3000, 250, 15, 5];
const colors = ['AQUA', 'BEIGE', 'BLACK', 'BLUE', 'BROWN', 'GRAY', 'GREEN', 'LIME', 'MAROON', 'OLIVE', 'ORANGE', 'PINK', 'PURPLE', 'RED', 'WHITE', 'YELLOW'];
const ranks: Record<number,string> = { 5:'LEADER',4:'HEIR',3:'OFFICER',2:'MEMBER',1:'APPLICANT',0:'REMOVE',[-1]:'BAN' };
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const tick = String.fromCharCode(96);
const quoted = (s: string | number) => tick + s + tick;
const code = (s: string, lang = '') => tick.repeat(3) + lang + '\n' + s + '\n' + tick.repeat(3);
const timestamp = (ms: number) => '<t:' + Math.floor(ms / 1000) + ':R>';
const nationUrl = (n: LabNation) => 'https://politicsandwar.com/nation/id=' + n.id;
const allianceUrl = (id: number) => 'https://politicsandwar.com/alliance/id=' + id;
const link = (label: string, url: string) => '[' + label + '](<' + url + '>)';
const nationLink = (n: LabNation) => link(n.nation, nationUrl(n));
const allianceLink = (id: number, name: string) => link(name, allianceUrl(id));
const color = (n: LabNation) => colors[n.color_id] ?? 'UNKNOWN';
const asNation = (subject: Subject): subject is LabNation => 'nation' in subject;
const nationMembers = (a: Alliance) => nations.filter(n => n.alliance_id === a.alliance);
const profileFor = (n: LabNation) => Object.values(profiles).find(p => p.nation === n.id);
const fmtResources = (resources: Record<string, number>) => '{' + Object.entries(resources).filter(([,v]) => v !== 0).map(([k,v]) => k.toUpperCase() + ':' + fmt(v)).join(', ') + '}';
const total = (group: LabNation[], value: (n: LabNation) => number) => group.reduce((sum, n) => sum + value(n), 0);
const unitMMR = (n: LabNation) => unitFields.slice(0,4).map((unit, i) => n[unit] / (n.cities * buildingUnitCap[i]));
const buildMMR = (n: LabNation) => [...n.buildingMMR].map(Number);
const taxable = (n: LabNation) => n.position > 1 && n.vm_turns === 0 && !['GRAY', 'BEIGE'].includes(color(n));
const active = (n: LabNation) => Date.now() - n.active_ms < 5 * 86400000;

function button(label: string, path: string, args: Record<string, string>, behavior = '='): Button {
    return { label, cmd: behavior + JSON.stringify({ ...args, '': path }) };
}
// IMessageBuilder.modal serializes a modal create command with fixed defaults and requested argument names.
function modal(label: string, path: string, args: Record<string, string>, prompt: string[]): Button {
    const defaults = Object.fromEntries(Object.entries(args).map(([key, val]) => [key.toLowerCase(), val]));
    const values = { command: path, arguments: prompt.map(key => key.toLowerCase()).join(','), ...(Object.keys(defaults).length ? { defaults: JSON.stringify(defaults) } : {}) };
    return button(label, 'modal create', values);
}
function nationActions(state: LabState, n: LabNation): Button[] {
    const id = String(n.id), url = nationUrl(n), qualified = 'nation:' + id;
    // Synthetic home-guild officer has both ECON and INTERNAL_AFFAIRS for staff walkthroughs.
    const result: Button[] = [];
    if (self(state).id === n.id || (state.profile === 'officer' && state.guild === guilds[0].id)) result.push(button('Audit', 'audit run', { nationList: qualified }));
    result.push(
        button('Bans', 'nation list bans', { nationId: id }),
        button('Reports', 'report search', { nationIdReported: id }),
        button('Projects', 'project slots', { nation: url }),
        button('Departures', 'nation departures', { nationOrAlliance: url, time: '9999d' }),
        button('Multis', 'nation list multi', { nation: url }),
        button('Reroll', 'nation reroll', { nation: url }),
    );
    if (n.alliance_id) result.push(button('Alliance', 'who', { nationOrAlliances: allianceUrl(n.alliance_id) }));
    result.push(
        modal('Score', 'nation score', { nation: url }, ['missiles', 'nukes', 'projects', 'avg_infra', 'builtMMR']),
        button('Revenue', 'nation revenue', { nations: url }),
        button('War Info', 'war info', { nation: url }),
    );
    const guild = guilds.find(g => g.id === state.guild);
    if (guild) result.push(modal('Counter', 'war counter nation', { target: url, counterWith: 'AA:' + guild.alliance }, ['ping']));
    result.push(
        button('Loot', 'nation loot', { nationOrAlliance: url }),
        button('Cost', 'alliance cost', { nations: url }),
        modal('Unit History', 'unit history', { nation: url }, ['unit']),
    );
    return result;
}
function allianceActions(a: Alliance): Button[] {
    const id = 'aa:' + a.alliance;
    return [
        button('Military Graph', 'alliance stats metricsByTurn', { metric: 'GROUND_PCT', coalition: id, start: '7d' }),
        modal('City Tier Graph', 'stats_tier cityTierGraph', { coalition1: id }, ['coalition2']),
        modal('Strength Tier Graph', 'stats_tier strengthTierGraph', { coalition1: id }, ['coalition2']),
        modal('MMR Tier Graph', 'stats_tier mmrTierGraph', { coalition1: id }, ['coalition2']),
        modal('Spy Tier Graph', 'stats_tier spyTierGraph', { coalition1: id }, ['coalition2']),
        modal('Create Coalition', 'coalition create', { alliances: id }, ['coalitionName']),
        modal('Add Sphere Coalition', 'coalition generate', { rootAlliance: id, topX: '80' }, ['coalition']),
        modal('Departures', 'alliance departures', { nationOrAlliance: id }, ['time']),
        modal('Loot', 'nation loot', { nationOrAlliance: id }, ['nationScore']),
        button('Cost', 'alliance cost', { nations: id }),
        modal('Find Offshores', 'offshore find for_coalition', { alliance: id, cutoffMs: '200d' }, []),
    ];
}

let nextMessageId = Date.now() * 1000;
function embed(title: string, description: string, buttons: Button[] = [], users?: Record<string, string>) {
    // WebMessage.build / AMessageBuilder.addJson emits an embed with numeric message id and timestamp.
    return { id: ++nextMessageId, timestamp: Date.now(), embeds: [{ title, description }], buttons,
        ...(users && Object.keys(users).length ? { users } : {}) };
}

function nationDescription(n: LabNation) {
    // DBNation.toFullMarkdown: preserve sections, markup, units and relationships; facts are synthetic.
    const rows = [
        nationLink(n) + ' | ' + n.leader + ' | ' + timestamp(n.founded_ms),
        n.alliance_id ? allianceLink(n.alliance_id, n.alliance) + ' | ' + quoted(ranks[n.position] ?? 'MEMBER') + ' | ' + timestamp(n.joined_ms) : quoted('AA:0'),
    ];
    const profile = profileFor(n);
    if (profile) rows.push('<@' + profile.id + '> | ' + link(profile.name, 'https://discord.com/users/' + profile.id) + ' | ' + timestamp(n.founded_ms - 86400000 * 180), '');
    rows.push(
        'I:' + quoted(fmt(n.avg_infra)) + ' 🏗️ | ' + quoted('c' + n.cities) + ' | O:' + quoted(n.off + '/' + n.max_off) + ' 🗡️ | D:' + quoted(n.def + '/3') + ' 🛡️ | ' + quoted(fmt(n.score) + 'ns'),
        [n.domesticPolicy, n.warPolicy, n.continent, color(n) + (n.beige_turns ? '=' + n.beige_turns : '')].map(quoted).join(' | ') + ' | ' + timestamp(n.active_ms) + ' ⏰',
        '',
    );
    if (n.vm_turns > 0) rows.push('**VM:** ' + timestamp(n.active_ms) + ' - ' + timestamp(Date.now() + n.vm_turns * 7200000) + ' (' + n.vm_turns + ' turns left)');
    const caps = unitCaps(n);
    const capValues = [caps.soldier_cap, caps.tank_cap, caps.aircraft_cap, caps.ship_cap, caps.spy_cap];
    const buys = remainingBuys(n);
    const unitText = unitFields.map((key, i) => unitEmoji[i] + ' ' + [n[key], buys[i], capValues[i]].map(v => String(v).padStart(6)).join('|')).join('\n');
    rows.push(
        '**Units:** Now/Remaining Buy/Cap (assumes 5553)',
        code(unitText, 'json') + ' MMR[Build]=' + quoted(n.buildingMMR) + ' | MMR[Unit]=' + quoted(unitMMR(n).map(Math.round).join('')),
        '',
        '**Attack Range**: War=' + quoted(fmt(n.score * WAR_MIN) + '-' + fmt(n.score * WAR_MAX)) + ' | Spy=' + quoted(fmt(n.score * .4) + '-' + fmt(n.score * 2.5)),
        '**Defense Range**: War=' + quoted(fmt(n.score / WAR_MAX) + '-' + fmt(n.score / WAR_MIN)) + ' | Spy=' + quoted(fmt(n.score / 2.5) + '-' + fmt(n.score / .4)),
        '',
    );
    const timers = [n.cityTurns > 0 && 'city=' + n.cityTurns, n.projectTurns > 0 && 'project=' + n.projectTurns].filter(Boolean);
    if (timers.length) rows.push('**Timers:** ' + quoted('{' + timers.join(', ') + '}'));
    rows.push(
        '**Revenue:** worth: ' + quoted('$' + fmt(n.revenueWorth)),
        code(fmtResources(n.revenue), 'json'),
        '',
    );
    const slots = Math.floor(n.cities * n.avg_infra / 4000) + 1 + 2 * ['RESEARCH_AND_DEVELOPMENT_CENTER', 'MILITARY_RESEARCH_CENTER'].filter(p => n.projectNames.includes(p)).length;
    const names = [...n.projectNames].sort().map(name => {
        const acronym = name.split('_').map(part => part[0]).join('');
        return ['IRON_DOME','VITAL_DEFENSE_SYSTEM'].includes(name) ? '**' + acronym + '**' : acronym;
    });
    rows.push('**Projects:** ' + n.projects + '/' + slots + '\n- ' + names.join(', '));
    const blockaders = [...new Set(wars.filter(w => w.blockader && w.blockader !== n.id && (w.attacker === n.id || w.defender === n.id)).map(w => w.blockader!))];
    if (blockaders.length) rows.push('Blockaded By: ' + blockaders.map(id => nationLink(findNation(String(id)))).join(','));
    return rows.join('\n');
}

function groupDescription(group: LabNation[], alliance?: Alliance) {
    // Based on NationList.toMarkdown and DBAlliance.toShrinkMarkdown. The fixture records no treaties
    // or historical alliance-bank loot; active-war aggregates use the same seeded wars as the endpoints.
    const members = group.filter(n => n.position > 1 && n.vm_turns === 0);
    const applicants = group.filter(n => n.position === 1 && n.vm_turns === 0);
    const rows: string[] = [];
    const uniqueAlliances = [...new Set(group.map(n => n.alliance_id))];
    if (alliance) {
        const ranked = [...guilds].sort((a,b) => total(nationMembers(b).filter(n=>n.position>1 && !n.vm_turns), n=>n.score) - total(nationMembers(a).filter(n=>n.position>1 && !n.vm_turns), n=>n.score));
        rows.push(quoted('AA:' + alliance.alliance) + ' | ' + allianceLink(alliance.alliance, alliance.allianceName) + ' | ' + quoted('#' + (ranked.findIndex(g=>g.alliance===alliance.alliance)+1)));
    }
    else {
        rows.push('> ' + group.length + ' nations' + (uniqueAlliances.length === 1 ? uniqueAlliances[0] ? ' in ' + allianceLink(uniqueAlliances[0], group[0].alliance) : ' (No alliance)' : ' in'));
        if (uniqueAlliances.length > 1) for (const id of uniqueAlliances) {
            const inAlliance = group.filter(n => n.alliance_id === id);
            rows.push('> - ' + (id ? allianceLink(id,inAlliance[0].alliance) : 'None') + 'x' + inAlliance.length);
        }
        const colorCounts = Object.fromEntries([...new Set(group.map(color))].map(c => [c, group.filter(n => color(n) === c).length]));
        rows.push(Object.keys(colorCounts).length === 1 ? '**Color:** ' + quoted(color(group[0])) : '**Colors:** ' + quoted(fmtResources(colorCounts)));
    }
    const positions = members.length + ' members (' + members.filter(active).length + ' active/' + members.filter(taxable).length + ' taxable)' + (applicants.length ? ' | ' + applicants.length + ' applicants (' + applicants.filter(active).length + ' active)' : '');
    const stats = total(group, n => n.off) + '🗡 | ' + total(group, n => n.def) + '🛡 | ' + total(members, n => n.cities) + '🏙 (avg:' + fmt(members.length ? total(members, n => n.cities) / members.length : 0) + ') | ' + fmt(total(members, n => n.score)) + 'ns' + (alliance && group.length ? ' | ' + color(group[0]) : '');
    rows.push(code(positions + '\n' + stats), '');
    const average = (mmr: (n: LabNation) => number[]) => [0,1,2,3].map(i => fmt(total(members, n => mmr(n)[i]) / Math.max(1, members.length))).join('/');
    rows.push('**MMR[Build]**: ' + quoted(average(buildMMR)), '**MMR[Unit]**: ' + quoted(average(unitMMR)), '');
    const groupIds = new Set(group.map(n => n.id));
    const warCounts = new Map<number,number>();
    for (const war of wars) {
        if (!groupIds.has(war.attacker) && !groupIds.has(war.defender)) continue;
        const attacker = findNation(String(war.attacker)), defender = findNation(String(war.defender));
        if (!active(attacker) || !active(defender)) continue;
        const other = (groupIds.has(attacker.id) ? defender : attacker).alliance_id;
        if (other) warCounts.set(other, (warCounts.get(other) ?? 0) + 1);
    }
    if (warCounts.size) {
        rows.push('**Alliance Wars:**' + (alliance ? ' ' + [...warCounts.values()].reduce((a,b)=>a+b,0) + ' wars across ' + warCounts.size + ' alliances' : ''));
        for (const [id,count] of [...warCounts].sort((a,b)=>b[1]-a[1])) {
            rows.push('- ' + allianceLink(id,guilds.find(g => g.alliance === id)?.allianceName ?? String(id)) + ': ' + count + ' wars');
        }
    }
    if (alliance) rows.push(quoted('No treaties'));
    const revenue: Record<string, number> = {};
    for (const nation of members.filter(taxable)) for (const [resource, amount] of Object.entries(nation.revenue)) revenue[resource] = (revenue[resource] ?? 0) + amount;
    if (Object.keys(revenue).length) rows.push('**Taxable Nation Revenue:** ' + quoted(fmtResources(revenue)), '- worth: ' + quoted('$' + fmt(total(members.filter(taxable), n=>n.revenueWorth))));
    else rows.push(quoted('No taxable revenue'));
    if (alliance) rows.push(quoted('No loot history'));
    return rows.join('\n');
}

function subjectFrom(value: string): Subject {
    const token = value.trim();
    // The seeded selector supports exact names, IDs, nation:/aa: IDs, and P&W entity links.
    // Anything else that needs the real Locutus expression/snapshot parser remains unsupported.
    const alliance = guilds.find(g => [String(g.alliance), 'aa:' + g.alliance, 'alliance:' + g.alliance, allianceUrl(g.alliance), g.allianceName.toLowerCase()].includes(token.toLowerCase().replace(/\/$/, '')));
    if (alliance) return alliance;
    const id = token.match(/^(?:nation:|https?:\/\/(?:www\.)?politicsandwar\.com\/nation\/id=)(\d+)\/?$/i)?.[1];
    return findNation(id ?? token);
}
function selection(args: Args, state: LabState) {
    const value = args.nationOrAlliances;
    const tokens = (Array.isArray(value) ? value : value?.split(',') ?? []).map(s => s.trim()).filter(Boolean);
    if (!tokens.length) throw new Error('Lab fixture: provide a nation or alliance');
    const subjects = tokens.flatMap(token => token === '*' ? nations : [subjectFrom(token)]).map(subject => asNation(subject) ? labCurrentNation(state, subject) : subject);
    const distinct = [...new Map(subjects.map(s => [asNation(s) ? 'nation:' + s.id : 'aa:' + s.alliance, s])).values()];
    const resolved = [...new Map(distinct.flatMap(s => asNation(s) ? [s] : nationMembers(s).map(n => labCurrentNation(state, n))).map(n => [n.id,n])).values()];
    return { distinct, resolved };
}
const bool = (args: Args, key: string) => {
    const value = scalar(args,key)?.toLowerCase();
    if (value == null || value === 'false') return false;
    if (value === 'true') return true;
    throw new Error('Lab fixture: ' + key + ' expects true or false');
};

function pageEmbed(title: string, commandArgs: Args, page: number, chunk: number, entries: string[], users?: Record<string, string>) {
    const count = Math.ceil(entries.length / chunk);
    if (page < 0 || page >= count) throw new Error('Lab fixture: page outside seeded listing');
    const buttons: Button[] = [];
    const pagination = (label: string, target: number) => ({ label, cmd: JSON.stringify({ ...commandArgs, page: String(target), '': 'who' }) });
    if (page > 0) buttons.push(pagination('⬅️ Previous', page - 1));
    if (page < count - 1) buttons.push(pagination('Next ➡️', page + 1));
    return embed(title, entries.slice(page * chunk, (page + 1) * chunk).join('\n'), buttons, users);
}

// BankCommands.resetDeposits -> ResetDepositsBuilder: progress, reviewed embed + file,
// then ordinary returned prose. Only the two seeded, single-nation ledgers are supported.
// The intentional interruption occurs after applying the synthetic Northglass reset.
export function resetDepositsCommand(state: LabState, args: Args): { frames: object[]; interrupted?: boolean } {
    if (state.profile !== 'officer' || state.guild !== guilds[0].id) {
        return { frames: [{ content: 'No permission: Requires ECON in this guild', success: false }] };
    }
    const ignores = ['ignoreGrants', 'ignoreLoans', 'ignoreTaxes', 'ignoreBankDeposits', 'ignoreEscrow'];
    assertArgs(args, 'nations', 'force', ...ignores);
    if (ignores.some(key => bool(args, key))) throw new Error('Lab fixture: only a full deposit reset is seeded');
    const filter = scalar(args, 'nations');
    const target = findNation(filter);
    if (!Object.values(profiles).some(p => p.nation === target.id)) throw new Error('Lab fixture: no ledger seeded for this nation');
    const force = bool(args, 'force');
    const ledger = balance(state, target).breakdown;
    const rows = (['DEPOSIT','TAX','GRANT'] as const).map((category, i) => ({
        category, note: ['#deposit','#tax','#expire'][i], values: ledger[category] ?? resourceTypes.map(() => 0),
    })).filter(row => row.values.some(value => value !== 0));
    if (!rows.length) return { frames: [{ content: 'Nothing to reset for `' + filter + '`', success: true }] };
    const fmtVector = (values: number[]) => fmtResources(Object.fromEntries(resourceTypes.map((resource, i) => [resource, values[i]])));
    const progress = { id: ++nextMessageId, timestamp: Date.now(), content: 'Please wait...' };
    const qualified = 'nation:' + target.id;
    const details = 'Resetting deposits for `' + filter + '`\n' + rows.map(row =>
        (row.category === 'GRANT' ? 'Adding' : 'Subtracting') + ' `' + qualified + ' ' + fmtVector(row.values.map(Math.abs)) + ' ' + row.note + '`',
    ).join('\n');
    if (force) {
        state.resetDeposits.add(target.id);
        return { frames: [progress, { content: details, success: true }], interrupted: target.id === profiles.officer.nation };
    }
    const total = resourceTypes.map((_, i) => rows.reduce((sum, row) => sum - row.values[i], 0));
    const body = rows.map(row => 'Net Adding `' + filter + ' ' + fmtVector(row.values.map(v => -v)) + ' ' + row.note + '`').join('\n')
        + '\nTotal Net: `' + filter + ' ' + fmtVector(total) + '`\n\nSee attached file for transaction details';
    const confirmation = {
        ...embed('Reset deposits for ' + filter, body, [button('Confirm', 'deposits reset', { ...args, force: 'true' } as Record<string, string>, '')]),
        files: { 'transaction.txt': details },
    };
    return { frames: [progress, confirmation, { content: body, success: true }] };
}

// Representative responses to exact scenarios, not a second combat engine.
function casualties(args: Args): object[] {
    assertArgs(args, 'me','enemy','attack','warType','defFortified','attAirControl','defAirControl','att_ground_control');
    const actor = findNation(scalar(args,'me'));
    const enemy = findNation(scalar(args,'enemy'));
    const attack = scalar(args,'attack');
    const type = scalar(args,'warType');
    // Alternate-actor fixture with all four returned outcomes for the display.
    // These illustrative numbers are not a combat model.
    if (actor.id === 92003 && enemy.id === 92016 && attack === 'GROUND' && type === 'ORD' &&
        ['defFortified','attAirControl','defAirControl','att_ground_control'].every(key => scalar(args,key) === undefined)) {
        const loss = (unit: string, range: string) => '- ' + unit + '=' + quoted(range);
        return [{ content: [
            '**GROUND**: Attacker Consumption (worth: ~$12,345.67):',
            quoted('{GASOLINE=12.5,MUNITIONS=25}'),
            ' (soldier: ' + actor.soldier + ', tanks: ' + actor.tank + ') -> (soldier: ' + enemy.soldier + ', tanks: ' + enemy.tank + ')',
            '', 'UTTER_FAILURE=5%',
            'Attacker losses: ' + loss('SOLDIER','[100 - 300] (avg:200 worth $120,000)'),
            loss('TANK','[1 - 5] (avg:3 worth $3,000)'),
            'Defender losses: none',
            '', 'PYRRHIC_VICTORY=15%',
            'Attacker losses: ' + loss('SOLDIER','[50 - 200] (avg:125 worth $75,000)'),
            'Defender losses: ' + loss('SOLDIER','[40 - 100] (avg:70 worth $42,000)'),
            '', 'MODERATE_SUCCESS=50%',
            'Attacker losses: ' + loss('SOLDIER','[20 - 80] (avg:50 worth $30,000)'),
            loss('TANK','[0 - 2] (avg:1 worth $1,000)'),
            'Defender losses: ' + loss('SOLDIER','[100 - 300] (avg:200 worth $120,000)'),
            loss('TANK','[2 - 8] (avg:5 worth $5,000)'),
            loss('INFRASTRUCTURE','[20 - 70] (avg:45 worth $45,000)'),
            '', 'IMMENSE_TRIUMPH=30%',
            'Attacker losses: ' + loss('SOLDIER','[5 - 15] (avg:10 worth $6,000)'),
            'Defender losses: ' + loss('SOLDIER','[200 - 400] (avg:300 worth $180,000)'),
        ].join('\n'), success: true }];
    }
    const expected = actor.id === 92001 && enemy.id === 92004 && attack === 'GROUND' && type === 'RAID' ? ['false','true','false','true'] :
        actor.id === 92001 && enemy.id === 92007 && attack === 'GROUND' && type === 'ATT' ? ['true','false','true','true'] :
        actor.id === 92001 && enemy.id === 92007 && attack === 'AIRSTRIKE_AIRCRAFT' && type === 'ATT' ? ['true','false','true',undefined] :
        actor.id === 92001 && enemy.id === 92006 && attack === 'GROUND' && type === 'RAID' ? [undefined,undefined,undefined,undefined] : undefined;
    const flags = ['defFortified','attAirControl','defAirControl','att_ground_control'].map(key => scalar(args,key)?.toLowerCase());
    if (!expected || flags.some((flag,i) => flag !== expected[i])) throw new Error('Lab fixture: no casualty result seeded for this exact scenario and roles');
    const ground = attack === 'GROUND';
    const units = ground ? 'SOLDIER' : 'AIRCRAFT';
    const label = ground ? '(soldier: ' + actor.soldier + ', tanks: ' + actor.tank + ') -> (soldier: ' + enemy.soldier + ', tanks: ' + enemy.tank + ')' : actor.aircraft + ' -> ' + enemy.aircraft;
    const easy = enemy.id !== 92007;
    return [{ content: '**' + attack + '**: Attacker Consumption (worth: ~$' + (ground ? '125,400' : '85,200') + '):\n' + quoted('{GASOLINE=20,MUNITIONS=25}') + '\n ' + label +
        '\n\n' + (easy ? 'IMMENSE_TRIUMPH=100%' : 'MODERATE_SUCCESS=60%') +
        '\nAttacker losses: - ' + units + '=' + quoted('[10 - 50] (avg:30 worth $18,000)') +
        '\nDefender losses: - ' + units + '=' + quoted('[60 - 200] (avg:130 worth $78,000)') +
        (easy ? '' : '\n\nPYRRHIC_VICTORY=40%\nAttacker losses: - ' + units + '=' + quoted('[45 - 110] (avg:77 worth $46,200)') + '\nDefender losses: - ' + units + '=' + quoted('[20 - 80] (avg:50 worth $30,000)')), success: true }];
}

// UtilityCommands.InfraCost -> PW.City.Infra.calculateInfra. No game action is
// performed. Whole infrastructure arguments buy in blocks of 100 from the
// target down, with the source's cent rounding and policy/project discounts.
function infraCost(args: Args): object[] {
    assertArgs(args, 'currentInfra','maxInfra','urbanization','center_for_civil_engineering',
        'advanced_engineering_corps','government_support_agency','cities');
    const intArg = (key: string, defaultValue?: number) => {
        const raw = scalar(args,key);
        const value = raw == null ? defaultValue : /^-?\d+$/.test(raw) ? Number(raw) : undefined;
        if (value == null || !Number.isSafeInteger(value)) throw new Error('Lab fixture: ' + key + ' expects an integer');
        return value;
    };
    const from = intArg('currentInfra'), to = intArg('maxInfra'), cities = intArg('cities',1);
    if (from < 0 || from > 40000 || to < 0 || to > 40000) throw new Error('Lab fixture: infrastructure outside 0–40000');
    if (to > from && to > 20000) throw new Error('Infra cannot exceed 10,000 (' + to + ')');
    let cost = (from-to)*-150;
    if (to > from) {
        let cents = 0;
        for (let upper = to*100; upper >= from*100; upper -= 10000) {
            const amount = Math.min(10000, upper-from*100);
            const rate = Math.round(100 * (300 + Math.pow(Math.max((upper-amount)*.01-10,20),2.2)/710));
            cents += rate*amount;
        }
        cost = Math.floor((cents+50)/100)*.01;
    }
    const urbanization = bool(args,'urbanization'), government = bool(args,'government_support_agency');
    const civil = bool(args,'center_for_civil_engineering'), advanced = bool(args,'advanced_engineering_corps');
    let discount = 1;
    if (urbanization) {
        discount -= .05;
        if (government) discount -= .025;
    }
    if (civil) discount -= .05;
    if (advanced) discount -= .05;
    const total = cost*discount*cities;
    // MathMan.format uses no decimals for exact integers, otherwise two.
    return [{ content: '$'+ total.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(total)?0:2,maximumFractionDigits:2}), success:true }];
}

// Source-shaped single-member deposit fixture: stocks are synthetic and distinct
// from ledger balances. Only exact amounts and scaled configured warchest are
// implemented here. API mode models a missing key, never a physical transfer.
function selfDeposit(state: LabState, args: Args): object[] {
    assertArgs(args, "nations", "amount", "keepWarchestFactor", "useApi", "force");
    const nation = self(state);
    if (state.guild !== guilds[0].id || scalar(args, "nations") !== "nation:" + nation.id) {
        return [{ content: "No permission for this nation in this guild", success: false }];
    }
    const fmtBank = (vector: Record<string, number>) => "{" + Object.entries(vector).filter(([, n]) => n !== 0).map(([key, n]) => key + "=" + fmt(n)).join(", ") + "}";
    const stock: Record<string, number> = { MONEY: 600000, FOOD: 120, STEEL: 2000 };
    const reserve: Record<string, number> = { MONEY: 200000, FOOD: 100, STEEL: 1500 };
    const amount = scalar(args, "amount");
    const warchest = scalar(args, "keepWarchestFactor");
    const requested: Record<string, number> = {};
    if (amount && !warchest) {
        for (const pair of amount.replace(/^\{|\}$/g, "").split(",")) {
            const [key, raw] = pair.split("=");
            const n = Number(raw);
            if (!resourceTypes.includes(key as typeof resourceTypes[number]) || key === "CREDITS" || !Number.isFinite(n) || n < 0) throw new Error("Lab fixture: invalid deposit amount");
            requested[key] = n;
        }
    } else if (warchest && !amount) {
        const factor = Number(warchest);
        if (!Number.isFinite(factor) || factor <= 0) throw new Error("Lab fixture: invalid warchest multiplier");
        for (const [key, quantity] of Object.entries(stock)) {
            const retained = (reserve[key] ?? 0) * factor;
            if (!Number.isFinite(retained)) throw new Error("Lab fixture: warchest reserve overflow");
            requested[key] = Math.max(0, quantity - retained);
        }
    } else {
        throw new Error("Lab fixture: only exact deposit and configured warchest are seeded");
    }
    const deposited = Object.fromEntries(Object.entries(requested).map(([key, amount]) => [key, Math.min(amount, stock[key] ?? 0)]).filter(([, n]) => Number(n) > 0)) as Record<string, number>;
    if (!Object.keys(deposited).length) return [{ content: "Nothing to deposit", success: true }];
    const remaining = Object.fromEntries(Object.entries(stock).map(([key, quantity]) => [key, quantity - (deposited[key] ?? 0)]));
    const api = bool(args, "useApi"), force = bool(args, "force");
    if (!force) {
        const body = (api ? quoted("useApi") + ": True (Will attempt to deposit via api)\n" : "") +
            "\n**Total:** " + quoted(fmtBank(deposited)) + "\n\n**Remaining:** " + quoted(fmtBank(remaining));
        return [{content: "Please wait..."}, embed("Deposit for " + nation.nation, body, [
            button("Confirm", "bank deposit", { ...args, force: "true" } as Record<string, string>, ""), { label: "Cancel", cmd: "" },
        ])];
    }
    const url = allianceUrl(nation.alliance_id) + "&display=bank" + Object.entries(deposited).map(([key, n]) => "&d_" + key.toLowerCase() + "=" + n).join("");
    return [{ success: true, content: "**Excess resources can be deposited in the alliance bank.**\n" +
        "Use the pre-filled link below to deposit the recommended amount:\n" +
        "__**# " + nation.nation + "**__:\n- **nation**: <" + nationUrl(nation) + ">\n" +
        "- **deposit amount**: " + quoted(fmtBank(deposited)) + "\n- **deposit url**: <" + url + ">" +
        (api ? "\n- **api**: No `API_KEY` set. See /credentials addApiKey" : "") }];
}


 // IACommands.hasNotBoughtSpies: bounded representative spy-purchase history,
 // not an implementation of game history. Alder's stale buy is also the
 // member MY_AUDITS fixture; Northglass is already at cap.
function spyPurchaseAudit(state: LabState, args: Args): object[] {
    assertArgs(args, 'nations');
    if (state.profile !== 'officer' || state.guild !== guilds[0].id) {
        return [{ content: 'No permission: Requires INTERNAL_AFFAIRS in this guild', success: false }];
    }
    const input = scalar(args, 'nations');
    if (!input || !input.split(',').every(value => /^nation:\d+$/.test(value))) {
        throw new Error('Lab fixture: expected exact qualified nation IDs');
    }
    const selected = [...new Set(input.split(','))].map(findNation);
    const invalid = selected.find(n => n.alliance_id !== guilds[0].alliance || n.position < 1);
    if (invalid) return [{ content: 'Nation is not a member: ' + nationLink(invalid) + '(see `#position>1,<args>`\nThis guild is registered to alliances: ( ' + guilds[0].alliance + ' )', success: true }];
    const lacking = selected.filter(n => {
        if (n.spies >= unitCaps(n).spy_cap) return false;
        if (n.id === 92001) return true;
        throw new Error('Lab fixture: unseeded spy-purchase history for ' + n.id);
    });
    if (!lacking.length) return [{ content: 'No results found', success: true }];
    const ids = lacking.map(n => n.id).join(',');
    const mentions = lacking.map(profileFor).filter(Boolean).map(p => '<@' + p!.id + '>').join('');
    return [{ content: '**Nations lacking spies**\nIDs: ( ' + ids + ' )\nUser Mentions: ' + quoted(mentions) +
        lacking.map(n => '\n' + n.nation + ': ' + n.spies + '/' + unitCaps(n).spy_cap).join(''), success: true }];
}


// Representative corrected /audit run delivery for a single selected finding.
// All external effects are modeled as returned command frames, not performed.
function selectedAuditDelivery(state: LabState, args: Args): object[] {
    assertArgs(args, 'nationList', 'audits', 'pingUser', 'mailResults', 'postInInterviewChannels', 'skipUpdate');
    if (process.env.LAB_AUDIT_SCENARIO || state.profile !== 'officer' || state.guild !== guilds[0].id) {
        throw new Error('Lab: audit delivery must not run without the corrected report and permission');
    }
    if (scalar(args,'nationList') !== 'nation:92001' || scalar(args,'audits') !== 'BUY_SPIES')
        throw new Error('Lab: audit delivery must rerun exactly the selected BUY_SPIES finding for Alder Reach');
    const mention = bool(args,'pingUser'), mail = bool(args,'mailResults'), interview = bool(args,'postInInterviewChannels');
    if (!mention && !mail && !interview) throw new Error('Lab: choose a delivery option');
    return [{ content: 'Please wait...' }, { content: '**Alder Reach** failed 1 checks:' +
        (mention ? '<@'+profiles.member.id+'>' : '') +
        '\n**BUY_SPIES:** You have 20 spies. Spies can perform various operations, (like destroying planes), and can do so daily, without using a war slot, or bringing you out of beige. You should always purchase max spies every day\n' +
        (mail ? '\nAlder Reach/92001: SUCCESS null' : '') + (interview ? '\nPosted to <#900000000000000812>' : '') }];
}

 // Self escrow check and claim, for the bank walkthrough. Held resources are
 // separate from ledger deposits. This fixture models only the held-vector
 // outcome, not a game stockpile or a real settlement.
const claimedEscrow = new WeakSet<LabState>();
function selfEscrow(state: LabState, name: string, args: Args): object[] {
    const nation = self(state);
    const own = "nation:" + nation.id;
    const hasHold = state.profile === "member" && !claimedEscrow.has(state);
    if (state.guild !== guilds[0].id) return [{ content: "No permission for this guild", success: false }];
    if (name === "deposits check") {
        assertArgs(args, "nationOrAllianceOrGuild", "showCategories");
        if (scalar(args, "nationOrAllianceOrGuild") !== own || !bool(args, "showCategories")) throw new Error("Lab fixture: expected scoped itemized deposit check");
        const body = "**`#DEPOSIT`** worth $12,850,000\n" + tick.repeat(3) + "{MONEY=12,850,000}" + tick.repeat(3) + "\n" +
            (hasHold ? "**[/escrow withdraw](https://locutus.link/command/escrow/withdraw):** worth: $75,000 expires: " + timestamp(Date.now() + 86400000) + "\n" +
                tick.repeat(3) + "{MONEY=75,000, FOOD=20}" + tick.repeat(3) + " " : "");
        return [embed("Deposits for: Nation:" + nation.nation, body, hasHold ? [modal("withdraw escrow", "escrow withdraw", {receiver: own}, ["amount"])] : [])];
    }
    assertArgs(args, "receiver", "amount", "force");
    if (scalar(args, "receiver") !== own || scalar(args, "amount") !== "{money=75000,food=20}") throw new Error("Lab fixture: unexpected escrow scope or amount");
    if (!hasHold) return [{content: "No escrowed resources found for " + nation.nation}];
    if (!bool(args, "force")) return [embed("Send escrowed to " + nation.nation, "**To**: " + nationLink(nation) + "\n**Amount**: " + quoted("{MONEY=75,000, FOOD=20}"), [
        button("Confirm", "escrow withdraw", { ...args, force: "true" } as Record<string, string>, ""), {label: "Cancel", cmd: ""}])];
    claimedEscrow.add(state);
    return [embed("Escrow SUCCESS", "Successfully transferred funds to " + nation.nation)];
}


// Staff hold correction is a per-session, per-nation escrow vector. It never
// changes the deposit ledger or performs a payment.
const staffHolds = new WeakMap<LabState, Map<number, {amount: Record<string, number>; expiry: number}>>();
function staffEscrow(state: LabState, name: string, args: Args): object[] {
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{content: "No permission for this account", success: false}];
    const target = findNation(scalar(args, name === "deposits check" ? "nationOrAllianceOrGuild" : "nations"));
    let holds = staffHolds.get(state);
    if (!holds) {
        holds = new Map([[profiles.member.nation, {amount: {MONEY: 75000, FOOD: 20}, expiry: Date.now() + 86400000}]]);
        staffHolds.set(state, holds);
    }
    const prior = holds.get(target.id);
    const map = (amount: Record<string, number>) => "{" + Object.entries(amount).filter(([,value]) => value !== 0).map(([key,value]) => key + "=" + fmt(value)).join(", ") + "}";
    const worth = (amount: Record<string, number>) => fmt(Object.entries(amount).reduce((total, [key, value]) => total + value * (key === "MONEY" ? 1 : 100), 0));
    if (name === "deposits check") {
        assertArgs(args, "nationOrAllianceOrGuild", "showCategories");
        const body = "**`#DEPOSIT`** worth $12,850,000\n" + tick.repeat(3) + "{MONEY=12,850,000}" + tick.repeat(3) + "\n" +
            (prior && Object.values(prior.amount).some(Boolean) ? "**[/escrow withdraw](https://locutus.link/command/escrow/withdraw):** worth: $" + worth(prior.amount) +
                (prior.expiry ? " expires: " + timestamp(prior.expiry) : "") + "\n" + tick.repeat(3) + map(prior.amount) + tick.repeat(3) + " " : "");
        return [embed("Deposits for: Nation:" + target.nation, body)];
    }
    assertArgs(args, "nations", "amountBase", "expireAfter", "force");
    if (scalar(args, "nations") !== "nation:" + target.id) throw new Error("Lab fixture: expected exact nation");
    const amount: Record<string, number> = {};
    for (const pair of (scalar(args, "amountBase") ?? "").replace(/^\{|\}$/g, "").split(",")) {
        const match = /^\s*([A-Za-z]+)\s*=\s*(\d+(?:\.\d+)?)\s*$/.exec(pair);
        if (!match) throw new Error("Lab fixture: expected exact amounts");
        amount[match[1].toUpperCase()] = Number(match[2]);
    }
    const duration = scalar(args, "expireAfter");
    const seconds = duration && /^(\d+)([dhms])$/.exec(duration);
    const canonical = duration && /^timediff:(\d+)$/.exec(duration);
    const expiry = seconds ? Date.now() + Number(seconds[1]) * ({d:86400000,h:3600000,m:60000,s:1000}[seconds[2]] ?? 0) : canonical ? Date.now() + Number(canonical[1]) : prior?.expiry ?? 0;
    const add = name === "escrow add";
    if (!bool(args, "force")) return [embed((add ? "Add to Escrow to " : "Set escrow for ") + "nation:" + target.id,
        nationLink(target) + " | " + allianceLink(target.alliance_id, target.alliance) + "\n`NOT BLOCKADED`\n\nTotal " +
        (add ? "adding to Escrow" : "setting Escrow to ") + ":\n" + quoted(map(amount)) + " worth: ~$" + worth(amount) + "\n\n" +
        (duration ? "Setting the expiry for all escrowed to " + timestamp(expiry) : "Expiry: unchanged") + "\n",
        [button("Confirm", name, {...args, force:"true"} as Record<string,string>, ""), {label:"Cancel",cmd:""}])];
    const next = add ? {...prior?.amount} : {};
    for (const [key, value] of Object.entries(amount)) next[key] = (next[key] ?? 0) + value;
    const sameAmount = [...new Set([...Object.keys(prior?.amount ?? {}),...Object.keys(next)])].every(key => (prior?.amount[key] ?? 0) === (next[key] ?? 0));
    const empty = !Object.values(next).some(Boolean);
    if (sameAmount && (expiry === (prior?.expiry ?? 0) || empty)) return [{content: "No changes for " + target.nation}];
    if (empty) holds.delete(target.id);
    else holds.set(target.id, {amount: sameAmount ? prior!.amount : next, expiry});
    if (sameAmount) return [{content: target.nation + ": Expiry updated to " + timestamp(expiry)}];
    return [{content: target.nation + ": " + quoted(map(amount)) + " worth: ~$" + worth(amount) + " added to escrow. New escrowed: " + quoted(map(next))}];
}

// Representative BankCommands.transfer / OffshoreInstance confirmation and
// result for one explicit member-deposit debit. No live bank or stockpile.
function memberTransfer(state: LabState, args: Args): object[] {
    assertArgs(args, "receiver", "transfer", "bank_note", "nation_account", "offshore_account", "force");
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{ content: "No permission for this account", success: false }];
    const target = findNation(scalar(args, "receiver"));
    const offshoreAccount = scalar(args, "offshore_account");
    if (offshoreAccount && offshoreAccount !== `aa:${guilds[0].alliance}`) throw new Error("Lab fixture: offshore account not available");
    const account = findNation(scalar(args, "nation_account"));
    if (target.id !== profiles.member.nation || account.id !== target.id || !/^#?deposit$/i.test(scalar(args, "bank_note") ?? "")) {
        throw new Error("Lab fixture: only explicit Alder Reach deposit transfers are seeded");
    }
    const vector = resourceTypes.map(() => 0);
    for (const pair of (scalar(args, "transfer") ?? "").replace(/^\{|\}$/g, "").split(",")) {
        const [key, raw] = pair.split("=");
        const index = resourceTypes.indexOf(key.trim().toUpperCase() as typeof resourceTypes[number]);
        const quantity = Number(raw);
        if (index < 0 || index === 1 || !Number.isFinite(quantity) || quantity <= 0) throw new Error("Lab fixture: invalid transfer resources");
        vector[index] = quantity;
    }
    const amount = fmtResources(Object.fromEntries(resourceTypes.map((key, index) => [key, vector[index]])));
    const details = "**Receiver:** " + nationLink(target) + "\n**Amount:** " + quoted(amount) +
        "\n**Note:** #deposit\n**Banker:** " + nationLink(self(state)) + "\n**Nation Account:** " + nationLink(account) +
        "\n**Alliance Account:** " + allianceLink(guilds[0].alliance, guilds[0].allianceName);
    if (!bool(args, "force")) return [embed("Confirm transfer", details, [
        button("Confirm", "transfer resources", { ...args, force: "true" } as Record<string, string>, ""), { label: "Cancel", cmd: "" },
    ])];
    const insufficient = vector.some((value, index) => value > balance(state, account).total[index]);
    if (!insufficient) state.withdrawals.push({ id: 98000 + state.withdrawals.length, nation: account.id, amount: vector, time: Date.now() });
    return [embed("Transfer Result", "**Status:** " + (insufficient ? "INSUFFICIENT_FUNDS" : "SUCCESS") +
        "\n**To:** " + nationLink(target) + "\n**Amount:** " + quoted(amount) + "\n**Note:** #deposit\n**Response:** " +
        (insufficient ? "Your deposits are insufficient for this transfer." : "Successfully transferred funds."))];
}

// Synthetic ledger adjustments and collection instructions exercise the same
// command confirmation without any game/bank network action.
function correctDeposits(state: LabState, args: Args): object[] {
    assertArgs(args, "accounts", "amount", "note", "force");
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{ content: "Missing ECON role", success: false }];
    const ids = scalar(args, "accounts");
    const accounts = (ids ?? "").split(",").map(id => findNation(id));
    if (!ids || accounts.some(n => !Object.values(profiles).some(p => p.nation === n.id))) throw new Error("Lab fixture: only seeded ledgers allowed");
    if (!/^#?deposit$/i.test(scalar(args, "note") ?? "")) throw new Error("Lab fixture: deposit note required");
    const delta = resourceTypes.map(() => 0);
    for (const pair of (scalar(args, "amount") ?? "").replace(/^\{|\}$/g, "").split(",")) {
        const [key, raw] = pair.split("=");
        const index = resourceTypes.indexOf(key.trim().toUpperCase() as typeof resourceTypes[number]);
        if (index < 0 || !Number.isFinite(Number(raw))) throw new Error("Lab fixture: invalid signed resource adjustment");
        delta[index] = Number(raw);
    }
    const description = accounts.map(n => nationLink(n) + ": " + quoted(scalar(args, "amount") ?? "") + " #deposit").join("\n");
    if (!bool(args, "force")) return [embed("Add balance to " + accounts.length + " accounts", description,
        [button("Confirm", "deposits add", { ...args, force: "true" } as Record<string, string>, ""), { label: "Cancel", cmd: "" }])];
    accounts.forEach(n => labAdjustDeposits(state, n.id, delta));
    return [{ content: "Added:\n" + description, success: true }];
}

function collectSelected(state: LabState, args: Args): object[] {
    assertArgs(args, "nations", "amount", "keepWarchestFactor", "keepTotal", "note", "mailResults", "dm", "useApi", "customMessage", "force");
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{ content: "No permission for these nations", success: false }];
    if (scalar(args, "nations") !== "nation:92001,nation:92002") throw new Error("Lab fixture: exact Alder Reach/Northglass group required");
    const requested = scalar(args, "amount");
    const reserve = scalar(args, "keepWarchestFactor") ?? scalar(args, "keepTotal");
    if (Boolean(requested) === Boolean(reserve)) throw new Error("Lab fixture: exact or reserve required");
    const collected = requested ?? "{MONEY=400000,FOOD=20,STEEL=500}";
    const entries = collected.replace(/^\{|\}$/g, "").split(",").map(s => s.split("="));
    const linkAmount = entries.map(([key, value]) => "&d_" + key.toLowerCase() + "=" + value).join("");
    const total = "{" + entries.map(([key, value]) => key + "=" + (2 * Number(value))).join(",") + "}";
    const delivery = (bool(args,"mailResults") ? "\n`mailResults`: True (Will send results via in-game mail)" : "") +
        (bool(args,"dm") ? "\n`dmResults`: True" : "") + (bool(args,"useApi") ? "\n`useApi`: True" : "");
    if (!bool(args, "force")) return [embed("Deposit for 2 nations", "**Total:** " + quoted(total) + delivery,
        [button("Confirm", "bank deposit", { ...args, force: "true" } as Record<string,string>, ""), { label:"Cancel", cmd:"" }])];
    return [{ content: [92001,92002].map(id => {
        const n = findNation(String(id));
        return "__**# " + n.nation + "**__:\n- **nation**: <" + nationUrl(n) + ">\n- **deposit amount**: " + quoted(collected) +
            "\n- **deposit url**: <" + allianceUrl(n.alliance_id) + "&display=bank" + linkAmount + ">" +
            (bool(args,"mailResults") ? "\n- **mail**: " + (id === 92001 ? "`SUCCESS`" : "Failed to send mail (`Synthetic delivery refused`)") : "") +
            (bool(args,"dm") ? "\n- **dm**: Sent dm" : "") + (bool(args,"useApi") ? "\n- **api**: No `API_KEY` set" : "");
    }).join("\n\n") }];
}

// IACommands.mail: source-shaped review and result, not an in-game mail service.
// No fixture API key or external request. Only the representative exact set is
// exercised; the second recipient's simulated failure is visible separately.
function selectedMail(state: LabState, args: Args): object[] {
    assertArgs(args, 'nations', 'subject', 'message', 'sendFromGuildAccount', 'force');
    if (state.profile !== 'officer' || state.guild !== guilds[0].id) return [{ content: 'No api key found. Please use /credentials addApiKey', success: false }];
    const ids = scalar(args, 'nations');
    const subject = scalar(args, 'subject');
    const message = scalar(args, 'message');
    if (ids !== 'nation:92001,nation:92002' || !subject || !message) {
        throw new Error('Lab fixture: only the exact checked Alder Reach/Northglass mail draft is seeded');
    }
    if (!bool(args, 'force')) return [embed('Send 2 messages to  nations',
        'subject: ' + subject + '\nbody: ' + tick.repeat(3) + message + tick.repeat(3),
        [button('Confirm', 'mail send', { ...args, force: 'true' } as Record<string, string>, ''), { label: 'Cancel', cmd: '' }])];
    return [
        { content: 'Sending to 2 (please wait)' },
        { content: 'Done sending mail:\n- {"status":"SUCCESS"}\n- Error sending mail to Northglass (92002): Synthetic delivery refused', success: true },
    ];
}

// IACommands.setRank: source-shaped failed applicant checks, explicit review,
// and two bounded synthetic outcomes. The combined-action missing key is not
// a claim that game-only bypasses a key requirement or that Discord completed.
function changePosition(state: LabState, args: Args): object[] {
    assertArgs(args, 'nation', 'position', 'doNotUpdateDiscord', 'force');
    if (state.profile !== 'officer' || state.guild !== guilds[0].id) return [{ content: 'No permission: Requires INTERNAL_AFFAIRS in this guild', success: false }];
    const id = scalar(args, 'nation');
    if (!id || !/^nation:\d+$/.test(id)) throw new Error('Lab fixture: expected exact qualified nation ID');
    const nation = labCurrentNation(state, findNation(id));
    if (nation.alliance_id !== guilds[0].alliance) return [{ content: 'This guild is not in the same alliance as ' + nation.alliance, success: true }];
    const input = scalar(args, 'position');
    const selected = labPositions(state).find(p => p.alliance === nation.alliance_id && (input === String(p.id) || input === p.alliance + ':' + p.id || input === p.name || input === p.alliance + ':' + p.name));
    if (!selected) throw new Error('Lab fixture: expected a seeded actual alliance position');
    if (nation.id === 92101 && nation.position === 2 && selected.name === 'Veteran') {
        labSetPosition(state, nation, selected.rank, selected.id);
        return [{ content: 'Set to Veteran\nSee also /self list / /self add', success: true }];
    }
    if (![92101,92103].includes(nation.id) || selected.name !== 'Member' || nation.position !== 1) throw new Error('Lab fixture: only the representative applicant and custom-member position changes are seeded');
    if (!bool(args, 'force')) {
        const checks = nation.id === 92101 ? ['Nation has not bought soldiers', 'Nation does not have 5 barracks'] : ['Nation does not have 5 barracks'];
        return [embed('Failed ' + checks.length + ' checks',
            'The following checks have failed:\n- ' + checks.join('\n- ') + '\n\nWould you like to promote anyway?',
            [button('Confirm', 'nation set rank', { ...args, force: 'true' } as Record<string, string>, ''), { label: 'Cancel', cmd: '' }])];
    }
    if (nation.id === 92103) return [{ content: 'No api key found. Please use /settings info key:API_KEY', success: true }];
    if (!bool(args, 'doNotUpdateDiscord')) throw new Error('Lab fixture: Fern Crossing successful position change is seeded as deliberate game-only');
    labSetPosition(state, nation, selected.rank, selected.id);
    return [{ content: 'Set to ' + selected.name + '\nSee also /self list / /self add', success: true }];
}

// Source-shaped direct grant -> server-generated transfer bulk review. The
// synthetic approval exists only in the isolated lab and is consumed once.
const grantReviewKeys = new WeakMap<LabState, string>();
const grantSheet = "https://docs.google.com/spreadsheets/d/fixture_checked_grant/edit#gid=12";
function checkedCityGrant(state: LabState, args: Args): object[] {
    assertArgs(args, "receivers", "amount", "upTo", "onlySendMissingFunds", "offshore_account", "use_receiver_tax_account");
    if (state.profile !== "officer" || state.guild !== guilds[0].id) return [{ content: "Missing role: ECON", success: false }];
    if (scalar(args, "receivers") !== "nation:92001,nation:92002" || !bool(args, "upTo")) throw new Error("Lab fixture: exact checked city target required");
    const target = scalar(args, "amount");
    if (target !== "20" && target !== "21") throw new Error("Lab fixture: target 20 or 21");
    const key = "54cd98c9-5920-4363-8837-3a9ff57aaf" + target;
    grantReviewKeys.set(state, key);
    const amount = target === "20" ? "1000000" : "2000000";
    const payload: Record<string, string> = { sheet: grantSheet, key, force: "true", bank_note: "#grant" };
    if (bool(args, "use_receiver_tax_account")) payload.use_receiver_tax_account = "true";
    return [{ ...embed("Transfer ~$" + amount + " to (2 nations)",
        "Total: " + quoted("{money=" + amount + "}") + "\nNote: " + quoted("#grant") + "\ntransfers: <" + grantSheet + ">\n**Warnings**: " + quoted("{GRANT_REQUIREMENT=1}"),
        [button("Confirm", "transfer bulk", payload, "")]),
        files: { "errors.csv": "Receiver\tStatus\tNote\tMessage\nNorthglass\tGRANT_REQUIREMENT\t#grant\tReview outstanding requirement" } }];
}
function checkedCityTransfer(state: LabState, args: Args): object[] {
    assertArgs(args, "sheet", "key", "force", "bank_note", "use_receiver_tax_account");
    if (state.profile !== "officer" || state.guild !== guilds[0].id || scalar(args, "sheet") !== grantSheet ||
        scalar(args, "key") !== grantReviewKeys.get(state) || !bool(args, "force") || !bool(args, "use_receiver_tax_account") ||
        scalar(args, "bank_note") !== "#grant") return [{ content: "No amount has been approved for transfer. Please try again", success: false }];
    grantReviewKeys.delete(state);
    return [
        embed("SUCCESS", "**To:** " + nationLink(findNation("92001")) + "\n**Amount:** " + quoted("{money=1000000}")),
        { content: "Summary: " + quoted("{BLOCKADE=1}") + "\nDone!\nTotal sent: " + quoted("{money=1000000}") + " worth: ~$1,000,000",
            files: { "transfer-results.csv": [92001, 92002].map((id, index) => [nationUrl(findNation(String(id))), "false",
                "{ " + resourceTypes.map((_, i) => i === 0 ? "1000000.0" : "0.0").join(",") + " }",
                index === 0 ? "SUCCESS" : "BLOCKADE", index === 0 ? '"Transferred"' : '"Receiver blockaded"' ].join("\t")).join("\n") +
                "\n" + nationUrl(findNation("92002")) + '\tfalseBLOCKADE\t"Receiver blockaded"\n' } },
    ];
}

export function command(state: LabState, name: string, args: Args): object[] {
    if (name === "grant city") return checkedCityGrant(state, args);
    if (name === "transfer bulk" && scalar(args, "sheet") === grantSheet) return checkedCityTransfer(state, args);
    const grantRequest = grantRequestsCommand(state, name, args);
    if (grantRequest !== undefined) return grantRequest;
    if (process.env.LAB_BANK_RESOLUTION === "1" && name === "bank unlocktransfers") {
        assertArgs(args, "nationOrAllianceOrGuild");
        if (state.profile !== "officer" || state.guild !== guilds[0].id || scalar(args,"nationOrAllianceOrGuild") !== "nation:" + self(state).id) {
            return [{ content: "No permission for this account", success: false }];
        }
        unlockFixtureBank(state);
        return [{ content: "Enabled transfers for https://politicsandwar.com/nation/id=" + self(state).id }];
    }
    if (process.env.LAB_BANK_RESOLUTION === "1" && name === "deposits convert") {
        assertArgs(args, "nations", "mode", "from_resources", "to_resource", "includeGrants", "depositType", "conversionFactor", "note", "sheet", "force");
        if (state.profile !== "officer" || state.guild !== guilds[0].id || scalar(args,"nations") !== "nation:" + self(state).id || scalar(args,"mode") !== "NEGATIVE" || scalar(args,"force") === "true") {
            return [{ content: "Lab fixture covers an own negative-balance check only.", success: false }];
        }
        return [{ content: "No deposits need to be adjusted (1 nations checked)" }];
    }
    const preferences = preferenceCommand(state, name, args);
    if (preferences !== undefined) return preferences;
    const access = accessCommand(state, name, args);
    if (access !== undefined) return access;
    const assignments = assignmentCommand(state, name, args);
    if (assignments !== undefined) return assignments;
    const treaties = treatyCommand(state, name, args);
    if (treaties !== undefined) return treaties;
    const interview = interviewFixture(state, name, args);
    if (interview !== undefined) return interview;
    const alerts = personalAlertFixture(state, name, args);
    if (alerts !== undefined) return alerts;
    const warRoom = warRoomFixture(state, name.replaceAll("/", " "), args);
    if (warRoom !== undefined) return warRoom;
    const economy = economyCommand(state, name, args);
    if (economy !== undefined) return economy;
    const bankAlerts = bankAlertCommand(state, name, args);
    if (bankAlerts !== undefined) return bankAlerts;
    const market = marketCommand(state, name, args);
    if (market !== undefined) return market;
    const tax = taxCommand(state, name, args);
    if (tax !== undefined) return tax;
    if (["escrow add", "escrow set"].includes(name.replaceAll("/", " ")) ||
        (name.replaceAll("/", " ") === "deposits check" && (state.profile === "officer" || scalar(args, "nationOrAllianceOrGuild") !== "nation:" + self(state).id))) return staffEscrow(state, name.replaceAll("/", " "), args);
    if (["deposits check", "escrow withdraw"].includes(name.replaceAll("/", " "))) return selfEscrow(state, name.replaceAll("/", " "), args);
    const cityBuild = cityBuildCommand(state, name, args);
    if (cityBuild !== undefined) return cityBuild;
    if (name.replaceAll('/', ' ').toLowerCase() === 'audit hasnotboughtspies') return spyPurchaseAudit(state, args);
    if (name.replaceAll('/', ' ').toLowerCase() === 'audit run') return selectedAuditDelivery(state, args);
    if (name.replaceAll('/', ' ').toLowerCase() === 'mail send') return selectedMail(state, args);
    if (name.replaceAll('/', ' ').toLowerCase() === 'nation set rank') return changePosition(state, args);
    if (name.replaceAll('/', ' ').toLowerCase() === 'deposits add') return correctDeposits(state, args);
    if (name.replaceAll('/', ' ') === 'bank deposit') return scalar(args, 'nations')?.includes(',') ? collectSelected(state, args) : selfDeposit(state, args);
    if (name.replaceAll("/", " ") === "transfer resources") return memberTransfer(state, args);
    if (name.replaceAll("/", " ") === "transfer bulk") return bulkTransfer(state, args);
    if (name.replaceAll("/", " ") === "announcement create") return publishAnnouncement(state, args);
    const setting = settingsCommand(state, name, args);
    if (setting !== undefined) return setting;
    const growth = growthCommand(name, args);
    if (growth !== undefined) return growth;
    if (name.replaceAll('/', ' ') === 'infra cost') return infraCost(args);
    if (name.replaceAll('/', ' ') === 'war counter nation') return counterFixture(state, args);
    if (name.replaceAll('/', ' ').toLowerCase() === 'stats_war warcost') return warCostFixture(state, args);
    if (name.replaceAll('/', ' ') === 'spy counter') return spyCounterFixture(state, args);
    if (name.replaceAll('/', ' ') === 'simulate casualties') return casualties(args);
    if (name !== 'me' && name !== 'who') throw new Error('Lab fixture: command /' + name + ' not implemented');
    assertArgs(args, ...(name === 'who' ? ['nationOrAlliances','list','listAlliances','listMentions','listRawUserIds','listInfo','page','sortBy'] : []));
    const { distinct, resolved } = name === 'me' ? { distinct: [self(state)], resolved: [self(state)] } : selection(args, state);
    if (!resolved.length) return [{ content: 'No nations found', success: true }];
    const sort = scalar(args,'sortBy')?.toLowerCase().replace(/^#/,'');
    if (sort) {
        if (!['score','cities','soldiers','aircraft','tanks','ships'].includes(sort)) throw new Error('Lab fixture: this sortBy expression is not implemented');
        const key = (sort === 'soldiers' ? 'soldier' : sort === 'tanks' ? 'tank' : sort === 'ships' ? 'ship' : sort) as 'score'|'cities'|'soldier'|'aircraft'|'tank'|'ship';
        resolved.sort((a,b)=>b[key]-a[key]);
    }
    const users = Object.fromEntries(resolved.flatMap(n => {
        const profile = profileFor(n);
        return profile ? [[profile.id,profile.name]] : [];
    }));
    const subject = distinct.length === 1 ? distinct[0] : resolved.length === 1 ? resolved[0] : undefined;
    let title: string;
    let primary: object;
    if (subject && asNation(subject)) {
        title = subject.nation;
        primary = embed(title,nationDescription(subject),nationActions(state,subject),users);
    } else if (subject) {
        title = subject.allianceName;
        primary = embed(title,groupDescription(resolved,subject),allianceActions(subject));
    } else {
        const singleAlliance = resolved.every(n=>n.alliance_id === resolved[0].alliance_id);
        title = '(' + resolved.length + ' nations) ' + (singleAlliance ? 'AA: ' + resolved[0].alliance : quoted('coalition'));
        primary = embed(title,groupDescription(resolved),[{ label:'List', cmd: JSON.stringify({ nationOrAlliances:args.nationOrAlliances, sortBy:args.sortBy, list:'True', listMentions:'True', '':'who' }) }]);
    }
    const frames = [primary];
    if (name === 'me') return frames;
    const list = bool(args,'list'), listMentions = bool(args,'listMentions'), listRaw = bool(args,'listRawUserIds');
    const listAlliances = bool(args,'listAlliances'), listInfo = bool(args,'listInfo');
    const page = Number(scalar(args,'page') ?? 0);
    if (!Number.isInteger(page) || page < 0) throw new Error('Lab fixture: invalid page');
    if (list || listMentions || listRaw || listAlliances) {
        const entries = listAlliances
            ? guilds.filter(g => resolved.some(n => n.alliance_id === g.alliance)).map(g => allianceLink(g.alliance,g.allianceName))
            : resolved.map(n => {
                const profile = profileFor(n);
                return (list ? nationLink(n) : '') + (listMentions && profile ? ' <@' + profile.id + '>' : '') + (listRaw && profile ? ' ' + quoted('<@' + profile.id + '>') : '');
            });
        if (entries.length) frames.push(pageEmbed(title + '(' + (page + 1) + '/' + Math.ceil(resolved.length / 15) + ')',args,page,15,entries,users));
    }
    if (listInfo) {
        const entries = resolved.map(n => nationLink(n) + ' | ' + nationLink(n) + '\n' + code(' ' + n.cities + ' 🏙 | ' + fmt(n.avg_infra) + ' 🏗 | ' + n.soldier + ' 💂 | ' + n.tank + ' ⚙ | ' + n.aircraft + ' ✈ | ' + n.ship + ' ⛵ | ' + n.off + ' 🗡 | ' + n.def + ' 🛡 | ' + n.spies + ' 🔎 |'));
        frames.push(pageEmbed('Nations',args,page,5,entries,users));
    }
    return frames;
}
