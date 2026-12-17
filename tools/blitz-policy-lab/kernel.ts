/**
 * Offline conventional-combat workshop. Direct port of Locutus MOST_LIKELY
 * arithmetic (PW.getOdds4, AttackType.writeCasualties, UnitEconomy,
 * CombatKernel, WarRoleModifiers, WarTacticalFlagRules). Not production combat.
 * Only known stockpiles, conventional attacks and fortification represented.
 * Campaign owns purchases, activity, conclusion, beige and cross-war flags.
 */
export type Unit = 'soldiers' | 'tanks' | 'aircraft' | 'ships';
export type UnitCounts = Record<Unit, number>;
export type Stocks = { money: number; gasoline: number; munitions: number };
export const ATTACK_KINDS = [
    'GROUND', 'AIRSTRIKE_INFRA', 'AIRSTRIKE_SOLDIER', 'AIRSTRIKE_TANK',
    'AIRSTRIKE_MONEY', 'AIRSTRIKE_SHIP', 'AIRSTRIKE_AIRCRAFT',
    'NAVAL', 'NAVAL_INFRA', 'NAVAL_AIR', 'NAVAL_GROUND', 'FORTIFY',
] as const;
export type AttackKind = typeof ATTACK_KINDS[number];
export type GroundForce = 'FULL' | 'INFANTRY_EQUIPPED' | 'INFANTRY_UNEQUIPPED';
export type Action = { kind: AttackKind; groundForce?: GroundForce };
export type NationModifiers = {
    /** Per-attack multipliers derived from nation state. Default 1 = neutral. */
    infraAttack?: Partial<Record<AttackKind, number>>;
    infraDefend?: Partial<Record<AttackKind, number>>;
    groundLooter?: number;
    lootModifier?: number;
    blitzkrieg?: boolean;
};
export type Nation = {
    id: number;
    units: UnitCounts;
    cityInfra: readonly number[];
    stocks: Stocks;
    modifiers?: NationModifiers;
};
export type Owner = 'actor' | 'target' | 'none';
export type War = {
    type: 'RAID' | 'ORDINARY' | 'ATTRITION';
    actorIsOriginalAttacker: boolean;
    actorMaps: number;
    targetMaps: number;
    actorResistance: number;
    targetResistance: number;
    airControl: Owner;
    groundControl: Owner;
    blockade: Owner;
    actorFortified: boolean;
    targetFortified: boolean;
};
export type Success = 0 | 1 | 2 | 3;
export type Odds = [number, number, number, number];
export type ControlDelta = Partial<Pick<War, 'airControl' | 'groundControl' | 'blockade'>>;
export type Outcome = {
    action: Action;
    odds: Odds;
    success: Success;
    actorLosses: UnitCounts;
    targetLosses: UnitCounts;
    infraDestroyed: number;
    loot: number;
    moneyDestroyed: number;
    mapCost: number;
    targetResistanceLost: number;
    consumption: Stocks;
    controlDelta: ControlDelta;
    actorFortifiedAfter: boolean;
};

export function emptyUnits(): UnitCounts {
    return { soldiers: 0, tanks: 0, aircraft: 0, ships: 0 };
}
const emptyStocks = (): Stocks => ({ money: 0, gasoline: 0, munitions: 0 });
export function groundStrength(u: UnitCounts, equipped = true, underEnemyAir = false): number {
    return u.soldiers * (equipped ? 1.75 : 1) + u.tanks * (underEnemyAir ? 20 : 40);
}

