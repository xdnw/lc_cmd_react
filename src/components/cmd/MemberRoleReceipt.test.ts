import { describe, it, expect } from "vitest";
import { memberRoleResult } from "./MemberRoleReceipt";
import type { CommandActionResult } from "./useCommandExecution";

const result = (content: string): CommandActionResult => ({
    status: "output", raw: { content }, messages: [{ content }],
});
describe("manual role receipt", () => {
    it("does not equate the server queue receipt with settlement", () => {
        const queued = result("Mira: Added role to member\nRowan: Added role to member");
        expect(memberRoleResult(queued, false, true, "Mira")).toBe("Pending");
        expect(memberRoleResult(queued, true, true, "Mira")).toBe("Added");
        expect(memberRoleResult(queued, undefined, true, "Mira")).toBe("Unable to verify");
        expect(memberRoleResult(queued, false, true, "Mira", false)).toBe("Unable to verify");
        expect(memberRoleResult(queued, false, true, "Other")).toBe("Unable to verify");
    });
    it("keeps the requested no-op and observed removal distinct", () => {
        const queued = result("Mira: Removed role from member");
        expect(memberRoleResult(queued, true, false, "Mira")).toBe("Pending");
        expect(memberRoleResult(queued, false, false, "Mira")).toBe("Removed");
        expect(memberRoleResult(result("Mira already has the role"), true, true, "Mira", true, true)).toBe("Already present");
        expect(memberRoleResult(result("Mira does not have the role"), false, false, "Mira", true, false)).toBe("Already absent");
    });
    it("recognizes the single assignable command receipt without treating a denial as queued", () => {
        expect(memberRoleResult(result("Added R:Recruit(401) to M:Mira(201)"), false, true, "Mira", true, undefined, true)).toBe("Pending");
        expect(memberRoleResult(result("No permission to assign Recruit"), false, true, "Mira", true, undefined, true)).toBe("Unable to verify");
        expect(memberRoleResult(result("Added R:Recruit(401) to M:Mira(201)"), false, true, "Mira")).toBe("Unable to verify");
    });
});
