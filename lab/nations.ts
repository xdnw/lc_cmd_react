import type { WebTarget, WebMyWar, WebMyWars, WebTargets } from '../src/lib/apitypes';

// All identities and facts are invented. Relationships and numeric laws below match the
// current source contracts; raid value estimates are example results, not a raid simulator.
export const guilds = [
    { id: '900000000000000101', name: 'Copper Coast | Alliance', alliance: 91001, allianceName: 'Copper Coast' },
    { id: '900000000000000102', name: 'Harbor Council | Restricted', alliance: 91002, allianceName: 'Harbor Council' },
];
export const profiles = {
    member: { id: '900000000000000201', name: 'Mira (member)', nation: 92001, nationName: 'Alder Reach' },
    officer: { id: '900000000000000202', name: 'Rowan (econ officer)', nation: 92002, nationName: 'Northglass' },
};
export interface LabNation extends WebTarget {
    leader: string;
    projects: number;
    projectNames: string[];
    researchPoints: number;
    continent: string;
    warPolicy: string;
    domesticPolicy: string;
    founded_ms: number;
    joined_ms: number;
    projectTurns: number;
    cityTurns: number;
    buildingMMR: string;
    max_off: number;
    revenue: Record<string, number>;
    revenueWorth: number;
    raidLoot: number;
    riskAdjustedLoot: number;
}
type NationSeed = {
    id: number; name: string; leader: string; allianceId: number; cities: number; infra: number;
    hours: number; position: number; mmr: string; units: [number, number, number, number];
    loot?: number; netLoot?: number; projects?: string[]; spies?: number; beige?: number; vm?: number;
};
const DAYS = 86400000;
const now = Date.now();
const projectSet = ['CENTER_FOR_CIVIL_ENGINEERING', 'INTELLIGENCE_AGENCY', 'IRON_DOME', 'INTERNATIONAL_TRADE_CENTER'];
export const WAR_MIN = 0.75;
export const WAR_MAX = 2.50;

