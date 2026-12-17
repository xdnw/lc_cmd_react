import { describe, expect, it } from "vitest";
import { readEstimate } from "./estimateDisplay";

const header = (attack: string, resources = "{GASOLINE=1,234.56, MUNITIONS=20}") =>
    `**${attack}**: Attacker Consumption (worth: ~$12,345.67):\n\`${resources}\`\n`;
const ordinary = "MODERATE_SUCCESS=33.33%\nAttacker losses: - AIRCRAFT=`[2 - 6] (avg:4 worth $13,000)`\nDefender losses: none\n";
describe("calculator presentation grammar", () => {
    it("reads real air and naval force syntax, grouped amounts, exact odds and explicit none", () => {
        const air = readEstimate(header("AIRSTRIKE_AIRCRAFT") + "1200 -> 300\n\n" + ordinary)!;
        expect(air.forces).toEqual([{ unit: "AIRCRAFT", attacker: 1200, defender: 300 }]);
        expect(air.consumption.map(entry => entry.displayValue)).toEqual(["1,234.56", "20"]);
        expect(air.consumptionWorth).toBe("~$12,345.67");
        expect(air.outcomes[0]).toEqual({ outcome: "MODERATE_SUCCESS", percent: "33.33", attacker: [
            { unit: "AIRCRAFT", min: "2", max: "6", avg: 4, worth: "$13,000" },
        ], defender: [] });
        expect(readEstimate(header("NAVAL_AIR") + "10 -> 0\n\n" + ordinary)?.forces[0]).toEqual({ unit: "SHIP", attacker: 10, defender: 0 });
    });
    it("retains only returned outcomes, in success order, without normalizing", () => {
        const text = header("AIRSTRIKE_AIRCRAFT") + "100 -> 100\n\n" +
            ordinary + "\n" + ordinary.replace("MODERATE_SUCCESS=33.33%", "IMMENSE_TRIUMPH=66.66%");
        expect(readEstimate(text)?.outcomes.map(item => [item.outcome, item.percent])).toEqual([
            ["IMMENSE_TRIUMPH", "66.66"], ["MODERATE_SUCCESS", "33.33"],
        ]);
    });
    it("keeps projectile odds absent and reports only an explicit interception chance", () => {
        const text = header("NUKE", "{}") + "\nAttacker losses: - NUKE=`[1 - 1] (avg:1 worth $1,000)`\nDefender losses: none";
        expect(readEstimate(text)?.outcomes[0].outcome).toBeUndefined();
        expect(readEstimate(text)?.interception).toBeUndefined();
        expect(readEstimate(text.replace("Attacker losses:", "Defender has project VITAL_DEFENSE_SYSTEM (25% interception)\nAttacker losses:"))?.interception)
            .toEqual({ project: "Vital Defense System", percent: "25" });
    });
    it("does not produce a partial readout when the grammar is unknown or extra fields occur", () => {
        const text = header("AIRSTRIKE_AIRCRAFT") + "1200 -> 300\n\n" + ordinary;
        for (const malformed of [
            text + "Other consequence: unknown",
            text.replace("33.33%", "unknown"),
            text.replace("DEFENDER", "UNKNOWN") + "\n\n" + ordinary,
            text.replace("GASOLINE=1,234.56", "GASOLINE=unknown"),
            text.replace("1200 -> 300", "1200 remaining"),
            text.replace("AIRCRAFT=`", "UNKNOWN=`"),
        ]) expect(readEstimate(malformed)).toBeUndefined();
    });
});
