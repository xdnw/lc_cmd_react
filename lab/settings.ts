import type { Args, LabState } from './fixtures';
import type { WebOptions } from '../src/lib/apitypes';
import { guilds } from './nations';
import { COMMANDS } from '../src/lib/commands';

// The catalog mirrors actual GuildKey category/subgroup assignments and generated command
// metadata. Only the explicitly exercised settings below emulate mutations; no game mail,
// Discord writes, credential validation or scheduling occur in the lab. Each isolated session
// owns its edits; the officer has ADMIN in Copper Coast and the member does not.
const alliances = [...guilds.map(g => ({ id: g.alliance, name: g.allianceName })), { id: 91003, name: 'Silver Meridian' }];
const homeGuild = guilds[0].id;
const channel = (id: string, name: string, botCanTalk: boolean) => ({
    id, name, botCanTalk, mention: '<#' + id + '>', jumpUrl: 'https://discord.com/channels/' + homeGuild + '/' + id,
});
const channels = [
    channel('900000000000000301', 'war-alerts', true),
    channel('900000000000000302', 'military-chat', true),
    channel('900000000000000303', 'officer-private', false),
    channel('900000000000000304', 'recruitment-log', true),
    channel('900000000000000305', 'bank-log', true),
];
const stale = '<#900000000000000399>';
interface GuildSettings { alliances: number[]; defense: string | null; values: Record<string, string> }
const editableRecruitment = new Set(['RECRUIT_MESSAGE_SUBJECT', 'RECRUIT_MESSAGE_CONTENT', 'RECRUIT_MESSAGE_OUTPUT', 'MAIL_NEW_APPLICANTS', 'MAIL_NEW_APPLICANTS_SUBJECT', 'MAIL_NEW_APPLICANTS_TEXT']);
const editableTax = new Set(['REQUIRED_TAX_BRACKET', 'REQUIRED_INTERNAL_TAXRATE', 'TAX_BASE']);
const initialValues = {
    // Deliberately not an API key: it exists only to exercise configured prerequisites.
    API_KEY: 'LAB_NOT_A_CREDENTIAL',
    RECRUIT_MESSAGE_SUBJECT: 'Welcome to Orbis',
    RECRUIT_MESSAGE_CONTENT: '<p>Copper Coast helps new nations grow. Join our Discord to meet the alliance.</p>',
    OFFENSIVE_WAR_CHANNEL: '<#900000000000000302>',
    SHOW_ALLY_OFFENSIVE_WARS: 'false',
    MEMBER_CAN_WITHDRAW: 'true',
    DISPLAY_CONDENSED_DEPOSITS: 'true',
    DEPOSIT_ALERT_CHANNEL: '<#900000000000000305>',
    REQUIRED_MMR: '*:5050',
    REQUIRED_TAX_BRACKET: '#cities>=18:97002\n#cities>=15:97001\n#cities<15:97003',
    REQUIRED_INTERNAL_TAXRATE: '#cities>=18:5/8\n#cities>=15:10/10\n#cities<15:2/3',
    TAX_BASE: '6/9',
    DO_NOT_RAID_TOP_X: '50',
    ENABLE_WAR_ROOMS: 'false',
    AUTONICK: 'FALSE',
    WARCHEST_PER_CITY: '{money=500000,gasoline=100,munitions=100}',
};
const guildSettings = new WeakMap<LabState, Map<string, GuildSettings>>();
function current(state: LabState): GuildSettings {
    if (!state.guild) throw new Error('No guild set in command locals.');
    let byGuild = guildSettings.get(state);
    if (!byGuild) { byGuild = new Map(); guildSettings.set(state, byGuild); }
    let settings = byGuild.get(state.guild);
    if (!settings) {
        const guild = guilds.find(g => g.id === state.guild);
        if (!guild) throw new Error('Unknown lab guild');
        settings = { alliances: [guild.alliance], defense: state.guild === homeGuild ? stale : null, values: state.guild === homeGuild ? { ...initialValues } : {} };
        byGuild.set(state.guild, settings);
    }
    return settings;
}