/** PW.getOdds4 and oddsWinProgressUnchecked. Order: UF, pyrrhic, moderate, IT. */
export function odds4(att: number, def: number): Odds {
    if (att <= 0) return [1, 0, 0, 0];
    if (def <= 0) return [0, 0, 0, 1];
    const ratio = att / def;
    if (ratio <= 0.294722519891231) return [1, 0, 0, 0];
    if (ratio >= 3.393022020743633) return [0, 0, 0, 1];
    const r = Math.sqrt(ratio) * Math.sqrt(Math.sqrt(ratio));
    const inv = 1 / r;
    const p = r < 1
        ? 1.3888888888888888 * r + 0.2222222222222222 * inv - 1.1111111111111112
        : 2.111111111111111 - 1.3888888888888888 * inv - 0.2222222222222222 * r;
    const q = 1 - p;
    return [q * q * q, 3 * p * q * q, 3 * p * p * q, p * p * p];
}
function mostLikely(odds: Odds): Success {
    let best: Success = 0;
    for (const i of [1, 2, 3] as const) if (odds[i] > odds[best]) best = i;
    return best;
}
function air(kind: AttackKind): boolean { return kind.startsWith('AIRSTRIKE_'); }
function naval(kind: AttackKind): boolean { return kind.startsWith('NAVAL'); }
export function mapCost(kind: AttackKind): number { return kind === 'GROUND' || kind === 'FORTIFY' ? 3 : 4; }

function participatingUnits(n: Nation, a: Action): UnitCounts {
    return a.kind === 'GROUND' && a.groundForce && a.groundForce !== 'FULL'
        ? { ...n.units, tanks: 0 } : n.units;
}
function equipped(a: Action): boolean { return a.groundForce !== 'INFANTRY_UNEQUIPPED'; }

/** MilitaryUnit per-unit consumption; only participating units spend stocks. */
export function attackConsumption(n: Nation, a: Action): Stocks {
    const u = participatingUnits(n, a);
    if (a.kind === 'GROUND') return {
        money: 0, gasoline: u.tanks / 100,
        munitions: u.tanks / 100 + (equipped(a) ? u.soldiers / 5000 : 0),
    };
    if (air(a.kind)) return { money: 0, gasoline: u.aircraft / 4, munitions: u.aircraft / 4 };
    if (naval(a.kind)) return { money: 0, gasoline: u.ships, munitions: u.ships * 1.75 };
    return emptyStocks();
}
export type AttackFailure = {
 constraint:"kind"|"participation"|"fortified"|"actorResistance"|"targetResistance"|"map"|"units"|"stock";
 actual?:number;required?:number;lane?:Unit|keyof Stocks;
};
/** One law: cheap Boolean validation for normal enumeration; collect every
 * compatible failed predicate only when a concrete blocked operation is
 * being investigated. Never calculate casualties for an illegal attack. */
function checkAttack(actor:Nation,war:War,a:Action,failures?:AttackFailure[]):boolean{
 let valid=true;
 const reject=(constraint:AttackFailure["constraint"],actual?:number,required?:number,lane?:AttackFailure["lane"])=>{
  valid=false;if(failures)failures.push({constraint,actual,required,lane});return !failures;
 };
 if(!ATTACK_KINDS.includes(a.kind)){reject("kind");return false;}
 if(a.kind==="FORTIFY"&&war.actorFortified&&reject("fortified"))return false;
 if(a.groundForce!==undefined&&(a.kind!=="GROUND"||
  !(["FULL","INFANTRY_EQUIPPED","INFANTRY_UNEQUIPPED"] as const).includes(a.groundForce))){
  reject("participation");return false;
 }
 if(war.actorResistance<=0&&reject("actorResistance",war.actorResistance,1))return false;
 if(war.targetResistance<=0&&reject("targetResistance",war.targetResistance,1))return false;
 if(war.actorMaps<mapCost(a.kind)&&reject("map",war.actorMaps,mapCost(a.kind)))return false;
 if(a.kind==="GROUND"&&actor.units.soldiers<50&&reject("units",actor.units.soldiers,50,"soldiers"))return false;
 if(air(a.kind)&&actor.units.aircraft<3&&reject("units",actor.units.aircraft,3,"aircraft"))return false;
 if(naval(a.kind)&&actor.units.ships<=0&&reject("units",actor.units.ships,1,"ships"))return false;
 const c=attackConsumption(actor,a);
 for(const r of ["gasoline","munitions","money"] as const)
  if(c[r]>actor.stocks[r]+1e-10&&reject("stock",actor.stocks[r],c[r],r))return false;
 return valid;
}
export function legalAttack(actor:Nation,war:War,a:Action):boolean{return checkAttack(actor,war,a)}
export function inspectAttack(actor:Nation,war:War,a:Action):AttackFailure[]{
 const failures:AttackFailure[]=[];checkAttack(actor,war,a,failures);return failures;
}
export function attackTemplates():Action[]{
 const actions:Action[]=[];
 for(const kind of ATTACK_KINDS){
  if(kind==="GROUND")for(const groundForce of ["FULL","INFANTRY_EQUIPPED","INFANTRY_UNEQUIPPED"] as const)actions.push({kind,groundForce});
  else actions.push({kind});
 }
 return actions;
}
/** Enumerate legal/affordable choices, not backend policy pruning.
 * Extra MAP is only for wait previews; resolve still requires sufficient MAP. */
