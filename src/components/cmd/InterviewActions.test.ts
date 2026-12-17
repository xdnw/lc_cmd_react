import { describe, expect, it } from "vitest";
import { interviewBinding, interviewDraftError, interviewReviewBlock } from "./InterviewActions";
import type { CommandActionResult } from "./useCommandExecution";

describe("interview actions", () => {
    it("binds the exact subject to the verified backend argument, not the actor or mentor", () => {
        expect(interviewBinding("room", 92101)).toEqual({ user: "nation:92101" });
        for (const op of ["assign", "self", "unassign"] as const)
            expect(interviewBinding(op, 92101)).toEqual({ mentee: "nation:92101" });
        for (const op of ["find", "mine"] as const)
            expect(interviewBinding(op, 92101)).toEqual({ mentees: "nation:92101" });
        expect(interviewBinding("message", 92101)).toEqual({ nations: "nation:92101" });
        expect(interviewBinding("questions", 92101)).toEqual({});
        expect(interviewBinding("room", 0)).toBeNull();
        expect(interviewDraftError("room", 92101, { user: "" })).toBeTruthy();
        expect(interviewDraftError("room", 92101, { user: "92101" })).toBeTruthy();
        expect(interviewDraftError("assign", 92101, { mentee: "nation:92101", mentor: "92002", force: "true" })).toBeTruthy();
        expect(interviewDraftError("assign", 92101, { mentee: "nation:92101" })).toBeTruthy();
        expect(interviewDraftError("assign", 92101, { mentee: "nation:92101", mentor: "92002" })).toBeUndefined();
    });
    it("accepts the actual replacement review only for the original draft", () => {
        const draft = { mentee: "nation:92101", mentor: "92002" };
        const result = (args: object): CommandActionResult => {
            const raw = { title: "Already has mentor", buttons: [{ label: "Confirm", cmd: JSON.stringify(args) }] };
            return { status: "action", raw, messages: [raw] };
        };
        const review = { "": "interview mentor", ...draft, force: "true" };
        expect(interviewReviewBlock("assign", result(review), draft)).toBeUndefined();
        expect(interviewReviewBlock("assign", result({ ...review, mentee: "nation:92103" }), draft)).toBeTruthy();
        expect(interviewReviewBlock("assign", result({ ...review, mentor: "92001" }), draft)).toBeTruthy();
        expect(interviewReviewBlock("assign", result({ ...review, force: "false" }), draft)).toBeTruthy();
        expect(interviewReviewBlock("self", result({ "": "interview mentee", mentee: draft.mentee, force: "true" }), { mentee: draft.mentee })).toBeUndefined();
    });
});