// Shared policy state for the settings editor, required-rate report and rule execution.
export function labTaxSetting(state: LabState, key: 'REQUIRED_TAX_BRACKET' | 'REQUIRED_INTERNAL_TAXRATE' | 'TAX_BASE'): string | null {
    return valueFor(current(state), key);
}
export function parseLabTaxRate(value: string): [number, number] {
    const match = /^(-?\d+)\/(-?\d+)$/.exec(value.trim());
    if (!match) throw new Error('Invalid taxrate: ' + value);
    const pair: [number, number] = [Number(match[1]), Number(match[2])];
    if (pair.some(rate => !Number.isInteger(rate) || rate < -1 || rate > 100)) throw new Error('Invalid taxrate: ' + value);
    return pair;
}
export function parseLabTaxRules(value: string, key: 'REQUIRED_TAX_BRACKET' | 'REQUIRED_INTERNAL_TAXRATE'): { filter: string; target: string }[] {
    const rules = value.trim().split(/\r?\n/).filter(line => line.trim()).map(line => {
        const [filter, target, ...extra] = line.split(':').map(part => part.trim());
        if (!filter || !target || extra.length) throw new Error('Expected format: filter:target');
        // Bounded fixture, not a general parser: only the seeded city comparisons and catch-all.
        if (filter !== '*' && !/^#cities(?:>=|<=|>|<|=)\d+$/.test(filter)) throw new Error('Lab fixture: only city-count rules and * are seeded');
        if (key === 'REQUIRED_INTERNAL_TAXRATE') parseLabTaxRate(target);
        else if (!/^9700[1-6]$/.test(target)) throw new Error('Lab fixture: unknown bracket ' + target);
        return { filter, target };
    });
    if (!rules.length) throw new Error('Provide a rule');
    if (new Set(rules.map(rule => rule.filter)).size !== rules.length) throw new Error('Lab fixture: duplicate filter');
    return rules;
}
export function labRegisteredAlliances(state: LabState): number[] {
    return state.guild ? [...current(state).alliances] : [];
}
export function labAllianceName(id: number): string {
    return alliances.find(a => a.id === id)?.name ?? String(id);
}
export function settingsAllianceOptions(): WebOptions {
    return { size: alliances.length, key_numeric: alliances.map(a => a.id), text: alliances.map(a => a.name) };
}
export function settingsChannelOptions(state: LabState): WebOptions {
    const rows = state.guild === homeGuild ? channels : [];
    return { size: rows.length, key_string: rows.map(c => c.id), text: rows.map(c => '#' + c.name) };
}

function scalar(args: Args, key: string): string | undefined {
    const value = args[key];
    if (Array.isArray(value)) throw new Error('Lab fixture: ' + key + ' must be a single value');
    return value;
}
function canAdmin(state: LabState): boolean {
    return state.guild === homeGuild && state.profile === 'officer';
}

type Descriptor = { type: string; category: string; subgroup: string; help: string; channel: boolean };
type GeneratedSettingCommand = { desc?: string; arguments?: Record<string, { type: string }> };

// Source: Locutus db/guild/GuildKey.java. The enum order and full key population
// come from generated metadata, while the setting families preserve the actual
// subgroup assignments (not inferred from the setting name).
const catalogGroups = [
    ['DEFAULT', 'NONE', 'ALLIANCE_ID API_KEY DELEGATE_SERVER HIDE_LEGACY_NOTICE'],
    ['WAR_ALERTS', 'NONE', 'ESPIONAGE_ALERT_CHANNEL WAR_PEACE_ALERTS UNBLOCKADE_REQUESTS BLOCKADED_ALERTS UNBLOCKADED_ALERTS LOST_WAR_CHANNEL WON_WAR_CHANNEL ENEMY_MMR_CHANGE_ALERTS MENTION_MILCOM_COUNTERS'],
    ['TAX', 'TAX_SELF_ASSIGN', 'MEMBER_CAN_SET_BRACKET ALLOWED_TAX_BRACKETS'],
    ['BANK_OFFSHORE', 'NONE', 'MEMBER_CAN_OFFSHORE OFFSHORE_KEEP_AMOUNT PUBLIC_OFFSHORING ROUTE_ALLIANCE_BANK DEFAULT_OFFSHORE_ACCOUNT'],
    ['RECRUIT', 'NATION_CREATION', 'RECRUIT_MESSAGE_SUBJECT RECRUIT_MESSAGE_CONTENT RECRUIT_MESSAGE_OUTPUT RECRUIT_MESSAGE_DELAY'],
    ['TAX', 'TAX_AUTO_ASSIGN', 'REQUIRED_INTERNAL_TAXRATE REQUIRED_TAX_BRACKET'],
    ['AUDIT', 'MANUAL_AUDITS', 'WARCHEST_PER_CITY REQUIRED_MMR'],
    ['FOREIGN_AFFAIRS', 'NONE', 'EMBASSY_CATEGORY DO_NOT_RAID_TOP_X FA_SERVER TREATY_ALERTS ALLIANCE_CREATE_ALERTS'],
    ['SELF_ROLE', 'NONE', 'ASSIGNABLE_ROLES'],
    ['WAR_ALERTS', 'DEFENSIVE_WARS', 'DEFENSE_WAR_CHANNEL SHOW_ALLY_DEFENSIVE_WARS MENTION_MILCOM_FILTER WAR_ALERT_FOR_OFFSHORES HIDE_APPLICANT_WARS'],
    ['WAR_ALERTS', 'OFFENSIVE_WARS', 'OFFENSIVE_WAR_CHANNEL SHOW_ALLY_OFFENSIVE_WARS'],
    ['BANK_ACCESS', 'MEMBER_WITHDRAWAL', 'MEMBER_CAN_WITHDRAW NON_AA_MEMBERS_CAN_BANK NO_DISCORD_CAN_BANK MEMBER_CAN_WITHDRAW_WARTIME MEMBER_CAN_WITHDRAW_IGNORES_GRANTS'],
    ['BANK_INFO', 'DEPOSIT_DISPLAY', 'DISPLAY_ITEMIZED_DEPOSITS DISPLAY_CONDENSED_DEPOSITS'],
    ['BANK_INFO', 'NONE', 'DEPOSIT_ALERT_CHANNEL WITHDRAW_ALERT_CHANNEL ADDBALANCE_ALERT_CHANNEL LARGE_TRANSFERS_CHANNEL'],
    ['ORBIS_ALERTS', 'NONE', 'REROLL_ALERT_CHANNEL REPORT_ALERT_CHANNEL DELETION_ALERT_CHANNEL BAN_ALERT_CHANNEL ORBIS_LEADER_CHANGE_ALERT ORBIS_OFFICER_LEAVE_ALERTS ORBIS_OFFICER_MMR_CHANGE_ALERTS ESCALATION_ALERTS ACTIVITY_ALERTS VM_ALERT_CHANNEL'],
    ['AUTO_ROLE', 'NONE', 'AUTONICK AUTOROLE_MEMBER_APPS CONDITIONAL_ROLES'],
    ['AUTO_ROLE', 'ALLIANCE_ROLE', 'AUTOROLE_ALLIANCES AUTOROLE_ALLIANCE_RANK AUTOROLE_TOP_X'],
    ['AUTO_ROLE', 'ROLE_SERVER_SYNC', 'AUTOROLE_ALLY_GOV AUTOROLE_ALLY_ROLES'],
    ['WAR_ROOM', 'NONE', 'ENABLE_WAR_ROOMS WAR_SERVER WAR_ROOM_FILTER WAR_ROOM_LOG'],
    ['BANK_CONVERSION', 'NONE', 'RESOURCE_CONVERSION FORCE_RSS_CONVERSION ALLOW_NEGATIVE_RESOURCES RSS_CONVERSION_RATES'],
    ['TRADE', 'NONE', 'TRADE_ALERT_CHANNEL'],
    ['BEIGE_ALERTS', 'NONE', 'BEIGE_ALERT_CHANNEL ENEMY_BEIGED_ALERT ENEMY_ALERT_CHANNEL_MODE'],
    ['BEIGE_ALERTS', 'BEIGE_VIOLATIONS', 'ENEMY_BEIGED_ALERT_VIOLATIONS ALLOWED_BEIGE_REASONS BEIGE_VIOLATION_MAIL'],
    ['BEIGE_ALERTS', 'ENEMY_ALERT', 'ENEMY_ALERT_CHANNEL ENEMY_ALERT_FILTER'],
    ['BOUNTY', 'NONE', 'BOUNTY_ALERT_CHANNEL TREASURE_ALERT_CHANNEL'],
    ['AUDIT', 'NONE', 'MEMBER_REBUY_INFRA_ALERT MEMBER_LEAVE_ALERT_CHANNEL MAIL_DEMOTED_MEMBERS'],
    ['RECRUIT', 'ALLIANCE_APPLICATION', 'MAIL_NEW_APPLICANTS MAIL_NEW_APPLICANTS_TEXT MAIL_NEW_APPLICANTS_SUBJECT'],
    ['INTERVIEW', 'NONE', 'INTERVIEW_INFO_SPAM INTERVIEW_PENDING_ALERTS ARCHIVE_CATEGORY INTERVIEW_CATEGORY'],
    ['BANK_ACCESS', 'NONE', 'RESOURCE_REQUEST_CHANNEL MEMBER_CAN_ESCROW'],
    ['BANK_GRANTS', 'GRANT_REQUESTS', 'GRANT_REQUEST_CHANNEL GRANT_REQUEST_TAX_ACCOUNT GRANT_REQUEST_NOTE GRANT_REQUEST_EXPIRE GRANT_REQUEST_DECAY'],
    ['ORBIS_ALERTS', 'EXODUS_ALERT', 'ORBIS_ALLIANCE_EXODUS_ALERTS ALLIANCE_EXODUS_TOP_X'],
    ['BANK_ACCESS', 'BANK_LIMITS', 'BANKER_WITHDRAW_LIMIT BANKER_WITHDRAW_LIMIT_INTERVAL'],
    ['TAX', 'NONE', 'TAX_BASE'],
    ['AUDIT', 'AUTO_AUDITS', 'MEMBER_AUDIT_ALERTS DISABLED_MEMBER_AUDITS'],
    ['REWARD', 'NONE', 'REWARD_REFERRAL REWARD_MENTOR'],
    ['BANK_GRANTS', 'NONE', 'GRANT_TEMPLATE_BLACKLIST'],
    ['ORBIS_ALERTS', 'ALLIANCE_GROUND_ALERT', 'AA_GROUND_UNIT_ALERTS AA_GROUND_TOP_X'],
    ['BANK_GRANTS', 'GRANT_TEMPLATE_LIMIT', 'GRANT_TEMPLATE_LIMITS GRANT_LIMIT_DELAY'],
    ['RECRUIT', 'NONE', 'TIMED_MESSAGES'],
] as const;
const locationByKey = new Map<string, { category: string; subgroup: string }>();
for (const [category, subgroup, keys] of catalogGroups) {
    for (const key of keys.split(' ')) locationByKey.set(key, { category, subgroup });
}
const commandByKey = new Map<string, GeneratedSettingCommand>();
for (const [family, commands] of Object.entries(COMMANDS.commands)) {
    if (!family.startsWith('settings_')) continue;
    for (const [key, command] of Object.entries(commands)) {
        commandByKey.set(key.toUpperCase(), command as GeneratedSettingCommand);
    }
}
const exceptions: Record<string, { command?: string; type?: string; help?: string }> = {
    ALLIANCE_ID: { command: 'REGISTERALLIANCE', type: 'Set<Integer>' },
    API_KEY: { command: 'REGISTERAPIKEY', type: 'List<String>' },
    NO_DISCORD_CAN_BANK: { type: 'boolean', help: 'Whether members without Discord can use the alliance bank' },
    MEMBER_CAN_WITHDRAW_IGNORES_GRANTS: { command: 'WITHDRAW_IGNORES_EXPIRE' },
    RSS_CONVERSION_RATES: { command: 'ADD_RSS_CONVERSION_RATE', type: 'Map<NationFilter,Map<ResourceType,Double>>' },
    ALLOWED_BEIGE_REASONS: { command: 'SETBEIGEREASONS' },
    RESOURCE_REQUEST_CHANNEL: { command: 'REMOVERESOURCECHANNEL', type: 'Map<Long,TextChannel>' },
    GRANT_TEMPLATE_BLACKLIST: { command: 'TOGGLEGRANTS', type: 'Set<DBNation>' },
    GRANT_TEMPLATE_LIMITS: { command: 'ADDGRANTTEMPLATELIMIT', type: 'Map<Long,Double>' },
    TIMED_MESSAGES: { command: 'ADD_TIMED_MESSAGE', type: 'List<CustomConditionMessage>' },
    DELEGATE_SERVER: { type: 'Guild' },
    REQUIRED_INTERNAL_TAXRATE: { type: 'Map<NationFilter,TaxRate>' },
    REQUIRED_TAX_BRACKET: { type: 'Map<NationFilter,TaxBracket>' },
    REQUIRED_MMR: { type: 'Map<NationFilter,MMRMatcher>' },
    ASSIGNABLE_ROLES: { type: 'Map<Role,Set<Role>>' },
    CONDITIONAL_ROLES: { type: 'Map<NationFilter,Role>' },
};
const descriptors: Record<string, Descriptor> = Object.fromEntries(
    COMMANDS.options['GuildSetting<?>'].options.map(key => {
        const location = locationByKey.get(key);
        if (!location) throw new Error('Lab catalog needs GuildKey category/subgroup for ' + key);
        const exception = exceptions[key];
        const command = commandByKey.get(exception?.command ?? key);
        const type = exception?.type ?? Object.values(command?.arguments ?? {})[0]?.type;
        if (!type) throw new Error('Lab catalog needs GuildKey web type for ' + key);
        return [key, { ...location, type, help: exception?.help ?? command?.desc ?? '', channel: type === 'TextChannel' || type === 'MessageChannel' }];
    }),
);

function valueFor(settings: GuildSettings, key: string): string | null {
    if (key === 'ALLIANCE_ID') return settings.alliances.length ? settings.alliances.join(',') : null;
    if (key === 'DEFENSE_WAR_CHANNEL') return settings.defense;
    return settings.values[key] ?? null;
}
function readableValue(key: string, value: string | null): string | null {
    if (key === 'API_KEY' && value) return 'Copper Coast officer (lab)';
    if ((key === 'RECRUIT_MESSAGE_CONTENT' || key === 'MAIL_NEW_APPLICANTS_TEXT') && value) return value.replace(/<[^>]*>/g, '');
    return value;
}

// The lab represents selected real prerequisites rather than simulating every
// dynamic GuildDB/Discord/API requirement. The actual backend is decisive.
const prerequisites: Record<string, string[]> = {
    ESPIONAGE_ALERT_CHANNEL: ['ALLIANCE_ID', 'API_KEY'],
    RECRUIT_MESSAGE_SUBJECT: ['ALLIANCE_ID', 'API_KEY'],
    RECRUIT_MESSAGE_CONTENT: ['ALLIANCE_ID', 'API_KEY', 'RECRUIT_MESSAGE_SUBJECT'],
    RECRUIT_MESSAGE_OUTPUT: ['ALLIANCE_ID', 'API_KEY', 'RECRUIT_MESSAGE_SUBJECT', 'RECRUIT_MESSAGE_CONTENT'],
    RECRUIT_MESSAGE_DELAY: ['RECRUIT_MESSAGE_OUTPUT', 'ALLIANCE_ID'],
    TIMED_MESSAGES: ['API_KEY', 'ALLIANCE_ID', 'RECRUIT_MESSAGE_OUTPUT'],
    DEFENSE_WAR_CHANNEL: ['ALLIANCE_ID'],
    SHOW_ALLY_DEFENSIVE_WARS: ['DEFENSE_WAR_CHANNEL'],
    MENTION_MILCOM_FILTER: ['DEFENSE_WAR_CHANNEL'],
    SHOW_ALLY_OFFENSIVE_WARS: ['ALLIANCE_ID', 'OFFENSIVE_WAR_CHANNEL'],
    WAR_SERVER: ['ENABLE_WAR_ROOMS', 'ALLIANCE_ID'],
    WAR_ROOM_FILTER: ['ENABLE_WAR_ROOMS'],
    WAR_ROOM_LOG: ['ENABLE_WAR_ROOMS'],
    FORCE_RSS_CONVERSION: ['RESOURCE_CONVERSION'],
    ALLOW_NEGATIVE_RESOURCES: ['RESOURCE_CONVERSION'],
    RSS_CONVERSION_RATES: ['RESOURCE_CONVERSION'],
    GRANT_REQUEST_TAX_ACCOUNT: ['GRANT_REQUEST_CHANNEL'],
    GRANT_REQUEST_NOTE: ['GRANT_REQUEST_CHANNEL'],
    GRANT_REQUEST_EXPIRE: ['GRANT_REQUEST_CHANNEL'],
    GRANT_REQUEST_DECAY: ['GRANT_REQUEST_CHANNEL'],
    BANKER_WITHDRAW_LIMIT_INTERVAL: ['BANKER_WITHDRAW_LIMIT'],
    TAX_BASE: ['ALLIANCE_ID', 'API_KEY'],
    REQUIRED_INTERNAL_TAXRATE: ['ALLIANCE_ID', 'API_KEY'],
    REQUIRED_TAX_BRACKET: ['ALLIANCE_ID', 'API_KEY'],
    MEMBER_AUDIT_ALERTS: ['ALLIANCE_ID'],
    DISABLED_MEMBER_AUDITS: ['MEMBER_AUDIT_ALERTS'],
    REWARD_REFERRAL: ['ALLIANCE_ID', 'INTERVIEW_PENDING_ALERTS'],
    REWARD_MENTOR: ['ALLIANCE_ID', 'INTERVIEW_PENDING_ALERTS'],
    MAIL_NEW_APPLICANTS: ['ALLIANCE_ID'],
    MAIL_NEW_APPLICANTS_SUBJECT: ['MAIL_NEW_APPLICANTS', 'ALLIANCE_ID'],
    MAIL_NEW_APPLICANTS_TEXT: ['MAIL_NEW_APPLICANTS', 'ALLIANCE_ID'],
};
function blockedBy(settings: GuildSettings, key: string): string | undefined {
    return prerequisites[key]?.find(required => !valueFor(settings, required));
}

const readValueColumns = new Set(['getvalue', 'getvaluestring', 'getvalueraw', 'hasvalue', 'hasinvalidvalue']);
export function settingsTable(state: LabState, type: string | undefined, selection: string | undefined, columns: (string | undefined)[]): unknown | undefined {
    if (type !== 'GuildSetting' && type !== 'TextChannelWrapper' && type !== 'TextChannel') return undefined;
    const names = columns.map(column => {
        const match = /^\{([a-z]+)(?:\([^}]*\))?\}$/i.exec(column ?? '');
        if (!match) throw new Error('Lab fixture: unsupported settings table column ' + column);
        return match[1].toLowerCase();
    });
    if (type !== 'GuildSetting') {
        const rows = state.guild === homeGuild ? channels.filter(c => selection === '*' || c.id === selection || '#' + c.name === selection) : [];
        const errors = !canAdmin(state) ? names.flatMap((name, col) => name === 'canbottalk' ? [{ row: null, col, msg: 'You do not have the required role: INTERNAL_AFFAIRS_STAFF' }] : []) : [];
        const cells = rows.map(c => names.map(name => {
            switch (name) {
                // The getid placeholder returns a Java long; mention/jump URL
                // provide exact snowflake strings independently of number decoding.
                case 'getid': return BigInt(c.id);
                case 'getname': return c.name;
                case 'getmention': return c.mention;
                case 'getjumpurl': return c.jumpUrl;
                case 'canbottalk':
                    return canAdmin(state) ? c.botCanTalk : null;
                default: throw new Error('Lab fixture: unsupported channel column ' + name);
            }
        }));
        return { cells: [columns, ...cells], errors, renderers: names.map(name => ['getname', 'getmention', 'getjumpurl'].includes(name) ? 'normal' : null) };
    }

    const settings = current(state);
    const keys = Object.keys(descriptors).filter(key => selection === '*' || selection?.split(',').includes(key));
    const errors: {row: number | null; col: number; msg: string}[] = !canAdmin(state) ? names.flatMap((name, col) => readValueColumns.has(name) ? [{ row: null, col, msg: 'You do not have the required role: ADMIN' }] : []) : [];
    const cells = keys.map((key, row) => names.map((name, col) => {
        const descriptor = descriptors[key];
        const value = valueFor(settings, key);
        if (readValueColumns.has(name) && !canAdmin(state)) return null;
        switch (name) {
            case 'name': case 'getname': return key;
            case 'getwebtype': return descriptor.type;
            case 'getcategory': return COMMANDS.options.GuildSettingCategory.options.indexOf(descriptor.category);
            case 'getsubgroup': return COMMANDS.options.GuildSettingSubgroup.options.indexOf(descriptor.subgroup);
            case 'help': return descriptor.help;
            case 'getvaluestring': return readableValue(key, value);
            case 'getvalueraw': return key === 'API_KEY' ? null : value;
            case 'getvalue': return value;
            case 'hasvalue': return value != null;
            case 'hasinvalidvalue': return key === 'DEFENSE_WAR_CHANNEL' && value === stale;
            case 'ischanneltype': return descriptor.channel;
            case 'allowed': {
                const missing = blockedBy(settings, key);
                const allowed = missing === undefined;
                if (!allowed && /throwException:\s*true/i.test(columns[col] ?? '')) {
                    errors.push({ row, col, msg: `You must first enable \`${missing}\` (see: /settings info key:${missing})` });
                    return null;
                }
                return allowed;
            }
            default: throw new Error('Lab fixture: unsupported setting column ' + name);
        }
    }));
    return { cells: [columns, ...cells], errors, renderers: names.map(name => name === 'getcategory' ? 'enum:GuildSettingCategory' : name === 'getsubgroup' ? 'enum:GuildSettingSubgroup' : ['name', 'getname', 'getwebtype', 'help', 'getvaluestring', 'getvalueraw'].includes(name) ? 'normal' : null) };
}