export function enumerateActions(actor:Nation,_target:Nation,war:War,extraMaps=0):Action[]{
 return attackTemplates().filter(a=>legalAttack(actor,{...war,actorMaps:Math.min(12,war.actorMaps+extraMaps)},a));
}
const rounded = (x: number): number => Number.isNaN(x) ? 0 : Math.round(x);
type Range = [number, number];
const scaledRange = (min: number, max: number, factor: number): Range => [rounded(min * factor), rounded(max * factor)];
const mid = (r: Range): number => (r[0] + r[1]) * 0.5;
const unitMid = (min: number, max: number, units: number): number =>
    Math.max(0, Math.min(units, rounded((min + max) * 0.5)));
const victoryFactor = (s: Success): number => [0, 0.4, 0.7, 1][s]!;
function maxInfra(n: Nation): number { return n.cityInfra.reduce((m, v) => Math.max(m, v), 0); }
function roleInfra(w: War): number {
    return w.type === 'RAID' ? (w.actorIsOriginalAttacker ? 0.25 : 0.5)
        : w.type === 'ORDINARY' ? 0.5 : 1;
}
function roleLoot(w: War): number {
    return w.type === 'RAID' ? 1 : w.type === 'ORDINARY' ? 0.5
        : w.actorIsOriginalAttacker ? 0.25 : 0.5;
}
function flags(w: War, kind: AttackKind, s: Success): ControlDelta {
    if (s === 0) return {};
    const delta: ControlDelta = {};
    if (w.groundControl === 'target' && (kind === 'GROUND' || kind === 'NAVAL_GROUND')) delta.groundControl = 'none';
    if (w.airControl === 'target' && (air(kind) || kind === 'NAVAL_AIR')) delta.airControl = 'none';
    if (w.blockade === 'target' && naval(kind)) delta.blockade = 'none';
    if (s === 3) {
        if (kind === 'GROUND') delta.groundControl = 'actor';
        if (air(kind)) delta.airControl = 'actor';
        if (naval(kind)) delta.blockade = 'actor';
    }
    return delta;
}

