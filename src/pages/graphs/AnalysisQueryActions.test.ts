import { describe, expect, it } from "vitest";
import { allianceTierHref, explicitProfileIds, profileComparisonPath, profileComparisonState, readProfileComparisonOrigin, tierMissingGroups, tierChartLabels, TIER_GROUP_KEYS } from "@/lib/profileComparisonRoute";
import { explicitAllianceIds, matchComparisonAlliances, matchTierAlliances, tierAllianceIds } from "./AnalysisQueryActions";

describe("comparison series identity", () => {
  it("identifies explicit IDs without interpreting expert selectors", () => {
    expect(explicitAllianceIds("AA:42,7,42")).toEqual([7, 42]);
    expect(explicitAllianceIds(["42", "AA:7"])).toEqual([7, 42]);
    expect(explicitAllianceIds("42,#getscore>100")).toEqual([]);
    expect(explicitAllianceIds("Rose")).toEqual([]);
    expect(explicitAllianceIds("9007199254740992")).toEqual([]);
    expect(explicitAllianceIds("AA:0007,AA:42")).toEqual([7, 42]);
    expect(explicitAllianceIds("AA:0")).toEqual([]);
  });

  it("matches returned labels against the complete requested ID set, independent of order", () => {
    const cells = [["id", "name"], [7, "A"], [42, "B"], [99, "Other"]];
    expect(matchComparisonAlliances([7, 42], ["B", "A", "Other"], cells)).toEqual([42, 7, undefined]);
    expect(matchComparisonAlliances([7, 42], ["A"], [["id", "name"], [7, "A"]])).toEqual([undefined]);
    expect(matchComparisonAlliances([7, 42], ["A"], [["id", "name"], [7, "A"], [42, "A"]])).toEqual([undefined]);
    expect(matchComparisonAlliances([7, 42], ["A", "A"], cells)).toEqual([undefined, undefined]);
  });
});

describe("tier series identity", () => {
  it("resolves applied populations by selector, not result order; keeps expert groups literal", () => {
    const args = { coalition1: "AA:07", coalition2: "AA:42", coalition3: "AA:42,AA:99", coalition4: "AA:7,#cities>10" };
    const cells = [["id", "name"], [99, "C"], [7, "A"], [42, "B"]];
    expect(matchTierAlliances(args, ["AA:42", "AA:7", "AA:42,AA:99", "AA:7,#cities>10", "42", "AA:99"], cells))
      .toEqual({ ids: [42, 7, undefined, undefined, undefined, undefined], labels: ["B", "A", "B + C", "AA:7,#cities>10", "42", "AA:99"] });
    expect(matchTierAlliances(args, ["AA:42,AA:99"], [["id", "name"], [42, "B"]]).labels).toEqual(["B + Alliance #99"]);
    expect(tierAllianceIds("AA:0007,AA:42")).toEqual([7, 42]);
    expect(tierAllianceIds("7,AA:42")).toEqual([]);
  });
});

describe("profile comparison route", () => {
  it("preserves all ten independent alliance groups and refuses overflow or duplicates", () => {
    const selected = Array.from({length: 10}, (_, i) => 91001 + i);
    const href = allianceTierHref(selected)!;
    const args = new URLSearchParams(href.split("?")[1]);
    expect(TIER_GROUP_KEYS.map(key => args.get(key))).toEqual(selected.map(id => "AA:" + id));
    expect(args.get("metric")).toBe("{getNations}");
    expect(args.get("groupBy")).toBe("{getCities}");
    expect(args.get("total")).toBe("True");
    expect(allianceTierHref([...selected, 999])).toBeUndefined();
    expect(allianceTierHref([1, 1])).toBeUndefined();
  });
  it("reports omitted submitted groups and uses count semantics in the ordinary chart label", () => {
    const args = { coalition1: "AA:01", coalition2: "AA:91002", metric: "{getNations}", groupBy: "{getCities}", total: "True" };
    expect(tierMissingGroups(args, ["aa:1"])).toEqual(["AA:91002"]);
    expect(tierMissingGroups(args, ["AA:91002", "aa:1"])).toEqual([]);
    expect(tierChartLabels(args)?.title).toBe("Nations by city count");
  });
  it("keeps units and integral ticks specific to the measure and aggregation", () => {
    const args = { groupBy: "{getCities}", metric: "{getNations}", total: "True" };
    expect(tierChartLabels(args)).toMatchObject({title: "Nations by city count", x: "City count", y: "Nations", count: true, integerY: true});
    expect(tierChartLabels({...args, metric: "{getAircraft}"})).toMatchObject({title: "Total aircraft by city count", y: "Aircraft", count: false, integerY: true});
    expect(tierChartLabels({...args, metric: "{getAircraft}", total: ""})).toMatchObject({title: "Average aircraft by city count", y: "Aircraft per nation", integerY: false});
    expect(tierChartLabels({...args, metric: "{getAvg_infra}"})).toMatchObject({title: "Sum of infrastructure per city by city count", integerY: false});
    expect(tierChartLabels({...args, metric: "{getScore}"}).integerY).toBe(false);
    expect(tierChartLabels({...args, metric: "{getNations}", total: ""})).toMatchObject({count: false, integerY: false});
    expect(tierChartLabels({...args, groupBy: "{getScore}"})).toMatchObject({title: undefined, x: undefined, count: true, integerY: true});
    expect(tierChartLabels({...args, metric: "{getScore}/2"})).toMatchObject({title: undefined, integerY: false});
  });
  it("accepts qualified, exact nation choices and rejects mixed population selectors", () => {
    expect(explicitProfileIds("92001,nation:92002,https://politicsandwar.com/nation/id=92003", "nation")).toEqual([92001,92002,92003]);
    expect(explicitProfileIds("92001,AA:91001", "nation")).toBeUndefined();
    expect(explicitProfileIds("92001,#cities>20", "nation")).toBeUndefined();
    expect(explicitProfileIds("AA:91001,91001", "alliance")).toEqual([91001]);
  });
  it("returns only to actual profile routes, not arbitrary paths", () => {
    const origin = { kind: "alliance" as const, id: 91001, name: "Copper Coast" };
    expect(readProfileComparisonOrigin(profileComparisonState(origin))).toEqual(origin);
    expect(profileComparisonPath(origin)).toBe("/alliance/91001");
    expect(readProfileComparisonOrigin({profileComparisonOrigin: { ...origin, id: -1 }})).toBeUndefined();
    expect(readProfileComparisonOrigin({profileComparisonOrigin: { ...origin, kind: "https://external.invalid" }})).toBeUndefined();
  });
});