export function groundStrength(n: WebTarget, enemyAirControl = false) {
    // DBNation.getGroundStrength(true, enemyAc).
    return n.soldier * 1.75 + n.tank * 40 * (enemyAirControl ? .66 : 1);
}
export function unitCaps(n: LabNation) {
    // MilitaryUnit.getMaxMMRCap: all seeded projects/research leave building caps unchanged.
    return { soldier_cap: n.cities * 15000, tank_cap: n.cities * 1250, aircraft_cap: n.cities * 75,
        ship_cap: n.cities * 15, spy_cap: n.projectNames.includes('INTELLIGENCE_AGENCY') ? 60 : 50 };
}
export function remainingBuys(n: LabNation) {
    // Fixture assumes no capacity/rebuy research. Model a plausible already-purchased amount on this
    // day's reset (no lost units in that history), not invented live Locutus calculations.
    const dailyPerCity = [5000, 250, 15, 3];
    const unitFields = ['soldier', 'tank', 'aircraft', 'ship', 'spies'] as const;
    const projectBoost = n.projectNames.includes('PROPAGANDA_BUREAU') ? 1.1 : 1;
    const spyBuy = 2 + Number(n.projectNames.includes('INTELLIGENCE_AGENCY')) + Number(n.projectNames.includes('SPY_SATELLITE'));
    const limits = [...dailyPerCity.map(perCity => Math.round(perCity * n.cities * projectBoost)), spyBuy];
    return limits.map((max, i) => {
        const alreadyBought = Date.now() - n.active_ms < 5 * DAYS ? Math.floor(Math.min(max, n[unitFields[i]]) * .35) : 0;
        return max - alreadyBought;
    });
}
export function builtUnitCaps(n: LabNation) {
    const [barracks, factories, hangars, drydocks] = [...n.buildingMMR].map(Number);
    return { soldier_cap: n.cities * barracks * 3000, tank_cap: n.cities * factories * 250,
        aircraft_cap: n.cities * hangars * 15, ship_cap: n.cities * drydocks * 5, spy_cap: unitCaps(n).spy_cap };
}
function score(n: LabNation) {
    // PW.scoreBreakdown and MilitaryUnit.getScore. No research or strategic weapons
    // in this seed, but these contributions remain explicit.
    return Math.round(100 * (10 + (n.cities - 1) * 100 + n.avg_infra * n.cities / 40 + n.projects * 20 +
        n.researchPoints + n.soldier * .0004 + n.tank * .025 + n.aircraft * .3 + n.ship +
        Math.min(50, n.missile) * 5 + Math.min(50, n.nuke) * 15)) / 100;
}
function nation(s: NationSeed): LabNation {
    const alliance = guilds.find(g => g.alliance === s.allianceId);
    const projectNames = s.projects ?? [];
    const n: LabNation = {
        id: s.id, nation: s.name, leader: s.leader, alliance_id: s.allianceId, alliance: alliance?.allianceName ?? 'None',
        cities: s.cities, avg_infra: s.infra, score: 0, position: s.position,
        soldier: s.units[0] * s.cities, tank: s.units[1] * s.cities, aircraft: s.units[2] * s.cities, ship: s.units[3] * s.cities,
        missile: 0, nuke: 0, spies: s.spies ?? 12, active_ms: now - s.hours * 3600000,
        color_id: s.beige ? 1 : s.allianceId === 91001 ? 3 : s.allianceId === 91002 ? 6 : 5,
        beige_turns: s.beige ?? 0, off: 0, def: 0, expected: 0, actual: 0, strength: 0,
        projects: projectNames.length, projectNames, researchPoints: 0, continent: 'NORTH_AMERICA',
        warPolicy: s.allianceId === 91001 ? 'PIRATE' : 'FORTRESS', domesticPolicy: s.id === 92002 ? 'MANIFEST_DESTINY' : 'URBANIZATION',
        founded_ms: now - (s.cities * 35 + 30) * DAYS, joined_ms: s.allianceId ? now - (s.cities * 12 + 7) * DAYS : 0,
        projectTurns: s.id === 92001 ? 9 : 0, cityTurns: s.id === 92001 ? 24 : 0,
        buildingMMR: s.mmr, vm_turns: s.vm ?? 0, max_off: 5,
        revenue: { money: s.cities * 230000, food: -s.cities * 18, coal: 0, oil: 0, uranium: -s.cities * 2,
            lead: 0, iron: s.cities * 12, bauxite: 0, gasoline: s.cities * 8, munitions: s.cities * 5, steel: -s.cities * 3, aluminum: 0 },
        revenueWorth: s.cities * 270000, raidLoot: s.loot ?? 0, riskAdjustedLoot: s.netLoot ?? s.loot ?? 0,
    };
    n.score = score(n);
    return n;
}
export const nations = [
    nation({id:92001,name:'Alder Reach',leader:'Mira Vale',allianceId:91001,cities:15,infra:1750,hours:2,position:3,mmr:'3451',units:[6000,300,45,2],projects:projectSet,spies:20}),
    nation({id:92002,name:'Northglass',leader:'Rowan Frost',allianceId:91001,cities:20,infra:2000,hours:1,position:2,mmr:'5553',units:[12000,850,65,10],projects:[...projectSet,'MASS_IRRIGATION','PROPAGANDA_BUREAU'],spies:60}),
    nation({id:92003,name:'Meridian Vale',leader:'Sol Argent',allianceId:91001,cities:17,infra:1650,hours:6,position:3,mmr:'2251',units:[2000,40,27,1],projects:projectSet,spies:40,loot:7000000,netLoot:1800000}),
    nation({id:92004,name:'Stillwater',leader:'Reed',allianceId:0,cities:16,infra:1450,hours:240,position:5,mmr:'2210',units:[360,20,3,0],loot:6500000}),
    nation({id:92005,name:'Greypoint',leader:'Ash',allianceId:91002,cities:16,infra:1500,hours:205,position:4,mmr:'2210',units:[900,50,12,0],loot:4100000}),
    nation({id:92006,name:'Dunmere',leader:'Dune',allianceId:0,cities:19,infra:1300,hours:310,position:5,mmr:'1110',units:[450,20,6,0],loot:9800000}),
    nation({id:92007,name:'Iron Shoals',leader:'Marin',allianceId:91002,cities:18,infra:1550,hours:.5,position:3,mmr:'3452',units:[7500,400,55,5],projects:['IRON_DOME','VITAL_DEFENSE_SYSTEM','CENTER_FOR_CIVIL_ENGINEERING'],loot:3600000,netLoot:-1500000}),
    nation({id:92008,name:'Bay of Elm',leader:'Elin',allianceId:0,cities:17,infra:1450,hours:196,position:5,mmr:'2120',units:[700,20,20,0],loot:2400000}),
    nation({id:92009,name:'Slate Haven',leader:'Tern',allianceId:91002,cities:22,infra:1700,hours:210,position:3,mmr:'3321',units:[2300,100,20,1],projects:['CENTER_FOR_CIVIL_ENGINEERING','IRON_DOME'],loot:18200000}),
    nation({id:92010,name:'Hearth Key',leader:'Peregrine',allianceId:0,cities:19,infra:1400,hours:250,position:5,mmr:'2220',units:[300,30,10,0],beige:12,loot:16500000}),
    nation({id:92011,name:'Winter Quay',leader:'Snow',allianceId:0,cities:20,infra:1400,hours:500,position:5,mmr:'2210',units:[400,25,5,0],vm:24,loot:26000000}),
    nation({id:92013,name:'Bracken March',leader:'Briar',allianceId:0,cities:34,infra:1300,hours:290,position:5,mmr:'2220',units:[300,20,6,0],loot:11400000}),
    nation({id:92014,name:'Sable Bank',leader:'Sable',allianceId:91002,cities:19,infra:1600,hours:72,position:3,mmr:'2221',units:[600,70,15,1],projects:['CENTER_FOR_CIVIL_ENGINEERING','IRON_DOME'],loot:9200000,netLoot:1600000}),
    nation({id:92015,name:'Frost Rampart',leader:'Flint',allianceId:91002,cities:19,infra:2050,hours:4,position:3,mmr:'3342',units:[1300,70,38,0],loot:7600000,netLoot:1800000}),
    nation({id:92016,name:'Cinder Key',leader:'Ember',allianceId:91002,cities:18,infra:1850,hours:14,position:3,mmr:'2221',units:[900,40,12,0],beige:6,loot:8900000,netLoot:2100000}),
    nation({id:92017,name:'Locked Anchorage',leader:'Keel',allianceId:91002,cities:19,infra:2300,hours:18,position:3,mmr:'3332',units:[1800,100,25,1],loot:21100000}),
    nation({id:92018,name:'Crown Inlet',leader:'Crest',allianceId:91002,cities:17,infra:1875,hours:10,position:3,mmr:'2231',units:[2300,90,29,0],loot:4400000,netLoot:900000}),
    nation({id:92101,name:'Fern Crossing',leader:'Cedar',allianceId:91001,cities:4,infra:950,hours:3,position:1,mmr:'1100',units:[100,0,0,0]}),
    nation({id:92102,name:'Low Lantern',leader:'Wren',allianceId:91001,cities:5,infra:1100,hours:180,position:2,mmr:'1100',units:[100,0,0,0],vm:48}),
    nation({id:92103,name:'Cairn Bay',leader:'Lark',allianceId:91001,cities:3,infra:900,hours:48,position:1,mmr:'1100',units:[100,0,0,0]}),
    nation({id:92012,name:'Small Ferry',leader:'Moss',allianceId:0,cities:4,infra:1000,hours:250,position:5,mmr:'1100',units:[100,0,0,0],loot:950000}),
    // Larger audit-only roster, enabled solely in the isolated scale walkthrough.
    ...(process.env.LAB_AUDIT_SCENARIO === 'scale' ? Array.from({length: 30}, (_, i) => nation({
        id: 92500 + i, name: `Cedar ${String(i+1).padStart(2,'0')}`, leader: `Steward ${i+1}`, allianceId: 91001,
        cities: i % 11 === 0 ? 1 : 10 + i % 17, infra: 1600, hours: i % 5 === 0 ? 84 : 4, position: 2,
        mmr: i % 3 === 0 ? '5050' : i % 3 === 1 ? '3451' : '5550',
        units: [5000,120,40,0], projects: projectSet, spies: i % 4 === 0 ? 20 : 60,
        vm: i % 13 === 0 ? 24 : 0,
    })) : []),
];
type WarSeed = {
    id: number; attacker: number; defender: number; warType?: 0 | 1 | 2;
    att_res: number; def_res: number; att_map: number; def_map: number;
    airControl?: number; groundControl?: number; blockader?: number; peace?: -1 | 0 | 1;
    att_fortified?: boolean; def_fortified?: boolean;
};
export const wars: WarSeed[] = [
    { id: 93001, attacker: 92001, defender: 92004, warType: 0, att_res: 94, def_res: 52, att_map: 8, def_map: 5,
        airControl: 92001, groundControl: 92001, blockader: 92001 },
    { id: 93002, attacker: 92007, defender: 92001, warType: 2, att_res: 72, def_res: 65, att_map: 5, def_map: 9,
        airControl: 92007, groundControl: 92001, blockader: 92007, att_fortified: true },
    { id:93003, attacker:92015, defender:92003, att_res:88, def_res:62, att_map:4, def_map:5, airControl:92015 },
    { id:93004, attacker:92003, defender:92017, att_res:64, def_res:81, att_map:6, def_map:7 },
    { id:93005, attacker:92013, defender:92017, att_res:90, def_res:40, att_map:8, def_map:4 },
    { id:93006, attacker:92008, defender:92017, att_res:63, def_res:79, att_map:4, def_map:9 },
];
// Slots, duplicate-target eligibility, and the war-detail response all use the same edges.
for (const war of wars) {
    nations.find(n => n.id === war.attacker)!.off++;
    nations.find(n => n.id === war.defender)!.def++;
}
// Project-specific fields of the synthetic nation are not sent through the WebTarget DTO.
export function target(n: LabNation, expected = 0, actual = 0, strength = 0): WebTarget {
    const {id,nation,alliance_id,alliance,avg_infra,cities,soldier,tank,aircraft,ship,missile,nuke,spies,position,active_ms,color_id,beige_turns,vm_turns,off,def,score} = n;
    return {id,nation,alliance_id,alliance,avg_infra,cities,soldier,tank,aircraft,ship,missile,nuke,spies,position,active_ms,color_id,beige_turns,vm_turns,off,def,score,expected,actual,strength};
}
function warView(w: WarSeed, me: LabNation): WebMyWar {
    const enemy = nations.find(n => n.id === (w.attacker === me.id ? w.defender : w.attacker))!;
    const control = (id?: number) => id == null ? 0 : id === me.id ? 1 : -1;
    return { id:w.id, target:target(enemy), beigeReasons:{}, peace:w.peace ?? 0,
        blockade:control(w.blockader), ac:control(w.airControl), gc:control(w.groundControl),
        ground_str:Math.trunc(groundStrength(enemy,w.airControl === me.id)),
        att_res:w.att_res, def_res:w.def_res, att_map:w.att_map, def_map:w.def_map,
        iron_dome:enemy.projectNames.includes('IRON_DOME'), vds:enemy.projectNames.includes('VITAL_DEFENSE_SYSTEM'),
        att_fortified:w.att_fortified ?? false, def_fortified:w.def_fortified ?? false };
}
export function myWars(me: LabNation): WebMyWars {
    // IAEndpoints.my_wars uses the authenticated nation throughout.
    const offensives = wars.filter(w=>w.attacker === me.id).map(w=>warView(w,me));
    const defensives = wars.filter(w=>w.defender === me.id).map(w=>warView(w,me));
    return { me:target(me,0,0,groundStrength(me)), offensives, defensives,
        isFightingActives:[...offensives,...defensives].some(w=>now-w.target.active_ms < DAYS),
        ...builtUnitCaps(me) };
}
export type RaidOptions = {
    selector: string; numResults: number; inactiveMinutes: number; beigeTurns: number;
    vmTurns: number; weakGround: boolean; ignoreDnr: boolean; minLoot: number;
};
export function raidTargets(me: LabNation, opts: RaidOptions, homePolicy: boolean): WebTargets {
    const selector = opts.selector.replaceAll(' ', '');
    const appPreset=selector.endsWith(',#position<=1');
    const weakPrefix='#tankpct<0.2,#soldierpct<0.4,';
    const losingPrefix='#def>0,#RelativeStrength<1,';
    const weakPreset=selector.startsWith(weakPrefix);
    const losingPreset=selector.startsWith(losingPrefix);
    const base=appPreset?selector.slice(0,-',#position<=1'.length):
        weakPreset?selector.slice(weakPrefix.length):losingPreset?selector.slice(losingPrefix.length):selector;
    let candidates:LabNation[];
    try { candidates=finderSelector(base,homePolicy); }
    catch { throw new Error('Lab fixture: unsupported raid selector; use Applicants, Members, Beige, Weak Ground, Losing Wars or a seeded nation ID'); }
    const targets = candidates.filter(n => {
        if (n.id === me.id || n.score <= me.score * WAR_MIN || n.score >= me.score * WAR_MAX) return false;
        const minutesInactive = (now-n.active_ms)/60000;
        if (minutesInactive < opts.inactiveMinutes || minutesInactive > 385920 || n.vm_turns > opts.vmTurns || n.def >= 3) return false;
        if (n.beige_turns > 0 && (opts.beigeTurns <= 0 || n.beige_turns >= opts.beigeTurns)) return false;
        if (!opts.ignoreDnr && homePolicy && n.alliance_id === 91001) return false; // seeded DNR policy
        if (wars.some(w => (w.attacker === me.id || w.defender === me.id) && w.defender === n.id)) return false;
        if (appPreset && n.position < 4) return false; // game rank ID <=1, DTO ordinal >=4
        if (losingPreset && (!n.def || (metricsById[n.id]?.relative??1)>=1)) return false;
        if (weakPreset) {
            const cap = unitCaps(n);
            if (n.tank/cap.tank_cap >= .2 || n.soldier/cap.soldier_cap >= .4) return false;
        }
        if (opts.weakGround && groundStrength(n,true) > groundStrength(me,true)*.4) return false;
        if (minutesInactive < 12000 && groundStrength(n) > groundStrength(me) && n.aircraft > me.aircraft && n.ship > me.ship+2) return false;
        return n.raidLoot > opts.minLoot;
    }).map(n => target(n,
        // Risk evaluation is skipped for default 7d inactivity. Net values for active
        // affiliated targets are representative estimates, not computed win probabilities.
        (now-n.active_ms)/60000 < 10000 && n.alliance_id !== 0 ? n.riskAdjustedLoot : n.raidLoot, n.raidLoot))
        .filter(n=>n.expected > opts.minLoot)
        .sort((a,b)=>b.expected-a.expected).slice(0,opts.numResults);
    return {self:target(me,0,0,1), targets, include_strength:false};
}

