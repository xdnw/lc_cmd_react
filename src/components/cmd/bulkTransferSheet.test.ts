import { describe, expect, it } from "vitest";
import { bulkTransferSummary, readTransferAggregate, comparableTransferResource, readBulkTransferResults, parseBulkTransferReceipt, matchedTransferFrames, redundantTransferSummary, transferOutcome } from "./bulkTransferResult";
import { balanceResourceKeys } from "@/pages/balance/withdrawal";
import { REGEX_PATTERN } from "@/lib/regex-patterns";
import { bulkTransferDraftError, bulkTransferInitialValues, prepareBulkTransfer } from "./bulkTransferSheet";

const selected = [{ id: 92001, name: "Same name" }, { id: 92002, name: "Same name" }];

describe("bulk transfer sheet preparation", () => {
    it("exports a real TransferSheet shape and keeps exact checked IDs, not names or visible rows", () => {
        const result = prepareBulkTransfer(selected, { MONEY: "1,000.50", FOOD: "25", COAL: "0" }, "#grant");
        expect(result?.tsv).toBe([
            "nation\tmoney\tfood\tnote",
            "https://politicsandwar.com/nation/id=92001\t1000.5\t25\t#grant",
            "https://politicsandwar.com/nation/id=92002\t1000.5\t25\t#grant",
        ].join("\r\n"));
    });

    it("omits zero and blank resource columns and leaves unspecified notes to the command", () => {
        expect(prepareBulkTransfer(selected.slice(0, 1), { MONEY: "0", STEEL: "1.25" }, "")?.rows).toEqual([
            ["nation", "steel"], ["https://politicsandwar.com/nation/id=92001", 1.25],
        ]);
    });

    it("does not export invalid quantities, empty groups or ambiguous repeated IDs", () => {
        expect(prepareBulkTransfer(selected, { FOOD: "-1" }, "")).toBeNull();
        expect(prepareBulkTransfer(selected, { FOOD: "1.005" }, "")).toBeNull();
        expect(prepareBulkTransfer(selected, { FOOD: "0" }, "")).toBeNull();
        expect(prepareBulkTransfer([], { FOOD: "2" }, "")).toBeNull();
        expect(prepareBulkTransfer([selected[0], selected[0]], { FOOD: "2" }, "")).toBeNull();
        expect(prepareBulkTransfer([{ id: NaN, name: "Bad" }], { FOOD: "2" }, "")).toBeNull();
    });

    it("preserves an independent sheet and supported advanced arguments but not a force or key from a draft", () => {
        expect(bulkTransferInitialValues({ sheet: "sheet:test", nation_account: "nation:92003", force: "true", key: "old" }))
            .toEqual({ sheet: "sheet:test", nation_account: "nation:92003" });
        expect(bulkTransferDraftError({ sheet: "sheet:test" })).toBeUndefined();
        expect(bulkTransferDraftError({ sheet: "sheet:test", force: "true" })).toBeDefined();
        expect(bulkTransferDraftError({ sheet: "sheet:test", key: "stale" })).toBeDefined();
        expect(bulkTransferDraftError({})).toBeDefined();
    });
});

