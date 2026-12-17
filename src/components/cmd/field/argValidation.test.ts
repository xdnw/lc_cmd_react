import { describe, expect, it } from "vitest";
import { validateNumberInput } from "./argValidation";

describe("numeric command arguments", () => {
    it.each([
        ["2.5", "2.5"], ["-2.5", "-2.5"], [".5", "0.5"], ["2.", "2"],
        [" +1,234.56 ", "1234.56"], ["1e3", "1000"], ["1e-3", "0.001"],
        ["1k", "1000"], ["2.5m", "2500000"], ["1,000k", "1000000"],
        ["1,234 + 2", "1236"], ["min(1,234)", "1"], ["max(1, 2)*3", "6"],
    ])("normalizes the complete value %s", (input, output) => {
        expect(validateNumberInput(input, { isFloat: true })).toMatchObject({ isValid: true, normalizedValue: output });
    });

    it.each(["2..5", "-2..5", "5foo", "1e", "1e+", "1,2", "1234,567", "1,,234",
        "1.2,345+2", "12,34+1", "2..5+1", "2..5k", "1kfoo", "1 2", " ", "Infinity", "1e999", "2/0"])(
        "rejects malformed or non-finite %s instead of emitting a prefix",
        input => {
            expect(validateNumberInput(input, { isFloat: true })).toMatchObject({ isValid: false, normalizedValue: "" });
        },
    );

    it("preserves integer arithmetic and rejects fractional literals rather than truncating them", () => {
        expect(validateNumberInput("2.5", { isFloat: false }).isValid).toBe(false);
        expect(validateNumberInput("1e-3", { isFloat: false }).isValid).toBe(false);
        expect(validateNumberInput("2.0", { isFloat: false }).normalizedValue).toBe("2");
        expect(validateNumberInput("1e3", { isFloat: false }).normalizedValue).toBe("1000");
        expect(validateNumberInput("2.5k", { isFloat: false }).normalizedValue).toBe("2500");
        expect(validateNumberInput("5/2", { isFloat: false }).normalizedValue).toBe("2");
    });

    it("keeps optional empty values and validates the normalized result against limits", () => {
        expect(validateNumberInput("", { isFloat: true, min: 1 })).toMatchObject({ isValid: true, normalizedValue: "" });
        expect(validateNumberInput("1k", { isFloat: true, max: 999 }).isValid).toBe(false);
        expect(validateNumberInput("1/2", { isFloat: true, min: 1 }).isValid).toBe(false);
    });
});
