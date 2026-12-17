import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATTACK_KINDS, attackConsumption, enumerateActions, groundStrength, odds4, resolve } from './kernel.ts';
import type { Nation, War } from './kernel.ts';

const a: Nation = {
    id: 1, units: { soldiers: 20000, tanks: 1000, aircraft: 400, ships: 40 },
    cityInfra: [500, 1500], stocks: { money: 10000000, gasoline: 500, munitions: 500 },
};
const b: Nation = {
    id: 2, units: { soldiers: 5000, tanks: 0, aircraft: 100, ships: 10 },
    cityInfra: [500, 1500], stocks: { money: 10000000, gasoline: 500, munitions: 500 },
};
const w: War = {
    type: 'ORDINARY', actorIsOriginalAttacker: true, actorMaps: 12, targetMaps: 12,
    actorResistance: 100, targetResistance: 100, airControl: 'none', groundControl: 'actor',
    blockade: 'target', actorFortified: false, targetFortified: false,
};

test('PW odds have cutoff endpoints, symmetry and normalized four-way distribution', () => {
    assert.deepEqual(odds4(1, 4), [1, 0, 0, 0]);
    assert.deepEqual(odds4(4, 1), [0, 0, 0, 1]);
    const equal = odds4(1, 1);
    [0.125, .375, .375, .125].forEach((v, i) => assert.ok(Math.abs(v - equal[i]!) < 1e-12));
    for (const ratio of [.31, .8, 1, 1.5, 2.5, 3.2]) {
        const x = odds4(ratio, 1), y = odds4(1, ratio).reverse();
        assert.ok(x.every((v, i) => Math.abs(v - y[i]!) < 1e-12));
        assert.ok(Math.abs(x.reduce((sum, v) => sum + v, 0) - 1) < 1e-12);
    }
});

test('conventional participation and prior ground control change actual outcomes', () => {
    const full = resolve(a, b, w, { kind: 'GROUND', groundForce: 'FULL' });
    assert.equal(groundStrength(a.units, true, true), 55000);
    assert.equal(full.success, 3);
    assert.deepEqual(full.consumption, { money: 0, gasoline: 10, munitions: 14 });
    // 1000 tanks * .005025, rounded once.
    assert.equal(full.targetLosses.aircraft, 5);
    assert.equal(resolve(a, b, { ...w, groundControl: 'none' }, full.action).targetLosses.aircraft, 0);
    assert.deepEqual(attackConsumption(a, { kind: 'GROUND', groundForce: 'INFANTRY_EQUIPPED' }),
        { money: 0, gasoline: 0, munitions: 4 });
    assert.deepEqual(attackConsumption(a, { kind: 'GROUND', groundForce: 'INFANTRY_UNEQUIPPED' }),
        { money: 0, gasoline: 0, munitions: 0 });
    assert.equal(resolve(a, b, w, { kind: 'GROUND', groundForce: 'INFANTRY_EQUIPPED' }).actorLosses.tanks, 0);
});

test('dogfight range uses integer truncation per successful round; cash damage is not captured money', () => {
    const dogfight = resolve(a, b, w, { kind: 'AIRSTRIKE_AIRCRAFT' });
    assert.equal(dogfight.success, 3);
    // Attacker: 3 rounds * trunc(300*.4*.01) and * trunc(300*.01), midpoint 6.
    // Defender: 3 rounds * trunc(1200*.4*.018337) and * trunc(1200*.018337), midpoint 45.
    assert.equal(dogfight.actorLosses.aircraft, 6);
    assert.equal(dogfight.targetLosses.aircraft, 45);
    assert.deepEqual(dogfight.controlDelta, { airControl: 'actor' });
    const cash = resolve(a, { ...b, stocks: { ...b.stocks, money: 200 } }, w, { kind: 'AIRSTRIKE_MONEY' });
    assert.equal(cash.moneyDestroyed, 200);
    assert.equal(cash.loot, 0);
    const ground = resolve(a, { ...b, stocks: { ...b.stocks, money: 200 } }, w, { kind: 'GROUND' });
    assert.equal(ground.loot, 200);
    assert.equal(ground.moneyDestroyed, 0);
});

test('naval target flag selection and fortification cost', () => {
    const blocked = { ...w, airControl: 'target', groundControl: 'target' } as const;
    assert.deepEqual(resolve(a, b, blocked, { kind: 'NAVAL_AIR' }).controlDelta,
        { airControl: 'none', blockade: 'actor' });
    assert.deepEqual(resolve(a, b, blocked, { kind: 'NAVAL_GROUND' }).controlDelta,
        { groundControl: 'none', blockade: 'actor' });
    assert.deepEqual(resolve(a, b, blocked, { kind: 'NAVAL_INFRA' }).controlDelta, { blockade: 'actor' });
    const fort = resolve(a, b, w, { kind: 'FORTIFY' });
    assert.equal(fort.mapCost, 3);
    assert.equal(fort.targetResistanceLost, 0);
    assert.equal(fort.actorFortifiedAfter, true);
    // More substantial defender aircraft avoids truncation swallowing the modifier.
    const stronger = { ...b, units: { ...b.units, aircraft: 200 } };
    const dogfight = resolve(a, stronger, { ...w, targetFortified: true }, { kind: 'AIRSTRIKE_AIRCRAFT' });
    assert.equal(dogfight.actorLosses.aircraft, 15);
    assert.equal(resolve(a, stronger, w, { kind: 'AIRSTRIKE_AIRCRAFT' }).actorLosses.aircraft, 12);
});

test('enumeration rejects insufficient MAP/consumption, permits unaided infantry, all actions bounded', () => {
    const dry = { ...a, stocks: { money: 0, gasoline: 0, munitions: 0 } };
    assert.deepEqual(enumerateActions(dry, b, w), [
        { kind: 'GROUND', groundForce: 'INFANTRY_UNEQUIPPED' }, { kind: 'FORTIFY' },
    ]);
    assert.throws(() => resolve(dry, b, w, { kind: 'AIRSTRIKE_AIRCRAFT' }));
    assert.throws(() => resolve(a, b, { ...w, actorMaps: 3 }, { kind: 'AIRSTRIKE_AIRCRAFT' }));
    assert.ok(enumerateActions(a, b, { ...w, actorMaps: 3 }, 1).some(x => x.kind === 'AIRSTRIKE_AIRCRAFT'));
    const empty = { ...b, units: { soldiers: 0, tanks: 0, aircraft: 0, ships: 0 } };
    for (const kind of ATTACK_KINDS) {
        const r = resolve(a, empty, w, { kind });
        assert.ok(Object.values(r.actorLosses).every(x => Number.isFinite(x) && x >= 0));
        assert.ok(Object.values(r.targetLosses).every(x => x === 0));
        assert.ok(r.infraDestroyed <= 1500 && r.infraDestroyed >= 0);
    }
});