describe("source-shaped transfer outcome attachment", () => {
    const vector = "{ " + balanceResourceKeys.map(key => key === "MONEY" ? 1500 : 0).join(",") + " }";
    it("retains success, escrow and failure statuses; does not count duplicate failure details", () => {
        const file = [
            `https://politicsandwar.com/nation/id=92001\tfalse\t${vector}\tSUCCESS\t"Sent"`,
            `https://politicsandwar.com/nation/id=92003\tfalse\t${vector}\tINSUFFICIENT_FUNDS\t"Not enough funds"`,
            `https://politicsandwar.com/nation/id=92004\tfalse\t${vector}\tESCROWED\t"Escrowed"`,
            `https://politicsandwar.com/alliance/id=91\ttrue\t${vector}\tSENT_TO_ALLIANCE_BANK\t"Sent to alliance"`,
            "https://politicsandwar.com/nation/id=92003\tfalseINSUFFICIENT_FUNDS\t\"Extra failure detail\"",
        ].join("\n");
        const rows = readBulkTransferResults(file);
        expect(rows.map(({ id, kind, status }) => [id, kind, status])).toEqual([
            [92001, "nation", "SUCCESS"], [92003, "nation", "INSUFFICIENT_FUNDS"], [92004, "nation", "ESCROWED"], [91, "alliance", "SENT_TO_ALLIANCE_BANK"],
        ]);
        expect(rows[1].response).toBe("Not enough funds");
        expect(rows[0].requested).toContain("1,500");
    });
    it("labels the source accounting total as requested even for an all-success receipt", () => {
        const content = "Done!\nTotal sent: `{money=1500}` worth: ~$1,500";
        const row = `https://politicsandwar.com/nation/id=92001\tfalse\t${vector}\t`;
        expect(bulkTransferSummary(content, row + `SENT_TO_ALLIANCE_BANK\t"Route failed"`)).toContain("Total requested (processed transfers): `{money=1500}`");
        expect(bulkTransferSummary(content, row + `SUCCESS\t"Sent"`)).toContain("Total requested (processed transfers):");
        expect(bulkTransferSummary(content, "SENT_TO_ALLIANCE_BANK")).toBe(content);
    });
    it("retains the source aggregate and worth independently of failure counts, including grouped decimals", () => {
        const summary = "Summary: `{INSUFFICIENT_FUNDS=6}`\nDone!\nTotal sent: `{MONEY=1,250.5, FOOD=25}` worth: ~$1,400.25";
        expect(readTransferAggregate(summary)).toEqual({ amount: "{MONEY=1,250.5, FOOD=25}", worth: "~$1,400.25" });
        expect(readTransferAggregate(summary + "\nCheck the incomplete route")).toEqual(readTransferAggregate(summary));
        expect(readTransferAggregate(summary.replace("FOOD=25", "unrecognized=25"))).toBeUndefined();
        expect(readTransferAggregate(summary + " unknown estimate")).toBeUndefined();
        expect(readTransferAggregate("Done!\nTotal sent: `{}` worth: ~$0")).toEqual({ amount: "{}", worth: "~$0" });
    });
    it("compares only common scalar units, not formatted amounts or mixed vectors", () => {
        const receipt = (amounts: Record<string, number>[]) => parseBulkTransferReceipt(amounts.map((amount, i) =>
            `https://politicsandwar.com/nation/id=${i + 1}\tfalse\t{ ${balanceResourceKeys.map(key => amount[key] ?? 0).join(",")} }\tSUCCESS\t"Sent"`).join("\n")).rows;
        const scalar = receipt([{ MONEY: 750 }, { MONEY: 1500 }, { MONEY: 50000000 }, {}]);
        const index = comparableTransferResource(scalar)!;
        expect(balanceResourceKeys[index]).toBe("MONEY");
        expect(scalar.map(row => row.vector[index]).sort((a,b) => a-b)).toEqual([0,750,1500,50000000]);
        expect(comparableTransferResource(receipt([{ FOOD: 10 }, { MONEY: 1000 }]))).toBeUndefined();
        expect(comparableTransferResource(receipt([{ FOOD: 10, MONEY: 1000 }]))).toBeUndefined();
        expect(comparableTransferResource(receipt([{ FOOD: 10 }, {}]))).toBe(balanceResourceKeys.indexOf("FOOD"));
    });
    it("consolidates only complete matching recipient embeds and genuine source summaries", () => {
        const file = `https://politicsandwar.com/nation/id=92001\tfalse\t${vector}\tSUCCESS\t"Sent"\nhttps://politicsandwar.com/nation/id=92003\tfalse\t${vector}\tINSUFFICIENT_FUNDS\t"Not enough"\nhttps://politicsandwar.com/nation/id=92003\tfalseINSUFFICIENT_FUNDS\t"- Not enough\n- Another detail"`;
        const frame = { id: "1", content: "", embeds: [{
            title: "Successfully transferred to nation:Alder Reach",
            description: "**Status:** `SUCCESS`\n**To:** [Alder Reach](<https://politicsandwar.com/nation/id=92001>) | [Copper Coast](https://politicsandwar.com/alliance/id=91001)\n**Amount:** `{MONEY=1500}`\n - worth: `$1,500`\n**Note:** `#deposit`\n**Response:** Sent",
        }] };
        const { matched, details } = matchedTransferFrames(file, [frame, { ...frame, id: "warning", content: "Warning" }]);
        expect(matched).toEqual([frame]);
        expect(details.get("nation:92001")).toEqual({ name: "Alder Reach", note: "#deposit", response: "Sent" });
        const allianceFile = file + `\nhttps://politicsandwar.com/alliance/id=92001\ttrue\t${vector}\tSUCCESS\t"Sent"`;
        const allianceFrame = { id: "alliance", content: "", embeds: [{
            title: "Successfully transferred to aa:Copper Coast",
            description: "**Status:** `SUCCESS`\n**To:** [Copper Coast](<https://politicsandwar.com/alliance/id=92001>)\n**Amount:** `{MONEY=1500}`\n - worth: `$1,500`\n**Note:** `#deposit`\n**Response:** Sent",
        }] };
        const mixedDetails = matchedTransferFrames(allianceFile, [frame, allianceFrame]).details;
        expect(mixedDetails.get("nation:92001")?.name).toBe("Alder Reach");
        expect(mixedDetails.get("alliance:92001")?.name).toBe("Copper Coast");
        const receipt = parseBulkTransferReceipt(file);
        expect(receipt.rows[1].detail).toBe("- Not enough\n- Another detail");
        expect(receipt.unmatched).toEqual([]);
        const summary = "Summary: `{INSUFFICIENT_FUNDS=1}`\nDone!\nTotal sent: `{MONEY=1500}` worth: ~$1,500";
        expect(redundantTransferSummary(summary, file)).toBe(true);
        expect(redundantTransferSummary(summary.replace("=1", "=2"), file)).toBe(false);
        expect(redundantTransferSummary(summary + "\nAdditional warning", file)).toBe(false);
        expect(redundantTransferSummary(summary, file + "\nUnmatched warning")).toBe(false);
        expect(parseBulkTransferReceipt(file + "\nUnmatched warning").unmatched).toEqual(["Unmatched warning"]);
        const withIssue = file + "\nhttps://politicsandwar.com/nation/id=8\tfalseINVALID_DESTINATION\t\"- Cannot resolve recipient\"";
        expect(parseBulkTransferReceipt(withIssue).issues).toEqual([{ kind: "nation", id: 8, status: "INVALID_DESTINATION", response: "- Cannot resolve recipient" }]);
        expect(parseBulkTransferReceipt(withIssue).rows).toHaveLength(2);
        expect(redundantTransferSummary(summary.replace("INSUFFICIENT_FUNDS=1", "INSUFFICIENT_FUNDS=1, INVALID_DESTINATION=1"), withIssue)).toBe(true);
        expect(transferOutcome("TURN_CHANGE")).toBe("unconfirmed");
        expect(transferOutcome("OTHER")).toBe("unconfirmed");
        expect(transferOutcome("UNRECOGNIZED")).toBe("unconfirmed");
        expect(transferOutcome("ESCROWED")).toBe("held");
    });
    it("does not mislabel malformed result data or treat failure-detail text as new rows", () => {
        expect(readBulkTransferResults(`https://politicsandwar.com/nation/id=1\ttrue\t${vector}\tSUCCESS\t"Sent"`)).toEqual([]);
        expect(readBulkTransferResults("not an attachment")).toEqual([]);
    });
});

describe("sheet field", () => {
    const pattern = new RegExp(REGEX_PATTERN.SPREADSHEET);
    it("accepts the actual qualified sheet IDs and common copied tab URLs", () => {
        expect(pattern.test("sheet:1x-abc_def#Expenses December")).toBe(true);
        expect(pattern.test("sheet:1x-abc_def,12")).toBe(true);
        expect(pattern.test("https://docs.google.com/spreadsheets/d/1x-abc_def/edit?usp=sharing#gid=123")).toBe(true);
        expect(pattern.test("https://foo.example/sheet")).toBe(false);
    });
});