// Bounded, read-only check fixture for the same current channel values used by
// settingsTable and settingsCommand. Do not invent successful checks for other keys.
export function settingsValidation(state: LabState, name: string, args: Args): unknown {
    if (!canAdmin(state)) throw new Error('You do not have the required role: ADMIN');
    const keys = (scalar(args, 'settings') ?? '').split(',').filter(Boolean);
    const known = COMMANDS.options['GuildSetting<?>'].options as readonly string[];
    if (keys.some(key => key !== 'DEFENSE_WAR_CHANNEL' && key !== 'OFFENSIVE_WAR_CHANNEL')) {
        throw new Error('Lab fixture: only defensive and offensive war channels are checked');
    }
    if (name === 'settings_validation_cheapness') {
        return { is_cheap: Object.fromEntries(keys.map(key => [known.indexOf(key), true])) };
    }
    const errors = Object.fromEntries(keys.flatMap(key => {
        const value = valueFor(current(state), key);
        return value === stale ? [[known.indexOf(key), 'Stored value could not be parsed']] : [];
    }));
    return { errors };
}

export function settingsCommand(state: LabState, name: string, args: Args): object[] | undefined {
    const command = name.replaceAll('/', ' ');
    // AdminCommands.testRecruitMessage sends to the bot creator, requiring the
    // output setting even though it does not auto-send to prospects. Mock one
    // successful test and the current fixture's actual leader/heir blocker: the
    // seeded registered alliances have no nation of rank >= HEIR (4).
    if (command === 'mail recruit') {
        if (Object.keys(args).length) throw new Error('Lab fixture: test recruitment has no recipient or other arguments');
        if (!canAdmin(state)) return [{ content: 'No permission for this command.', success: false }];
        const settings = current(state);
        for (const required of ['RECRUIT_MESSAGE_OUTPUT', 'RECRUIT_MESSAGE_SUBJECT', 'RECRUIT_MESSAGE_CONTENT', 'API_KEY']) {
            if (!valueFor(settings, required)) throw new Error('Please set `' + required + '` with /settings info');
        }
        return [{ content: 'SUCCESS: See in-game to confirm message formatting\n\nMessages will not auto-send until the following is resolved:\n- `No active leader/heir (non gray) found in the alliance. Recruitment will be paused.`', success: true }];
    }
    if (command !== 'settings info' && command !== 'settings delete') return undefined;
    if (Object.keys(args).some(key => !['key', 'value'].includes(key))) throw new Error('Lab fixture: only a single selected setting is seeded');
    const key = scalar(args, 'key') ?? '';
    if (key !== 'ALLIANCE_ID' && key !== 'DEFENSE_WAR_CHANNEL' && !editableRecruitment.has(key) && !editableTax.has(key)) throw new Error('Lab fixture: only the selected settings exercise writes');
    // SettingCommands.info returns a normal command string on this denial.
    if (!canAdmin(state)) return [{ content: 'No permission for modify that key.', success: true }];
    const settings = current(state);
    const missing = blockedBy(settings, key);
    if (missing) throw new Error(`You must first enable \`${missing}\` (see: /settings info key:${missing})`);
    const value = scalar(args, 'value');
    if (command === 'settings delete' || value?.toLowerCase() === 'null') {
        if (key === 'ALLIANCE_ID') settings.alliances = [];
        else if (key === 'DEFENSE_WAR_CHANNEL') settings.defense = null;
        else delete settings.values[key];
        return [{ content: 'Deleted `' + key + '`', success: true }];
    }
    if (!value) throw new Error('Lab fixture: provide setting value');
    if (key === 'ALLIANCE_ID') {
        const ids = value.split(',').map(s => s.trim());
        if (!ids.length || ids.some(id => !/^\d+$/.test(id))) throw new Error('Invalid value for key `ALLIANCE_ID`');
        // Only Copper Coast and the synthetic unregistered Silver Meridian are
        // authorized for this fixture. No cross-guild removal is simulated.
        if (ids.some(id => !['91001', '91003'].includes(id))) throw new Error('Lab fixture: alliance is not authorized for this server');
        settings.alliances = [...new Set(ids.map(Number))];
    } else if (key === 'DEFENSE_WAR_CHANNEL' || key === 'RECRUIT_MESSAGE_OUTPUT') {
        const selected = channels.find(c => c.id === value || c.mention === value || '#' + c.name === value);
        if (!selected) throw new Error('No channel found for ' + value);
        if (!selected.botCanTalk) throw new Error('Bot does not have permission to talk in ' + selected.mention);
        if (key === 'DEFENSE_WAR_CHANNEL') settings.defense = selected.mention;
        else settings.values[key] = selected.mention;
    } else {
        if (key === 'MAIL_NEW_APPLICANTS' && !['true', 'false'].includes(value)) throw new Error('Expected a boolean');
        if (key === 'RECRUIT_MESSAGE_SUBJECT' && value.length >= 50) throw new Error('Your subject line cannot be longer than 50 characters.');
        if (key === 'TAX_BASE') settings.values[key] = parseLabTaxRate(value).join('/');
        else if (key === 'REQUIRED_TAX_BRACKET' || key === 'REQUIRED_INTERNAL_TAXRATE') {
            settings.values[key] = parseLabTaxRules(value, key).map(rule => rule.filter + ':' + rule.target).join('\n');
        } else settings.values[key] = value;
    }
    return [{ content: 'Set `' + key + '` to `' + valueFor(settings, key) + '`\nDelete with /settings delete key:' + key, success: true }];
}
