import { describe, expect, it } from "vitest";
import { readRequestReview } from "./requestReview";
import type { WebGrantRequest } from "@/lib/apitypes";
import { estimateText, positiveRequestId, readGrantRequests, requestAge, requestDescription, requestResourceEntries, resourceKeys, requestAmountLabel, requestAmountQualifier, requestStatus } from "./requestModel";

const row: WebGrantRequest = {
    id: 1, requesterId: 10, requesterName: "Applicant", receiverId: 12, receiverType: 1, receiverName: "Recipient",
    goal: "Transfer resources", reason: "Upgrade city 15 → 16", estimatedAmount: resourceKeys.map(key => key === "MONEY" ? 500000 : key === "STEEL" ? 14.125 : 0),
    createdAt: 1, status: "PENDING", resolvedAt: 0, resolvedBy: "0", canApprove: true, canReject: true, canRejectSelf: false,
};
describe("grant request projection", () => {
    it("emphasizes the request and exact quantities, not a fabricated common money value", () => {
        expect(requestDescription(row)).toBe(row.reason);
        expect(requestResourceEntries(row)).toEqual([{ key:"MONEY", label:"Money", value:500000 }, { key:"STEEL", label:"Steel", value:14.125 }]);
        expect(estimateText(row)).toBe("Money $500,000, Steel 14.125");
        expect(requestResourceEntries({estimatedAmount:null})).toBeUndefined();
        expect(requestResourceEntries({estimatedAmount:[1]})).toBeUndefined();
    });
    it("distinguishes a stockpile target from estimates and exact requested resources", () => {
        expect(requestAmountLabel({amountLabel:"Stockpile target"})).toBe("Stockpile target");
        expect(requestAmountQualifier({amountLabel:"Stockpile target"})).toBe("Target");
        expect(requestAmountQualifier({amountLabel:"Requested resources"})).toBe("");
        expect(requestAmountQualifier({amountLabel:"Requester estimate"})).toBe("Est.");
        expect(requestAmountLabel({})).toBe("Estimated amount");
        expect(requestStatus("APPROVED")).toBe("Approved");
    });
    it("does not coerce a partial selector/cursor or ambiguously identified rows", () => {
        expect(positiveRequestId("2")).toBe(2);
        expect(positiveRequestId("2abc")).toBeUndefined();
        expect(positiveRequestId("0")).toBeUndefined();
        expect(() => readGrantRequests({ requests:[row,row] })).toThrow();
        expect(readGrantRequests({ requests:[row], nextBefore:1 }).requests[0]).toBe(row);
    });
    it("reports only useful request age without interpreting future timestamps as old", () => {
        expect(requestAge(3600000,7200000)).toBe("1h");
        expect(requestAge(8100000,7200000)).toBe("Now");
        expect(requestAge(0,7200000)).toBe("—");
    });
});

describe("request transfer review", () => {
    const tick = "\x60";
    const body = [
        "**Receiver:** [Recipient](<https://politicsandwar.com/nation/id=12>) | [Alliance](<https://politicsandwar.com/alliance/id=13>)",
        tick + "Funds will be escrowed if blockaded" + tick,
        "**Amount:** " + tick + "{MONEY=16,750,000, STEEL=2,750.125}" + tick + " worth: ~$28,000,000",
        "**Note:** " + tick + "#grant #expire=30d" + tick,
        "**Sender:**",
        "- Nation Account: [Requester](<https://politicsandwar.com/nation/id=10>)",
        "- Unknown funding term: preserve me",
    ].join("\n");
    const message = (description = body) => ({ embeds: [{ title:"Send", description }] });
    it("projects only the reviewed resources, retains the receiver, note and every source term", () => {
        const review = readRequestReview(message());
        expect(review?.entries).toEqual([{ key:"MONEY", label:"Money", value:16750000 },{key:"STEEL",label:"Steel",value:2750.125}]);
        expect(review?.worth).toBe("$28,000,000");
        expect(review?.receiver).toContain("nation/id=12");
        expect(review?.note).toContain("#grant #expire=30d");
        expect(review?.lines.join("\n")).toBe(body);
    });
    it("leaves a whole frame to ordinary rendering if the amount or embed cannot be projected completely", () => {
        expect(readRequestReview(message(body.replace("STEEL=2,750.125","FUTURE=2")))).toBeUndefined();
        expect(readRequestReview(message(body.replace("STEEL=2,750.125","STEEL=oops")))).toBeUndefined();
        expect(readRequestReview(message(body.replace("STEEL=2,750.125","MONEY=2")))).toBeUndefined();
        expect(readRequestReview({...message(), content:"Additional confirmation terms"})).toBeUndefined();
        expect(readRequestReview({embeds:[...message().embeds,{title:"Additional terms",description:"Funding condition"}]})).toBeUndefined();
        expect(readRequestReview({embeds:[{...message().embeds[0],fields:[{name:"Source",value:"Additional account"}]}]})).toBeUndefined();
    });
});
