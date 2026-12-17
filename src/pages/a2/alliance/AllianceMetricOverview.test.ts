import { describe, expect, it } from "vitest";
import { metricNumber, stockpileSnapshot } from "./AllianceMetricOverview";

describe("alliance overview quantities", () => {
    it("distinguishes missing amounts from actual zero and preserves exact amounts", () => {
        expect(metricNumber(null)).toBeNull();
        expect(metricNumber("")).toBeNull();
        expect(metricNumber("0")).toBe(0);
        expect(metricNumber(1250.75)).toBe(1250.75);
    });

    it("does not claim an empty or missing loot-derived stockpile is zero", () => {
        for (const raw of [undefined, null, {}, "{}"]) {
            expect(stockpileSnapshot(raw, 0)).toMatchObject({ available: false, value: null, entries: [] });
        }
    });

    it("reads resource amounts exactly, and does not present partial malformed maps as complete", () => {
        expect(stockpileSnapshot("{money=4200000.45,steel=1250.75}", 12500432.45)).toMatchObject({
            available: true, value: 12500432.45,
            entries: [{ key: "money", value: 4200000.45 }, { key: "steel", value: 1250.75 }],
        });
        expect(stockpileSnapshot({ money: 1, steel: "invalid" }, 100)).toMatchObject({
            available: false, value: 100, entries: [],
        });
    });
});
