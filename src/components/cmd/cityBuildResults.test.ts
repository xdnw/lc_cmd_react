import { describe, expect, it } from "vitest";
import { exportCityBuildJson, groupedImprovementJson, parseCityBuildInput } from "./cityBuildInputUtils";
import { buildOriginalMatches, formatBuildCityRange, matchingBuildSource, returnedBuildCategories, returnedBuildPolicy, returnedBuildAddEffect, returnedBuildNation, returnedCityBuilds, returnedCityRevenue, sameBuildCounts } from "./cityBuildResults";
import { parseCityRangePairs, serializeCityRangePairs } from "./cityRangesValue";
const json = exportCityBuildJson([{ key:"imp_bank",value:"4" }, { key:"imp_nuclearpower",value:"1" }]);
const fenced = "```json\n" + json + "\n```";
describe("city build results", () => {
    it("reads the inspected nation name from GetBuild, not guessed from the city", () => {
        expect(returnedBuildNation([{ content: "Alder Reach has 2 unique builds in 15 cities:" }])).toBe("Alder Reach");
        expect(returnedBuildNation([{ content: "No city builds found" }])).toBeUndefined();
    });
    it("reads strict full exports and exact previous links in each group", () => {
        const groups = returnedCityBuilds([{ embeds: [
            { title:"2 cities",description:"[1](https://politicsandwar.com/city/id=1),[2](https://politicsandwar.com/city/id=2)" + fenced },
            { title:"1 city",description:"[3](https://politicsandwar.com/city/id=3)" + fenced },
        ] }], "build get");
        expect(groups.map(g => g.cityIds)).toEqual([["1","2"],["3"]]);
        expect(groups[0].json).toBe(json);
        expect(returnedCityBuilds([{ content:"### 1 cities:\nhttps://politicsandwar.com/city/id=1" + fenced + "\n### 1 cities:\nhttps://politicsandwar.com/city/id=2" + fenced }], "build get").map(g=>g.cityIds)).toEqual([["1"],["2"]]);
        expect(returnedCityBuilds([{ content: fenced }], "build get")).toEqual([]);
    });
    it("only puts fully represented GetBuild groups on demand", () => {
        const frame = {
            content: "Alder Reach has 1 unique builds in 2 cities:",
            embeds: [{ title: "2 cities", description: "([1](https://politicsandwar.com/city/id=1),[2](https://politicsandwar.com/city/id=2))" + fenced }],
        };
        const matches = (messages: typeof frame[]) => buildOriginalMatches(messages, "build get", returnedCityBuilds(messages, "build get"));
        expect(matches([frame])).toBe(true);
        expect(matches([{ ...frame, content: frame.content + " Warning: city data incomplete" }])).toBe(false);
        expect(matches([{ ...frame, embeds: [{ ...frame.embeds[0], description: frame.embeds[0].description + "\nWarning: review the city" }] }])).toBe(false);
        expect(matches([{ ...frame, embeds: [{ ...frame.embeds[0], title: "3 cities" }] }])).toBe(false);
    });
    it("keeps assignment conditions and does not conceal a server action in a duplicate export", () => {
        const body = "1. Ensure you have the following resources:\n```{MONEY=1,850,000, STEEL=64}```\n2. Go to <https://politicsandwar.com/city/improvements/bulk-import/>\n3. Copy the following build:\n" +
            fenced + "\n4. If you are missing any resources or money, obtain them and try again";
        const message = { embeds: [{ title: "Build", description: body }] };
        const builds = returnedCityBuilds([message], "build assign");
        expect(builds[0].instructions).toContain("If you are missing any resources or money");
        expect(buildOriginalMatches([message], "build assign", builds)).toBe(true);
        expect(buildOriginalMatches([{ ...message, buttons: [{ label: "Grant", cmd: "grant" }] }], "build assign", builds)).toBe(false);
    });
    it("retains actual conversion resources and instructions, not the JSON twice", () => {
        const body = "1. Resources:\n```{money:1000}```\n2. Copy build:\n" + fenced + "\n3. Submit import.";
        const result = returnedCityBuilds([{ embeds:[{ title:"Build", description:body }] }], "build assign");
        expect(result[0].instructions).toContain("{money:1000}");
        expect(result[0].instructions).toContain("Submit import");
        expect(result[0].instructions).not.toContain(json);
    });
    it("retains categories but omits ambiguous min-min ranges from an older backend", () => {
        expect(returnedBuildCategories([{ content:"**Build Categories**:\n**war**:\n- 10-10\n**peace**:\n- 1-1\n" }])).toEqual([
            { name: "war", ranges: [] }, { name: "peace", ranges: [] },
        ]);
    });

    it("shows exact returned inclusive tiers, singleton and open-ended bounds", () => {
        const categories = returnedBuildCategories([{ content:"**Build Categories**:\n**growth**:\n- 10-19\n- 20-2147483647\n**war**:\n- 1-1\n" }]);
        expect(categories).toEqual([
            { name: "growth", ranges: [{ min: 10, max: 19 }, { min: 20, max: 2147483647 }] },
            { name: "war", ranges: [{ min: 1, max: 1 }] },
        ]);
        expect(categories[0].ranges.map(formatBuildCityRange)).toEqual(["c10–19", "c20+"]);
        expect(formatBuildCityRange(categories[1].ranges[0])).toBe("c1");
    });

    it("does not invent tiers from malformed or inverted range lines", () => {
        expect(returnedBuildCategories([{ content:"**Build Categories**:\n**growth**:\n- 10-19\n**war**:\n- 20-10\n- 1-1\n" }])).toEqual([
            { name: "growth", ranges: [{ min: 10, max: 19 }] },
            { name: "war", ranges: [] },
        ]);
        expect(returnedBuildCategories([{ content:"No permission: Requires MEMBER" }])).toEqual([]);
    });
    it("keeps exact conversion resource map, purchase requirements and actual game import", () => {
        const body = "1. Ensure you have the following resources:\n```{MONEY=1,850,000, STEEL=64}```\n" +
            "2. (to buy) Enter @1800 infra in <https://politicsandwar.com/city/id=123>\n" +
            "3. Go to <https://politicsandwar.com/city/improvements/bulk-import/>\n4. Copy the following build:\n" +
            fenced + "\n5. Check the checkbox and click the submit import button\n7. Repurchase military units.";
        const target = returnedCityBuilds([{ embeds: [{ title: "Build", description: body }] }], "build assign")[0];
        expect(target.conversionResources).toBe("{MONEY=1,850,000, STEEL=64}");
        expect(target.importUrl).toBe("https://politicsandwar.com/city/improvements/bulk-import/");
        expect(target.instructions).toContain("Enter @1800 infra");
        expect(target.instructions).toContain("Repurchase military units");
        expect(target.instructions).not.toContain("Copy the following build");
    });

    it("reuses an optimizer export with its reported estimate and metrics, not a grant command", () => {
        const body = fenced + "\n Disease: 1.2\n Pollution: 50\n Crime: 0\n Commerce: 70/100\n Population: 120000\n Click Grant to request a grant";
        const result = returnedCityBuilds([{ embeds: [{ title: "$321,000 / day", description: body }] }], "city optimalbuild");
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ json, cityIds: [], dailyEstimate: "$321,000 / day" });
        expect(result[0].metrics).toContainEqual({ label: "Population", value: "120000" });
        expect(result[0].metrics?.some(metric => metric.label.includes("Grant"))).toBe(false);
        expect(returnedCityBuilds([{ content: "$321,000 / day\n" + body }], "city optimalbuild")[0].dailyEstimate).toBe("$321,000 / day");
        expect(returnedCityBuilds([{ content: "The bot failed to resolve an optimalbuild." }], "city optimalbuild")).toEqual([]);
    });

    it("only compares against the inspected city or the same conversion nation", () => {
        const source = { cityId: "123", nation: "92001", json };
        expect(matchingBuildSource(source, "build assign", "92001")).toBe(source);
        expect(matchingBuildSource(source, "build assign", "92002")).toBeUndefined();
        expect(matchingBuildSource(source, "build assign")).toBeUndefined();
        expect(matchingBuildSource(source, "city optimalbuild", undefined, "city/id=123{imp_bank:0}")).toBe(source);
        expect(matchingBuildSource(source, "city optimalbuild", undefined, "city/id=456")).toBeUndefined();
        expect(matchingBuildSource(source, "city optimalbuild", undefined, json)).toBeUndefined();
    });

    it("recognizes only an evaluated city revenue quote with actual usable settings", () => {
        const body = "Daily city revenue " + fenced + "\n```{MONEY=21,000, ALUMINUM=-2}```\nConverted total: $24,000\nAge: 210\nLand: 2,200.25\n**UNPOWERED**";
        expect(returnedCityRevenue([{ content: body }])).toMatchObject({
            json, total: 24000, age: 210, land: 2200.25, resourceMap: "{MONEY=21,000, ALUMINUM=-2}", powered: false,
        });
        // Actual AMessageBuilder.append concatenates the two fences and total.
        const contiguous = "Daily city revenue " + fenced + "```{MONEY=21,000, ALUMINUM=-2}```Converted total: $24,000\nAge: 210\nInfra (damaged): 1,250\nLand: 2200";
        expect(returnedCityRevenue([{ content: contiguous }])).toMatchObject({
            json, total: 24000, age: 210, land: 2200, resourceMap: "{MONEY=21,000, ALUMINUM=-2}", damagedInfra: 1250,
        });
        expect(returnedCityRevenue([{ content: body.replace("Age: 210", "Age: 0") }])).toBeUndefined();
        expect(returnedCityRevenue([{ content: body + "\n- Add a `land` key to the json to specify city land amount" }])).toBeUndefined();
        expect(returnedCityRevenue([{ content: "Converted total: $24,000\nAge: 210\nLand: 2200" }])).toBeUndefined();
    });
    it("retains additional city quote metrics and does not collapse unmatched source output", () => {
        const body = "Daily city revenue " + fenced + "```{MONEY=21,000, ALUMINUM=-2}```Converted total: $24,000\n**UNPOWERED**\nAge: 210\nInfra (damaged): 1250\nLand: 2200\nPopulation: 110000\nCommerce: 60\ncrime: .50\ndisease: 1.20\npollution: 25\nNuked: 2d ago";
        expect(returnedCityRevenue([{ content: body }])).toMatchObject({
            originalMatches: true,
            metrics: [
                { label: "Population", value: "110000" },
                { label: "Commerce", value: "60" },
                { label: "Crime", value: ".50" },
                { label: "Disease", value: "1.20" },
                { label: "Pollution", value: "25" },
                { label: "Nuked", value: "2d ago" },
            ],
        });
        expect(returnedCityRevenue([{ content: body + "\nWarning: check the chosen city." }])?.originalMatches).toBe(false);
        expect(returnedCityRevenue([{ content: body }, { content: "Additional conditions" }])?.originalMatches).toBe(false);
        expect(returnedCityRevenue([{ content: body, files: { "notes.txt": "conditions" } }])?.originalMatches).toBe(false);
    });

    it("checks stale city composition without mistaking age and land for building counts", () => {
        expect(sameBuildCounts(json, JSON.stringify({ ...JSON.parse(json), age: 120, land: 1800 }))).toBe(true);
        expect(sameBuildCounts(json, JSON.stringify({ ...JSON.parse(json), imp_bank: 3 }))).toBe(false);
        expect(sameBuildCounts(json, "city/id=123")).toBe(false);
    });

    it("does not turn an arbitrary grouped export's land or age into an all-city target", () => {
        const grouped = groupedImprovementJson(JSON.stringify({ ...JSON.parse(json), land: 3600, age: 220 }));
        expect(JSON.parse(grouped)).toEqual(JSON.parse(json));
    });

    it("exports valid strict JSON with derived total and retains shorthand", () => {
        const parsed = parseCityBuildInput("{infra:1000,mmr:0250,bank:2}");
        expect(parsed.error).toBeUndefined();
        const build = JSON.parse(exportCityBuildJson(parsed.modifiers));
        expect(build).toMatchObject({ infra_needed:1000, imp_total:9, imp_bank:2,imp_factory:2,imp_hangars:5,imp_barracks:0,imp_drydock:0 });
        expect(build).not.toHaveProperty("land");
        expect(parseCityBuildInput("{imp_bank:1.5}").error).toBeTruthy();
    });
});