/*
 * Representative finder contract samples. These are synthetic endpoint results,
 * not a second Locutus scoring engine or prediction. Keep filtering to the
 * concrete fixture presets / options exercised by the actual finder.
 */
type FinderMetrics = {
    // WAR ascending ranking scores (easy and ordinary) and login chance in percent.
    easy: number; war: number; login: number; relative: number; strongestEnemy: number;
    // DAMAGE replacement-cost estimates and distinct infrastructure measures.
    damage: number; maxInfra: number; beigeDamage: number; hits: number;
    // UNPROTECTED combined / target-only relative strength percentages.
    counter: number; target: number;
};
const metricsById: Record<number, FinderMetrics> = {
    92003: { easy:410, war:350, login:78, relative:.8, strongestEnemy:1.2, damage:630000, maxInfra:1910, beigeDamage:910000, hits:3, counter:90,target:65 },
    92004: { easy:42, war:90, login:4, relative:.2, strongestEnemy:2.1, damage:3600000, maxInfra:1680, beigeDamage:630000, hits:17.3, counter:4,target:4 },
    92005: { easy:192, war:315, login:6, relative:1, strongestEnemy:0, damage:2500000, maxInfra:1720, beigeDamage:680000, hits:17.3, counter:12,target:8 },
    92006: { easy:114, war:242, login:3, relative:1, strongestEnemy:0, damage:7900000, maxInfra:1560, beigeDamage:650000, hits:17.3, counter:6,target:6 },
    92007: { easy:990, war:330, login:91, relative:1.4, strongestEnemy:.9, damage:0, maxInfra:1820, beigeDamage:810000, hits:0, counter:180,target:120 },
    92008: { easy:340, war:400, login:7, relative:.7, strongestEnemy:1.4, damage:2800000, maxInfra:1630, beigeDamage:720000, hits:17.3, counter:11,target:11 },
    92009: { easy:440, war:610, login:5, relative:1, strongestEnemy:0, damage:5900000, maxInfra:1980, beigeDamage:1450000, hits:17, counter:25,target:15 },
    92010: { easy:190, war:290, login:3, relative:1, strongestEnemy:0, damage:4200000, maxInfra:1580, beigeDamage:850000, hits:17.3, counter:8,target:8 },
    92013: { easy:204, war:700, login:2, relative:.6, strongestEnemy:1.8, damage:8700000, maxInfra:1710, beigeDamage:1800000, hits:17.3, counter:10,target:10 },
    92014: { easy:285, war:510, login:40, relative:1, strongestEnemy:0, damage:3900000, maxInfra:1840, beigeDamage:960000, hits:7, counter:74,target:20 },
    92015: { easy:760, war:450, login:82, relative:1.35, strongestEnemy:.74, damage:1400000, maxInfra:2490, beigeDamage:1900000, hits:1.3, counter:150,target:85 },
    92016: { easy:216, war:320, login:33, relative:1, strongestEnemy:0, damage:5200000, maxInfra:2270, beigeDamage:1300000, hits:6.3, counter:35,target:10 },
    92017: { easy:475, war:630, login:52, relative:.6, strongestEnemy:1.8, damage:11400000, maxInfra:2680, beigeDamage:2400000, hits:6, counter:160,target:45 },
    92018: { easy:493, war:570, login:58, relative:1, strongestEnemy:0, damage:3200000, maxInfra:2150, beigeDamage:1110000, hits:6.3, counter:68,target:35 },
};
function minutesInactive(n: LabNation) { return (now-n.active_ms)/60000; }
function inRange(n: LabNation, score: number) { return n.score > score*WAR_MIN && n.score < score*WAR_MAX; }
function fighting(n: LabNation, opponents: readonly LabNation[]) {
    const ids = new Set(opponents.map(other=>other.id));
    return wars.some(w=> (w.attacker===n.id && ids.has(w.defender)) || (w.defender===n.id && ids.has(w.attacker)));
}
// Deliberately not a general NationPlaceholders parser; only actual configured presets
// and specific fixture identities/alliance scopes. Unseeded expressions fail loudly.
function finderSelector(selector: string, homePolicy: boolean): LabNation[] {
    const expr = selector.replaceAll(' ', '');
    const match = /^(\*|~enemies|~allies|(?:nation:)?\d+|(?:aa:|alliance:)\d+)(.*)$/.exec(expr);
    if (!match) throw new Error('Lab fixture: unsupported finder selector '+selector);
    const [, base, filters] = match;
    if (base.startsWith('~') && !homePolicy) throw new Error('Lab fixture: enemy/allied coalitions are not configured in this guild');
    let list = nations.filter(n=> base==='*' || (base==='~enemies' && n.alliance_id===91002) ||
        (base==='~allies' && n.alliance_id===91001) ||
        (base.startsWith('aa:') || base.startsWith('alliance:') ? n.alliance_id===Number(base.split(':')[1]) : n.id===Number(base.replace('nation:',''))));
    switch(filters) {
        case '': break;
        case ',#color=beige': list=list.filter(n=>n.beige_turns>0); break;
        case ',#fighting(~allies)': case ',#fighting(~allies),#getStrongestEnemy()>0.66':
            if (!homePolicy) throw new Error('Lab fixture: allied coalition is not configured in this guild');
            list=list.filter(n=>fighting(n,nations.filter(other=>other.alliance_id===91001)));
            if (filters.endsWith('>0.66')) list=list.filter(n=>(metricsById[n.id]?.strongestEnemy??0)>.66);
            break;
        default: throw new Error('Lab fixture: unsupported finder selector '+selector);
    }
    return list;
}
type CommonFinderOptions = {selector:string; numResults:number; homePolicy:boolean};
type WarOptions = CommonFinderOptions & {
    attackerScore?:number; includeInactives:boolean; includeApplicants:boolean;
    onlyPriority:boolean; onlyWeak:boolean; onlyEasy:boolean; onlyLessCities:boolean; includeStrong:boolean;
};
export function warTargets(me: LabNation, opts: WarOptions): WebTargets {
    const candidates = finderSelector(opts.selector,opts.homePolicy).filter(n=>{
        if (!metricsById[n.id] || n.id===me.id || !inRange(n,opts.attackerScore??me.score) || n.vm_turns || n.def>=3) return false;
        if (!opts.includeApplicants && minutesInactive(n)>1440 && n.position>=4) return false;
        if (!opts.includeInactives && minutesInactive(n)>=2440) return false;
        if (!opts.includeStrong && ((n.cities>=me.cities*1.5 && (me.soldier+me.tank*40*.66)>groundStrength(n)*2) ||
            (n.cities>=me.cities*1.8 && minutesInactive(n)<2880))) return false;
        if (opts.onlyPriority && (!(n.off+n.def) || metricsById[n.id].relative<=1)) return false;
        if (opts.onlyWeak && (groundStrength(n)>groundStrength(me) || n.aircraft>me.aircraft)) return false;
        if (opts.onlyLessCities && n.cities>me.cities) return false;
        return !fighting(n,[me]);
    });
    const unprotected=candidates.filter(n=>!n.beige_turns);
    const result=(unprotected.length?unprotected:candidates).map(n=>{
        const m=metricsById[n.id];
        return target(n,n.beige_turns|| (opts.onlyEasy?m.easy:m.war),n.raidLoot,m.login);
    }).sort((a,b)=>a.expected-b.expected);
    return {self:target(me,0,0,1),targets:opts.numResults<0?result:result.slice(0,opts.numResults),include_strength:true};
}
type DamageOptions = CommonFinderOptions & {
    includeApps:boolean; includeInactives:boolean; filterWeak:boolean; noNavy:boolean; includeBeige:boolean;
    targetMeanInfra:boolean; targetCityMax:boolean; targetBeigeMax:boolean; relativeNavalStrength?:number; warRange?:number;
};
export function damageTargets(me:LabNation,opts:DamageOptions):WebTargets {
    if ([opts.targetMeanInfra,opts.targetCityMax,opts.targetBeigeMax].filter(Boolean).length>1)
        throw new Error('Please select only one targeting option: targetMeanInfra, targetCityMax, or targetBeigeMax.');
    const selected=finderSelector(opts.selector,opts.homePolicy).filter(n=>{
        if (!metricsById[n.id] || n.id===me.id || n.vm_turns || n.def>=3 || !inRange(n,opts.warRange||me.score)) return false;
        if (!opts.includeApps && n.position>=4) return false;
        if (!opts.includeInactives && minutesInactive(n)>(n.cities>11?5:2)*1440) return false;
        if (!opts.includeBeige && n.beige_turns) return false;
        if (opts.noNavy && n.ship>2) return false;
        if (opts.relativeNavalStrength!=null && n.ship>me.ship*opts.relativeNavalStrength) return false;
        return !opts.filterWeak || groundStrength(n)<=Math.max(me.soldier+me.tank*40*.66,me.cities*15000)*.4;
    }).map(n=>{
        const m=metricsById[n.id];
        const expected=opts.targetMeanInfra?n.avg_infra:opts.targetCityMax?m.maxInfra:opts.targetBeigeMax?m.beigeDamage:m.damage;
        // Java falls back to expected when no positive damage estimate is available.
        return target(n,expected,m.damage>0?m.damage:expected,m.hits);
    }).filter(n=>n.expected>0).sort((a,b)=>b.expected-a.expected).slice(0,Math.max(0,opts.numResults));
    return {self:target(me,0,0,1),targets:selected,include_strength:selected.length>0};
}
type UnprotectedOptions=CommonFinderOptions & {
    includeAllies:boolean; ignoreODP:boolean; ignoreDnr:boolean;
    maxRelativeTargetStrength:number; maxRelativeCounterStrength:number;
};
export function unprotectedTargets(me:LabNation,opts:UnprotectedOptions):WebTargets {
    if (opts.ignoreODP&&!opts.includeAllies) throw new Error('Cannot use ignoreODP when includeAllies is false');
    // The fixture has no outside defensive treaty pool. Relative estimates below
    // are representative percentages, not an opponent/counter probability.
    const targets=finderSelector(opts.selector,opts.homePolicy)
        .filter(n=>metricsById[n.id] && n.id!==me.id && inRange(n,me.score) && !n.vm_turns && !n.beige_turns && n.def<3)
        .filter(n=>opts.ignoreDnr||!opts.homePolicy||n.alliance_id!==91001)
        .filter(n=>metricsById[n.id].counter<=opts.maxRelativeCounterStrength*100 && metricsById[n.id].target<=opts.maxRelativeTargetStrength*100)
        .map(n=>target(n,n.raidLoot,n.raidLoot,metricsById[n.id].counter)).sort((a,b)=>a.strength-b.strength).slice(0,Math.max(0,opts.numResults));
    return {self:target(me,0,0,1),targets,include_strength:true};
}


