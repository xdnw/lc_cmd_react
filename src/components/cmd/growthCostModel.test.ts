import { describe, expect, it } from "vitest";
import { aggregateCostArgs, cityCostArgs, GROWTH_CITY_COLUMNS, GROWTH_NATION_COLUMNS, manualCostArgs,
    growthCommandDraft, isGrowthCostCommand, isGrowthCompanionCommand, quoteDiscounts, readAggregateCost, readGrowthCities, readGrowthNation, readSelectedCityCost, selectedCityCostArgs, roiArgs, targetValue } from "./growthCostModel";

const nation = readGrowthNation({ cells: [GROWTH_NATION_COLUMNS, [7, "Test", 2, 4, true, true, false, true, false]] }, 7);
const city = { id: 33, infra: 1000.25, land: 900 };
describe("growth choices", () => {
    it("carries only meaningful calculator choices into a known-nation upgrade", () => {
        const draft = growthCommandDraft("infra cost", {
            currentInfra: "900", maxInfra: "1950", cities: "7", advanced_engineering_corps: "true",
            urbanization: "false", government_support_agency: "false",
        });
        expect(draft).toEqual({ startKind: "infra", startTarget: "1950", startDiscounts: { aec: true } });
        expect(quoteDiscounts(draft.startKind, nation, draft.startDiscounts)).toMatchObject({ policy: true, gsa: true, aec: true });
        expect(growthCommandDraft("land cost", { currentLand: "200", maxLand: "2500", arable_land_agency: "true" }))
            .toEqual({ startKind: "land", startTarget: "2500", startDiscounts: { ala: true } });
        expect(growthCommandDraft("city cost", { currentCity: "1", maxCity: "5", manifestDestiny: "true", domestic_affairs: "false" }))
            .toEqual({ startKind: "city", startTarget: "5", startDiscounts: { policy: true } });
        expect(growthCommandDraft("city cost", { maxCity: "" }).startTarget).toBeUndefined();
        expect(isGrowthCostCommand("city optimalbuild")).toBe(false);
        expect(isGrowthCostCommand("toString")).toBe(false);
        expect(isGrowthCompanionCommand("project cost")).toBe(true);
        expect(isGrowthCompanionCommand("research cost")).toBe(true);
        expect(isGrowthCompanionCommand("project roi")).toBe(false);
        expect(cityCostArgs(null, 5, {}).currentCity).toBe("");
    });
    it("uses owned discounts for actual heterogeneous targets and only allows assumed additions", () => {
        expect(quoteDiscounts("infra", nation, { cfce: false, aec: true })).toEqual({
            policy: true, gsa: true, bda: true, cfce: true, aec: true,
        });
        const q = aggregateCostArgs(7, "infra", 2000, { aec: true });
        expect(q.selection_str).toBe("https://politicsandwar.com/nation/id=7");
        expect(q.columns).toEqual(["{getnation_id}", "{getbuyinfracost(toInfra:2000 forceUrbanization:false forceCFCE:false forceAEC:true forceGSA:false forceBDA:false)}"]);
        expect(readAggregateCost({ cells: [q.columns, [7, 1234.56]] }, 7, q.columns)).toBe(1234.56);
        expect(() => readAggregateCost({ cells: [q.columns, [8, 0]] }, 7, q.columns)).toThrow();
        expect(() => readAggregateCost({ cells: [q.columns, [7, "0"]] }, 7, q.columns)).toThrow();
    });
    it("quotes just the chosen city with the same purchase assumptions, including fractional levels", () => {
        const q = selectedCityCostArgs(7, 33, "infra", 1500.5, { aec: true, bda: true, policy: true });
        expect(q.type).toBe("DBCity");
        expect(q.selection_str).toBe("nation:7,#getid=33");
        expect(q.columns).toEqual(["{getid}", "{getnationid}", "{getinfra}",
            "{getbuyinfracost(toInfra:1500.5 forceUrbanization:true forceCFCE:false forceAEC:true forceGSA:false forceBDA:true)}"]);
        const result = (row: (number | string)[]) => ({ cells: [q.columns, row] });
        expect(readSelectedCityCost(result([33, 7, 1000.25, 4567.89]), 7, 33, q.columns)).toEqual({ from: 1000.25, cost: 4567.89 });
        expect(readSelectedCityCost(result([33, 7, 1600.25, 0]), 7, 33, q.columns)).toEqual({ from: 1600.25, cost: 0 });
        expect(() => readSelectedCityCost(result([34, 7, 1000.25, 4567.89]), 7, 33, q.columns)).toThrow();
        expect(() => readSelectedCityCost(result([33, 8, 1000.25, 4567.89]), 7, 33, q.columns)).toThrow();
        expect(() => readSelectedCityCost(result([33, 7, 1000.25, "0"]), 7, 33, q.columns)).toThrow();
        expect(() => readSelectedCityCost({ cells: [q.columns], errors: [{ msg: "Unknown placeholder" }] }, 7, 33, q.columns)).toThrow();
        const land = selectedCityCostArgs(7, 33, "land", 2000.25, { ala: true, gsa: true });
        expect(land.columns).toEqual(["{getid}", "{getnationid}", "{getland}",
            "{getbuylandcost(toLand:2000.25 forceRAPolicy:false forceALA:true forceAEC:false forceGSA:true forceBDA:false)}"]);
    });
    it("retains actual city count and allows a deliberate alternative discount scenario", () => {
        const flags = quoteDiscounts("city", nation, { policy: true, gsa: false });
        expect(cityCostArgs(nation.count, 5, flags)).toEqual({ currentCity: "2", maxCity: "5", manifestDestiny: "true", governmentSupportAgency: "false", domestic_affairs: "true" });
        expect(targetValue("city", "2", 2)).toBeNull();
        expect(targetValue("city", "3.5", 2)).toBeNull();
        expect(targetValue("land", "20001", 2)).toBeNull();
    });
    it("preserves fractional city level and selected identity without coercing it into the integer cost command", () => {
        expect(readGrowthCities({ cells: [GROWTH_CITY_COLUMNS, [33, 7, 1000.25, 900]] }, 7)).toEqual([city]);
        expect(() => readGrowthCities({ cells: [GROWTH_CITY_COLUMNS, [33, 8, 1000.25, 900]] }, 7)).toThrow();
        expect(manualCostArgs("infra", city, 1500, {}).currentInfra).toBe("");
        expect(manualCostArgs("land", city, 2000, {}).currentLand).toBe("900");
        expect(roiArgs("infra", city, 1500)).toEqual({ city: "city/id=33", infraLevel: "1500" });
        expect(roiArgs("infra", city, 1500.1)).toBeNull();
        expect(roiArgs("land", city, 2000.25)).toEqual({ city: "city/id=33", landLevel: "2000.25" });
    });
});