/** AttackType.writeAirstrikeCasualties. Compound int += casts every iteration. */
function airLosses(att: number, def: number, s: Success, dogfight: boolean, am: number, dm: number): [number, number] {
    const as = att * 3, ds = def * 3;
    const ac = dogfight ? 0.01 : 0.015385, dc = dogfight ? 0.018337 : 0.009091;
    let amin = 0, amax = 0, dmin = 0, dmax = 0;
    for (let i = 0; i < 3 - s; i++) {
        amax = Math.trunc(amax + ds * ac * am);
        amin = Math.trunc(amin + Math.max(ds * .4, as * .4 + 1) * ac * am);
        dmax = Math.trunc(dmax + Math.min(as, ds - 1) * dc * dm);
        dmin = Math.trunc(dmin + as * .4 * dc * dm);
    }
    for (let i = 0; i < s; i++) {
        amax = Math.trunc(amax + Math.min(ds, as - 1) * ac * am);
        amin = Math.trunc(amin + ds * .4 * ac * am);
        dmax = Math.trunc(dmax + as * dc * dm);
        dmin = Math.trunc(dmin + Math.max(as * .4, ds * .4 + 1) * dc * dm);
    }
    return [unitMid(Math.min(att, amin), Math.min(att, amax), att),
        unitMid(Math.min(def, dmin), Math.min(def, dmax), def)];
}
function airTarget(att: number, def: number, target: number, kill: number, base: number, bf: number, s: Success, dm: number): number {
    if (s === 0) return 0;
    const f = victoryFactor(s);
    const upper = rounded(Math.max(Math.min(target, target * bf + base), 0));
    const lo = Math.trunc(Math.min(upper, (att - def * .5) * kill * .85 * dm) * f);
    const hi = Math.trunc(Math.min(upper, (att - def * .5) * kill * 1.05 * dm) * f);
    return unitMid(lo, hi, target);
}
function navalLosses(att: number, def: number, s: Success, factor: number, am: number, dm: number): [number, number] {
    const as = att * 4, ds = def * 4, failures = 3 - s;
    let amin = 0, amax = 0, dmin = 0, dmax = 0;
    if (failures > 0) {
        amin += rounded(Math.max(as * .4 + 1, ds * .4) * .01375 * factor * am * failures);
        amax += rounded(ds * .01375 * factor * am * failures);
        dmin += rounded(as * .4 * .01375 * factor * dm * failures);
        dmax += rounded(Math.min(as, ds - 1) * .01375 * factor * dm * failures);
    }
    if (s > 0) {
        amin += rounded(ds * .4 * .01375 * factor * am * s);
        amax += rounded(Math.min(ds, as - 1) * .01375 * factor * am * s);
        dmin += rounded(Math.max(ds * .4 + 1, as * .4) * .01375 * factor * dm * s);
        dmax += rounded(as * .01375 * factor * dm * s);
    }
    return [unitMid(Math.min(att, amin), Math.min(att, amax), att),
        unitMid(Math.min(def, dmin), Math.min(def, dmax), def)];
}