// Seeded rewards carry their actual grouping; no combat/eligibility simulator.
// Treasure search includes VM, bounty search excludes it, and both can include
// protected or fully occupied nations. Weaker is a representative strength
// ordering for these fixture nations (not a second implementation of air strength).
const treasureHoldings: Record<number, readonly number[]> = {
    92003: [9], 92005: [2], 92006: [2,4], 92007: [3],
    92010: [5], 92011: [3,5], 92014: [2], 92017: [4],
};
const bountyHoldings: Record<number, readonly (readonly [string, number])[]> = {
    92003: [["RAID", 20000000]], 92006: [["RAID",9000000],["RAID",3000000],["ORD",5000000]],
    92007: [["ORD",11000000]], 92010: [["RAID",7000000]],
    92011: [["NUCLEAR",50000000]], 92014: [["ATT",10000000],["NUCLEAR",8000000],["RAID",8000000]],
    92017: [["ORD",9000000]], 92005: [["NUCLEAR",6000000]],
};
export function rewardTargets(me: LabNation, mode: "treasure" | "bounty", opts: {numResults:number; onlyWeaker:boolean; ignoreDnr:boolean; types:readonly string[]; homePolicy:boolean}): WebTargets {
    const capped = (value:number) => Math.min(2147483647,value);
    const targets = nations.flatMap(n => {
        if (n.id === me.id || !(me.score > n.score*.75 && me.score < n.score*1.25)) return [];
        if (opts.homePolicy && !opts.ignoreDnr && n.alliance_id === 91001) return [];
        if (opts.onlyWeaker && n.aircraft > me.aircraft) return [];
        if (mode === "treasure") {
            const holdings = treasureHoldings[n.id] ?? [];
            const bonus = holdings.reduce((sum,value)=>sum+value,0);
            return holdings.length ? [target(n,bonus,bonus,holdings.length)] : [];
        }
        if (n.vm_turns) return [];
        const holdings = (bountyHoldings[n.id] ?? []).filter(([type])=>!opts.types.length || opts.types.includes(type));
        if (!holdings.length) return [];
        const byType = new Map<string,number>();
        for (const [type,amount] of holdings) byType.set(type,(byType.get(type) ?? 0)+amount);
        return [target(n,capped(Math.max(...byType.values())),capped(holdings.reduce((sum,[,amount])=>sum+amount,0)),holdings.length)];
    }).sort((a,b)=>b.expected-a.expected || a.id-b.id).slice(0,Math.max(0,opts.numResults));
    return {self:target(me),targets,include_strength:true};
}
