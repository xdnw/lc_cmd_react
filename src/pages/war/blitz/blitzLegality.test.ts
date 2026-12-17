import { describe, expect, it } from "vitest";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

import type { BlitzNationRow } from "./blitzApi";
import {
  indexLocalLegality,
  formatLocalBlockReason,
  type DirectedWarFact,
} from "./blitzLegality";
import { prepareManualDeclarations, validateManualDeclarations } from "./blitzManualDeclare";
import type { BlitzEffectiveNationMathView } from "./blitzNationMath";

const RULES: BlitzMilitaryRules = {
  warRangeMin: 0.75,
  warRangeMax: 2.5,
  defensiveSlotCap: 3,
  baseOffensiveSlotCap: 5,
  sameOpponentLockoutTurns: 12,
  researchMaxLevel: 20,
  bitsPerResearchSlot: 5,
  mmrUnitOrdinals: [0, 1, 2, 3],
  mmrMaxByUnitOrdinal: [],
  capacityPerBuildingByUnitOrdinal: [],
  dailyBuyPerBuildingByUnitOrdinal: [],
  capacityResearchOrdinalByUnitOrdinal: [],
  capacityResearchBonusByUnitOrdinal: [],
  dailyBuyResearchOrdinalByUnitOrdinal: [],
  dailyBuyResearchBonusByUnitOrdinal: [],
  propagandaAffectsDailyBuyByUnitOrdinal: [],
  militaryProjectOrdinals: [],
  propagandaProjectOrdinal: -1,
  missileLaunchPadProjectOrdinal: -1,
  spaceProgramProjectOrdinal: -1,
  nuclearResearchProjectOrdinal: -1,
  nuclearLaunchProjectOrdinal: -1,
  intelligenceAgencyProjectOrdinal: -1,
  spySatelliteProjectOrdinal: -1,
  propagandaDailyBuyMultiplier: 1.1,
  missileLaunchPadDailyBuy: 2,
  spaceProgramDailyBuy: 3,
  nuclearResearchDailyBuy: 1,
  nuclearLaunchDailyBuy: 1,
  spyBaseDailyBuy: 2,
  spyIntelligenceAgencyDailyBuyBonus: 1,
  spySatelliteDailyBuyBonus: 1,
  spyBaseUnitCap: 50,
  spyIntelligenceAgencyUnitCap: 60,
  researchScoreByOrdinal: [],
  projectScore: 20,
  unitScoreByOrdinal: [],
  unitScoreCappedAt50ByOrdinal: [],
  unitBaseCostByOrdinal: [],
};

function row(nationId: number, nationName: string): BlitzNationRow {
  return {
    nationId,
    nationName,
    allianceId: nationId,
    allianceName: `Alliance ${nationId}`,
    cities: 10,
    unitsByMilitaryUnitOrdinal: [],
    unitCapsByMilitaryUnitOrdinal: [],
    unitsBoughtTodayByMilitaryUnitOrdinal: [],
    avgInfraCents: 250000,
    beigeTurns: 0,
    vmTurns: 0,
    inactiveMinutes: 0,
    activityBp: 10000,
    loginDayChangeBp: 10000,
    weeklyActivityBp: 10000,
    freeOffensiveSlots: 1,
    freeDefensiveSlots: 1,
    maxOffensiveSlots: 5,
    policyOrdinal: 0,
    projectBits: 0,
    researchBits: 0,
    activeOrdinal: 2,
    resetHourUtc: 0,
    resetHourUtcFallback: false,
    colorOrdinal: -1,
    sideOrdinal: nationId < 200 ? 0 : 1,
  };
}

function effective(score: number): BlitzEffectiveNationMathView {
  return {
    unitsByMilitaryUnitOrdinal: [],
    unitCapsByMilitaryUnitOrdinal: [],
    unitsBoughtTodayByMilitaryUnitOrdinal: [],
    avgInfraCents: 250000,
    beigeTurns: 0,
    vmTurns: 0,
    policyOrdinal: 0,
    projectBits: 0,
    researchBits: 0,
    activeOrdinal: 2,
    effectiveScore: score,
  };
}