/** Ground casualty coefficients; distinct failure and success tank exchange rules. */
function groundLosses(a: UnitCounts, d: UnitCounts, w: War, s: Success, eq: boolean, am: number, dm: number): [UnitCounts, UnitCounts] {
    const aS = a.soldiers * (eq ? 1.75 : 1), aT = a.tanks * 40 * (w.airControl === 'target' ? .5 : 1);
    const dS = d.soldiers * 1.75, dT = d.tanks * 40 * (w.airControl === 'actor' ? .5 : 1);
    const as = aS + aT, ds = dS + dT;
    let asMin = 0, asMax = 0, atMin = 0, atMax = 0;
    let dsMin = 0, dsMax = 0, dtMin = 0, dtMax = 0;
    const group = (success: boolean, rounds: number): void => {
        if (!rounds) return;
        const amin = success ? Math.max(ds * .4 + 1, as * .4) : as * .4;
        const amax = success ? as : Math.min(as, ds - 1);
        const dmin = success ? ds * .4 : Math.max(as * .4 + 1, ds * .4);
        const dmax = success ? Math.min(ds, as - 1) : ds;
        const aminS = aS * amin / as, amaxS = aS * amax / as;
        const dminS = dS * dmin / ds, dmaxS = dS * dmax / ds;
        const aminT = aT * amin / as, amaxT = aT * amax / as;
        const dminT = dT * dmin / ds, dmaxT = dT * dmax / ds;
        asMin += (dminS * .0084 + dminT * .0092) * rounds;
        asMax += (dmaxS * .0084 + dmaxT * .0092) * rounds;
        dsMin += (aminS * .0084 + aminT * .0092) * rounds;
        dsMax += (amaxS * .0084 + amaxT * .0092) * rounds;
        const aTankVsSoldier = success ? .0004060606 : .00043225806;
        const aTankVsTank = success ? .00066666666 : .00070967741;
        const dTankVsSoldier = success ? .00043225806 : .0004060606;
        const dTankVsTank = success ? .00070967741 : .00066666666;
        atMin += (dminS * aTankVsSoldier + dminT * aTankVsTank) * rounds;
        atMax += (dmaxS * aTankVsSoldier + dmaxT * aTankVsTank) * rounds;
        dtMin += (aminS * dTankVsSoldier + aminT * dTankVsTank) * rounds;
        dtMax += (amaxS * dTankVsSoldier + amaxT * dTankVsTank) * rounds;
    };
    group(false, 3 - s);
    group(true, s);
    const losses = (lo: number, hi: number, units: number, modifier: number): number =>
        unitMid(rounded(Math.min(units, lo * modifier)), rounded(Math.min(units, hi * modifier)), units);
    const al = emptyUnits(), dl = emptyUnits();
    al.soldiers = losses(asMin, asMax, a.soldiers, am);
    al.tanks = losses(atMin, atMax, a.tanks, am);
    dl.soldiers = losses(dsMin, dsMax, d.soldiers, dm);
    dl.tanks = losses(dtMin, dtMax, d.tanks, dm);
    if (s > 0 && w.groundControl === 'actor') {
        dl.aircraft = Math.min(d.aircraft, rounded(a.tanks * [0, .001675, .00335, .005025][s]!));
    }
    return [al, dl];
}

/**
 * Resolve MOST_LIKELY success and midpoint of casualty ranges. Clamp applied
 * losses/infra/cash to inventory as PlannerLocalConflict does. Apply kernel
 * same-war control delta, then campaign reconciles flags for both nations.
 */