describe("build policy", () => {
    it("retains exact minimum identities without assuming legacy maxima", () => {
        expect(returnedBuildPolicy([{ content: "**Build Categories**:\n**war**:\n- 1-1\n- 10-10\n" }])).toEqual([
            { name: "war", ranges: [{ min: 1, max: undefined }, { min: 10, max: undefined }] },
        ]);
        expect(returnedBuildPolicy([{ content: "**Build Categories**:\n" }])).toEqual([]);
        expect(returnedBuildPolicy([{ content: "No permission" }])).toBeUndefined();
    });

    it("distinguishes a replaced minimum from an overlapping retained range after add", () => {
        const body = "Added build: " + fenced +
            "\n- Overlaps with (category, min-city, max-city) growth 10 19. Use /build delete to delete it." +
            "\n- Overlaps with (category, min-city, max-city) growth 20 2147483647. Use /build delete to delete it.";
        expect(returnedBuildAddEffect([{content:body}], "Growth", "c10-25")).toEqual({
            overlaps: [{min:10,max:19,replaced:true}, {min:20,max:2147483647,replaced:false}],
            ranges: [{min:10,max:25}],
        });
        expect(returnedBuildAddEffect([{content:"No permission"}], "Growth", "c10-25")).toBeUndefined();
    });

    it("preserves singleton, inclusive and open-ended city ranges in one command", () => {
        const pairs = parseCityRangePairs("c5,c10-19,c20+");
        expect(pairs).toEqual([[5,5],[10,19],[20,null]]);
        expect(serializeCityRangePairs(pairs!)).toBe("c5-5,c10-19,c20+");
        expect(parseCityRangePairs("c10-2")).toBeUndefined();
        expect(serializeCityRangePairs([[5,4]])).toBe("");
        expect(serializeCityRangePairs([[5,8],[null,null]])).toBe("");
    });
});