describe("indexLocalLegality", () => {
  it("blocks directed active and recent same-opponent lockouts from the backend response", () => {
    const attacker = row(101, "Attacker");
    const activeTarget = row(201, "Active Target");
    const recentTarget = row(202, "Recent Target");
    const effectiveNationById = new Map([
      [101, effective(1000)],
      [201, effective(1000)],
      [202, effective(1000)],
    ]);

    const result = indexLocalLegality({
      attackerRows: [attacker],
      defenderRows: [activeTarget, recentTarget],
      effectiveNationById,
      warFacts: [],
      pairLockouts: [
        { declarerNationId: 101, targetNationId: 201, turnsRemaining: 0, active: true },
        { declarerNationId: 101, targetNationId: 202, turnsRemaining: 12, active: false },
      ],
      rules: RULES,
      sideModeOrdinal: 0,
      passthroughEffective: () => effective(1000),
    });

    expect(result.countsByNationId.get(101)?.outgoing).toBe(0);
    expect(result.reasons(101,201)).toEqual(["active-war-pair"]);
    expect(result.reasons(101,202)).toEqual(["recent-war-pair"]);
  });

  it("formats recent lockouts with the backend supplied lockout window", () => {
    const attacker = row(101, "Attacker");
    const target = row(202, "Recent Target");
    const labels = new Map([
      [101, attacker],
      [202, target],
    ]);

    expect(formatLocalBlockReason(
      "recent-war-pair",
      attacker,
      target,
      effective(1000),
      effective(1000),
      RULES,
      labels,
    )).toBe("Attacker and Recent Target fought within the last 12 turns");
  });
});


describe("manual opening reservation", () => {
  const attackers = [row(101, "First"), row(102, "Second")];
  const defenders = [row(201, "Old target"), row(202, "New target"), row(203, "Protected")];
  const nationRows = [...attackers, ...defenders];
  const effectiveNationById = new Map(nationRows.map(nation => [nation.nationId, effective(1000)]));
  effectiveNationById.set(202, { ...effective(1000), activeOrdinal: 1 });
  effectiveNationById.set(203, { ...effective(1000), beigeTurns: 2 });
  const warFacts: DirectedWarFact[] = [{ key: "101:201", source: "assignment", declarerNationId: 101, targetNationId: 201, warTypeOrdinal: 1 }];
  const context = {
    nationRows, effectiveNationById, warFacts, rules: RULES,
    lookupByNationId: new Map(nationRows.map(nation => [nation.nationId, nation])),
    legality: indexLocalLegality({
      attackerRows: attackers, defenderRows: defenders, effectiveNationById, warFacts,
      pairLockouts: [], rules: RULES, sideModeOrdinal: 2, passthroughEffective: () => effective(1000),
    }),
  };
  it("lets a full declarer retarget without dropping its old opening on failure", () => {
    const unchanged = prepareManualDeclarations(context);
    expect(unchanged.reasons(101,202)).toContain("First has no free offensive slot");
    const replacing = prepareManualDeclarations(context, "101:201");
    expect(replacing.reasons(101,202)).toEqual([]); // Explicit inactive opponent is a legal manual target.
    expect(replacing.reasons(101,201)).toEqual([]); // Change type on the same pair.
    expect(replacing.reasons(101,203)[0]).toContain("beige");
    expect(unchanged.slots(101).offensive).toBe(0);
    expect(context.warFacts).toHaveLength(1);
    expect(context.legality.isLegal(102,202)).toBe(true);
    expect(context.legality.countsByNationId.get(202)?.outgoing).toBe(0);
  });
  it("validates checked-pair batches atomically and cheaply rejects impossible cross-products", () => {
    const valid = validateManualDeclarations({ ...context, declarerIds:[102], targetIds:[202] });
    expect(valid.drafts.map(draft=>draft.targetNationId)).toEqual(["202"]);
    expect(valid.invalidMessages).toEqual([]);
    const noRoom = validateManualDeclarations({ ...context, declarerIds:[102], targetIds:[202,203,201] });
    expect(noRoom.drafts).toEqual([]);
    expect(noRoom.invalidMessages).toHaveLength(2);
    expect(noRoom.invalidMessages[0]).toContain("needs 3");
    expect(noRoom.invalidMessages[1]).toContain("0 free defensive slots");
    const blocked = validateManualDeclarations({ ...context, declarerIds:[102], targetIds:[203] });
    expect(blocked.drafts).toEqual([]);
    expect(blocked.invalidMessages[0]).toContain("beige");
    const missing = validateManualDeclarations({ ...context, declarerIds:[102], targetIds:[999] });
    expect(missing.drafts).toEqual([]);
    expect(missing.invalidMessages).toEqual(["Choose opposing nations."]);
  });
});


