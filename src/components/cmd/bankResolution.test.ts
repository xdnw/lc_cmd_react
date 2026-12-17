import { describe, expect, it } from "vitest";
import { bankRemedies, econAllianceAccounts } from "./bankResolution";

describe("bank account resolution", () => {
    it("uses only registered ECON accounts and never a corporation snowflake or SELF access", () => {
        expect(econAllianceAccounts({ "11": 0, "22": 1, "33": 0, "44": 0, "123456789012345678": 0 },
            { guild_alliances: [11,22,33], guild_alliances_names: ["Alpha","Beta","Gamma"] })).toEqual([
            { id: "11", label: "Alpha" }, { id: "33", label: "Gamma" }
        ]);
        expect(econAllianceAccounts({ "123456789012345678": 0 }, { guild_alliances: [] })).toEqual([]);
    });
    it("derives only specific access and offshore prerequisites", () => {
        expect(bankRemedies(["MEMBER_CAN_WITHDRAW is disabled. See </settings info:998>"])).toEqual([{kind:"setting",key:"MEMBER_CAN_WITHDRAW",label:"Member withdrawals"}]);
        expect(bankRemedies(["No offshore is setup. See </offshore add:998>"])).toEqual([{kind:"offshore"}]);
        expect(bankRemedies(["You must have the withdraw role to withdraw resources: role","Insufficient steel in alliance bank"])).toEqual([{kind:"roles"}]);
    });
    it("uses the exact locked nation, never a command mention ID or the receiver", () => {
        const text = ["Transfers are temporarily disabled for this account due to an error.",
            "Have a server admin use `/bank unlocktransfers nationorallianceorguild: 92002` in Guild:Offshore(id=123456789012345678)"];
        expect(bankRemedies(text,"987654321098765432")).toEqual([{kind:"unlock",target:"nation:92002"}]);
        expect(bankRemedies([text[0], "Have a server admin use </bank unlocktransfers:1234567890>"])).toEqual([]);
    });
    it("never runs a guild lock remedy in a client guild rather than the offshore server", () => {
        const text = ["There was an error transferring funds (failed to fetch bank stockpile). Please have an admin use `/offshore unlocktransfers nationorallianceorguild: 123456789012345678` in the offshore server (Guild:Offshore(id=987654321098765432))"];
        expect(bankRemedies(text,"123456789012345678")).toEqual([]);
        expect(bankRemedies(text,"987654321098765432")).toEqual([{kind:"unlock",target:"guild:123456789012345678"}]);
    });
    it("offers conversion only with the actual missing nation-deposit account, not an aggregate shortage", () => {
        const negative = "ALLOW_NEGATIVE_RESOURCES is disabled (see `/settings_bank_access allow_negative_resources enabled: true`)";
        expect(bankRemedies(["[Alder Reach](<https://politicsandwar.com/nation/id=92001>) is missing `{steel=20}`. (see `/deposits check nationorallianceorguild: https://politicsandwar.com/nation/id=92001` ).", negative])).toEqual([
            {kind:"setting",key:"ALLOW_NEGATIVE_RESOURCES",label:"Negative resource balances"},{kind:"convert",nation:"92001"}
        ]);
        expect(bankRemedies(["Bank is missing `{steel=20}`.",negative])).toEqual([{kind:"setting",key:"ALLOW_NEGATIVE_RESOURCES",label:"Negative resource balances"}]);
    });
    it("recognizes the banker limit on the banker rather than a transfer receiver", () => {
        expect(bankRemedies(["You ([Northglass](<https://politicsandwar.com/nation/id=92002>)) have hit your transfer limit: `$1,000`"])[0]).toEqual({kind:"limit",nation:"92002"});
    });
});
