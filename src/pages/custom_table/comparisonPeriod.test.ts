import { LAYOUT_RENDERERS } from "@/lib/layoutRenderers";
import { exactRendererKey } from "./columnRendererBindings";
import { describe, expect, it } from "vitest";
import { resolveLayoutColumnTemplate } from "@/lib/layouts";
import { comparisonPeriodLabel, getComparisonPeriod, refineComparisonColumns, refineComparisonDefinition, recoverComparisonRenderers } from "./comparisonPeriod";

function definition(name: string, values?: Record<string, string>) {
    return { type: "DBAlliance" as const, columns: new Map(resolveLayoutColumnTemplate("DBAlliance", name, values)!.value.map(column =>
        typeof column === "string" ? [column, null] : column)) };
}

describe("applied alliance comparison identity", () => {
    it("recognizes exact expressions and actual period independent of labels and order", () => {
        const source = definition("Asset Change (30d)", { start: "60d", end: "15d" });
        const custom = { ...source, columns: new Map([...source.columns].reverse().map(([key]) => [key, "Renamed"])) };
        const comparison = getComparisonPeriod(custom)!;
        expect(comparison.name).toBe("Asset Change");
        expect(comparison.values).toEqual({ start: "60d", end: "15d" });
        expect(comparisonPeriodLabel(comparison)).toBe("60d ago – 15d ago");
        custom.columns.set("{getnetassetvalue(asset: * start: 60d end: 15d)}", "Custom total");
        const next = refineComparisonColumns(custom, comparison, { start: "90d", end: "0d" })!;
        expect(next.get("{getnetassetvalue(asset: * start: 90d end: 0d)}")).toBe("Custom total");
        expect([...next.values()]).toEqual([...custom.columns.values()]);
        expect(getComparisonPeriod({ ...custom, columns: next })?.values).toEqual({ start: "90d", end: "0d" });
    });

    it("refines tier endpoints without losing exact renderer identity or extra measures", () => {
        const source = definition("City Tier Change (30d)", { baseline: "90d", current: "15d" });
        const keys = [...source.columns.keys()];
        source.columns.set(keys[1], "Custom member heading");
        source.columns.set("{getscore}", "Score");
        const columnRenderers = recoverComparisonRenderers(source.type, source.columns);
        const period = getComparisonPeriod(source)!;
        expect(period.name).toBe("City Tier Change");
        expect(period.values).toEqual({ baseline: "90d", current: "15d" });
        expect(columnRenderers?.[exactRendererKey(keys[1])]).toBe(LAYOUT_RENDERERS.numberWithDeltaFromBaseline);
        const next = refineComparisonDefinition({ ...source, columnRenderers }, period, { baseline: "60d", current: "0d" })!;
        const nextKeys = [...next.columns.keys()];
        expect(next.columnRenderers?.[exactRendererKey(nextKeys[1])]).toBe(LAYOUT_RENDERERS.numberWithDeltaFromBaseline);
        expect(next.columnRenderers?.[exactRendererKey(keys[1])]).toBeUndefined();
        expect(next.columns.get(nextKeys[1])).toBe("Custom member heading");
        expect(next.columns.get("{getscore}")).toBe("Score");
        expect(getComparisonPeriod(next)?.values).toEqual({ baseline: "60d", current: "0d" });
    });

    it("recognizes absolute endpoints and does not label a partly mismatched comparison", () => {
        const source = definition("Retained Investment (30d)", { start: "timestamp:1760000000000", end: "timestamp:1762000000000" });
        expect(getComparisonPeriod(source)?.name).toBe("Retained Investment");
        expect(getComparisonPeriod(source)?.values).toEqual({ start: "timestamp:1760000000000", end: "timestamp:1762000000000" });
        const key = [...source.columns.keys()].find(key => key.includes("geteffectivespendingvalue"))!;
        source.columns.delete(key);
        source.columns.set("{getscore}", "Invest $/member");
        expect(getComparisonPeriod(source)).toBeUndefined();
    });
});