describe("role-aware legality index", () => {
  it("counts a unique opponent once for two legal declaration directions, with asymmetric locks and exact score boundaries", () => {
    const a = {...row(101,"A"), freeOffensiveSlots:3, freeDefensiveSlots:3};
    const targets = [row(201,"B"),row(202,"C"),row(203,"D"),row(204,"E"),row(205,"F")];
    const options = {
      attackerRows:[a], defenderRows:targets,
      effectiveNationById:new Map([[101,effective(1000)],[201,effective(750)],[202,effective(2500)],[203,effective(749.999)],[204,effective(1000)],[205,effective(1000)]]),
      warFacts:[{source:"manual",key:"101:205",declarerNationId:101,targetNationId:205,warTypeOrdinal:1} as DirectedWarFact],
      pairLockouts:[{declarerNationId:101,targetNationId:204,active:false,turnsRemaining:1}],
      rules:RULES,sideModeOrdinal:2,passthroughEffective:()=>effective(0),
    };
    const indexed=indexLocalLegality(options);
    expect(indexed.isLegal(101,201)).toBe(true);
    expect(indexed.isLegal(101,202)).toBe(true);
    expect(indexed.isLegal(101,203)).toBe(false);
    expect(indexed.isLegal(101,204)).toBe(false);
    expect(indexed.isLegal(204,101)).toBe(true);
    expect(indexed.isLegal(205,101)).toBe(false);
    expect(indexed.reasons(101,101)).toBeUndefined();
    expect(indexed.countsByNationId.get(101)).toEqual({outgoing:2,incoming:3,either:4});
    expect(indexed.countsByNationId.get(205)).toEqual({outgoing:0,incoming:0,either:0});
    const onlyAttackers=indexLocalLegality({...options,sideModeOrdinal:0});
    expect(onlyAttackers.countsByNationId.get(101)).toEqual({outgoing:2,incoming:0,either:2});
    expect(onlyAttackers.countsByNationId.get(204)?.either).toBe(0);
  });

  it("matches direct full validation and union counts across varied rosters, edits and sparse exceptional pairs", () => {
    const attackers=Array.from({length:39},(_,i)=>({...row(101+i,"A"),freeOffensiveSlots:i%4,freeDefensiveSlots:i%3}));
    const defenders=Array.from({length:41},(_,i)=>({...row(201+i,"D"),freeOffensiveSlots:(i+1)%4,freeDefensiveSlots:(i+1)%3}));
    const all=[...attackers,...defenders];
    const views=new Map(all.map((nation,i)=>[nation.nationId,{...effective(i%21===0 ? 0 : (i%40+5)*171.3),beigeTurns:i%11===0?4:0,vmTurns:i%17===0?2:0,activeOrdinal:i%7===0?1:2}]));
    const warFacts:DirectedWarFact[]=attackers.filter((_,i)=>i%5===0).map((a,i)=>({key:`${a.nationId}:${defenders[i].nationId}`,source:"assignment",declarerNationId:a.nationId,targetNationId:defenders[i].nationId,warTypeOrdinal:1}));
    const pairLockouts=defenders.filter((_,i)=>i%3===0).map((d,i)=>({declarerNationId:d.nationId,targetNationId:attackers[i].nationId,active:i%2===0,turnsRemaining:5}));
    for (const sideModeOrdinal of [0,1,2]) for(const edited of [false,true]) {
      const effectiveNationById = new Map(views);
      if(edited) effectiveNationById.set(101,{...effective(1200),activeOrdinal:1});
      const index=indexLocalLegality({attackerRows:attackers,defenderRows:defenders,effectiveNationById,warFacts,pairLockouts,rules:RULES,sideModeOrdinal,passthroughEffective:()=>effective(0)});
      for(const n of all){
        const opponents=n.sideOrdinal===0?defenders:attackers;
        let outgoing=0,incoming=0,either=0;
        for(const o of opponents){
          const out=index.reasons(n.nationId,o.nationId)?.length===0;
          const inc=index.reasons(o.nationId,n.nationId)?.length===0;
          expect(index.isLegal(n.nationId,o.nationId)).toBe(out);
          expect(index.isLegal(o.nationId,n.nationId)).toBe(inc);
          outgoing+=Number(out); incoming+=Number(inc); either+=Number(out||inc);
        }
        expect(index.countsByNationId.get(n.nationId)).toEqual({outgoing,incoming,either});
      }
    }
  });
});
