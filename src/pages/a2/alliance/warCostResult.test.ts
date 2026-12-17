import { describe, expect, it } from "vitest";
import { ALLIANCE_WAR_COLUMNS, readExactWar } from "./allianceWars";
import { isAlreadyReimbursed, isExactReimbursement, reimbursementRecipient, returnedWarLosses, warCostActionFrames } from "./warCostResult";
import type { WebSession } from "@/lib/apitypes";

const report = (name: string, amount: string) => "**" + name + " losses:** (1 nations)\nUnits: ```{SOLDIER=6}```Infra: `$5,000`\n" +
    "Consumption: ```{gasoline=8}```Loot: ```{money=-100}```Buildings: ```{}```Total: ```{money=4900,gasoline=8}```Converted Total: `$" + amount + "`\n";
const exact = JSON.stringify({ war: "7", reimburse: "true", "": "stats_war warcost" });
const guild = (...ids: number[]): WebSession => ({ guild: "123", guild_alliances: ids, expires: 0, delegates_to: 0, fa_server: 0, ma_server: 0 });
const record = readExactWar({ cells: [ALLIANCE_WAR_COLUMNS, [7, 11, 13, 42, 77, 0, 2, 1700000000000, "Alpha", "Beta", 77, 42, "AA 77", "AA 42"]] }, 7)!;

describe("exact-war reimbursement", () => {
    it("recognizes the actual adjacent fenced full costs without interpreting incomplete results as zero", () => {
        const raw = report("Alpha", "14,000") + "\n" + report("Beta", "21,000");
        expect(returnedWarLosses(raw)).toEqual([
            { name: "Alpha", units: "{SOLDIER=6}", infra: "$5,000", consumption: "{gasoline=8}", loot: "{money=-100}", buildings: "{}", total: "{money=4900,gasoline=8}", converted: "$14,000" },
            expect.objectContaining({ name: "Beta", converted: "$21,000" }),
        ]);
        expect(returnedWarLosses(report("Alpha", "14,000"))).toBeNull();
        expect(returnedWarLosses(raw + "unexpected")).toBeNull();
    });

    it("identifies the recorded guild side independently of current affiliation and inspection perspective", () => {
        expect(reimbursementRecipient(record, guild(42))?.id).toBe(11);
        expect(reimbursementRecipient(record, guild(77))?.id).toBe(13);
        expect(reimbursementRecipient(record, guild(42, 77))?.id).toBe(11);
        expect(reimbursementRecipient(record, guild(9))).toBeNull();
        expect(reimbursementRecipient(record, null)).toBeNull();
    });

    it("only retains the exact server-issued reimbursement without synthesizing an action or accepting force/fan-out", () => {
        const other = JSON.stringify({ war: "8", reimburse: "true", "": "stats_war warcost" });
        const force = JSON.stringify({ war: "7", reimburse: "true", force: "true", "": "stats_war warcost" });
        const warInfo = JSON.stringify({ warId: "7", "": "war card" });
        expect(isExactReimbursement(exact, 7)).toBe(true);
        expect(isExactReimbursement(other, 7)).toBe(false);
        expect(isExactReimbursement(force, 7)).toBe(false);
        const messages = [{ embeds: [{ title: "Reimburse: ~$14,000", description: "Type: defensive counter\nAmt: {money=4900,gasoline=8}" }], buttons: [{ cmd: other }, { cmd: exact, label: "Reimburse" }, { cmd: warInfo }, { cmd: exact }] }, { content: "Already reimbursed:\n..." }];
        expect(warCostActionFrames(messages, 7, true)[0].buttons).toEqual([{ cmd: exact, label: "Reimburse" }]);
        expect(warCostActionFrames(messages, 7, false)[0].buttons).toEqual([]);
        expect(warCostActionFrames([{ buttons: [{ cmd: exact }] }], 7, true)[0].buttons).toEqual([]);
        expect(warCostActionFrames([{ content: report("Alpha", "14,000") }], 7, true)).toEqual([{ content: report("Alpha", "14,000") }]);
        expect(isAlreadyReimbursed(messages[1])).toBe(true);
    });
});