export function resolve(actor: Nation, target: Nation, war: War, action: Action, successRoll?: number): Outcome {
    if (!legalAttack(actor, war, action)) throw new Error('Illegal/unaffordable offline combat action: ' + action.kind);
    const kind = action.kind, a = participatingUnits(actor, action), d = target.units;
    const c = attackConsumption(actor, action), maps = mapCost(kind);
    if (kind === 'FORTIFY') {
        // PlannerLocalConflict handles FORTIFY without calling casualty kernel.
        return { action, odds: [0, 0, 0, 1], success: 3, actorLosses: emptyUnits(), targetLosses: emptyUnits(),
            infraDestroyed: 0, loot: 0, moneyDestroyed: 0, mapCost: maps, targetResistanceLost: 0,
            consumption: c, controlDelta: {}, actorFortifiedAfter: true };
    }
    const eq = equipped(action);
    const odds = kind === 'GROUND'
        ? odds4(groundStrength(a, eq, war.airControl === 'target'), groundStrength(d, true, war.airControl === 'actor'))
        : air(kind) ? odds4(a.aircraft, d.aircraft) : odds4(a.ships, d.ships);
    // Sample only the discrete success tier. Damage/casualties remain
    // conditional midpoints, not independent draws or fractional flags.
    if (successRoll !== undefined && (!Number.isFinite(successRoll) || successRoll < 0 || successRoll >= 1))
        throw new Error('Success roll must be in [0,1)');
    let s = mostLikely(odds);
    if (successRoll !== undefined) {
        let cumulative = 0;
        s = 3;
        for (const tier of [0, 1, 2, 3] as const) {
            cumulative += odds[tier];
            if (successRoll < cumulative) { s = tier; break; }
        }
    }
    const am = war.targetFortified ? 1.33 : 1;
    const dm = actor.modifiers?.blitzkrieg ? 1.1 : 1;
    const im = ((actor.modifiers?.infraAttack?.[kind] ?? 1) + (target.modifiers?.infraDefend?.[kind] ?? 1) - 1) * roleInfra(war);
    const lm = ((actor.modifiers?.groundLooter ?? 1) + (target.modifiers?.lootModifier ?? 1) - 1) * roleLoot(war);
    const infra = maxInfra(target);
    let al = emptyUnits(), dl = emptyUnits(), infraDamage = 0, loot = 0, moneyDestroyed = 0;
    if (kind === 'GROUND') {
        [al, dl] = groundLosses(a, d, war, s, eq, am, dm);
        if (s > 0) {
            const cash = (a.soldiers * 1.1 + a.tanks * 25.15) * s;
            loot = mid(scaledRange(cash * .8, cash * 1.1, lm));
            const base = (a.soldiers - d.soldiers * .5) * .000606061 + (a.tanks - d.tanks * .5) * .01;
            infraDamage = mid(scaledRange(Math.max(Math.min(base * .85 * s / 3, infra * .2 + 25), 0),
                Math.max(Math.min(base * 1.05 * s / 3, infra * .2 + 25), 0), im));
        }
    } else if (air(kind)) {
        [al.aircraft, dl.aircraft] = airLosses(a.aircraft, d.aircraft, s, kind === 'AIRSTRIKE_AIRCRAFT', am, dm);
        if (s > 0) {
            const base = (a.aircraft - d.aircraft * .5) * .35353535 * s / 3;
            const factor = kind === 'AIRSTRIKE_INFRA' ? 1 : 1 / 3;
            infraDamage = mid(scaledRange(Math.max(Math.min(base * .85, infra * .5 + 100), 0) * factor,
                Math.max(Math.min(base * 1.05, infra * .5 + 100), 0) * factor, im));
            if (kind === 'AIRSTRIKE_SOLDIER') dl.soldiers = airTarget(a.aircraft, d.aircraft, d.soldiers, 35, 1000, .75, s, dm);
            if (kind === 'AIRSTRIKE_TANK') dl.tanks = airTarget(a.aircraft, d.aircraft, d.tanks, 1.25, 10, .75, s, dm);
            if (kind === 'AIRSTRIKE_SHIP') dl.ships = airTarget(a.aircraft, d.aircraft, d.ships, .0285, 4, .5, s, dm);
            if (kind === 'AIRSTRIKE_MONEY') moneyDestroyed = (Math.trunc(a.aircraft * .85 * 3000 * victoryFactor(s))
                + Math.trunc(a.aircraft * 1.05 * 3000 * victoryFactor(s))) * .5;
        }
    } else {
        const navalFactor = 1.3 * (kind === 'NAVAL' ? 1.3 : .7);
        [al.ships, dl.ships] = navalLosses(a.ships, d.ships, s, navalFactor, am, dm);
        if (s > 0) {
            const base = (a.ships - d.ships * .5) * 2.625 * s / 3;
            const factor = im * (kind === 'NAVAL_INFRA' ? 1 : .7);
            infraDamage = mid(scaledRange(Math.max(Math.min(base * .85, infra * .5 + 25), 0),
                Math.max(Math.min(base * 1.05, infra * .5 + 25), 0), factor));
        }
    }
    return {
        action, odds, success: s, actorLosses: al, targetLosses: dl,
        infraDestroyed: Math.max(0, Math.min(infra, infraDamage)),
        loot: Math.max(0, Math.min(target.stocks.money, loot)),
        moneyDestroyed: Math.max(0, Math.min(target.stocks.money, moneyDestroyed)),
        mapCost: maps,
        targetResistanceLost: Math.max(0, Math.min(war.targetResistance, (kind === 'GROUND' ? 10 : air(kind) ? 12 : 14) - (9 - s * 3))),
        consumption: c, controlDelta: flags(war, kind, s), actorFortifiedAfter: false,
    };
}

