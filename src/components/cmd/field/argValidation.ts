import { calculate } from "@/utils/MathUtil";

export type ValidationState = {
    isValid: boolean;
    error: string;
    note: string;
};

export function validateRegexInput(value: string, filter?: string, filterHelp?: string): ValidationState {
    if (!value || !filter) {
        return { isValid: true, error: "", note: "" };
    }

    const isValid = new RegExp(filter).test(value);
    if (isValid) {
        return { isValid: true, error: "", note: "" };
    }

    return {
        isValid: false,
        error: `Invalid input. Must be ${filterHelp ? `${filterHelp} ` : ""}matching pattern: ${filter}`,
        note: "",
    };
}

// A decimal literal must match in full. In particular parseFloat/parseInt
// accept invalid prefixes (2..5 -> 2, 1k -> 1).
const DECIMAL = /^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function validateNumberInput(
    input: string,
    options: { isFloat: boolean; min?: number; max?: number },
): ValidationState & { normalizedValue: string } {
    if (!input) {
        return { isValid: true, error: "", note: "", normalizedValue: "" };
    }

    const text = input.trim();
    const literal = DECIMAL.test(text);
    try {
        let parsed: number;
        if (literal) {
            parsed = Number(text.replace(/,/g, ""));
            if (!options.isFloat && !Number.isInteger(parsed)) throw new Error("Expected a whole number");
        } else {
            // Keep the established arithmetic, function and magnitude-suffix
            // syntax. A malformed plain literal is not an expression.
            if (!/[()+\-*/%^]/.test(text.replace(/^[+-]/, "")) && !/[kmbt]$/i.test(text)) {
                throw new Error("Invalid number");
            }
            // Commas in function calls separate arguments. Otherwise only
            // remove commas in fully grouped numeric tokens.
            const expression = /[a-z]+\s*\(/i.test(text) ? text : text.replace(/[\d.,]+/g, token => {
                if (!token.includes(",")) return token;
                if (!DECIMAL.test(token)) throw new Error("Invalid number grouping");
                return token.replace(/,/g, "");
            });
            parsed = calculate(expression);
            if (!options.isFloat) parsed = Math.floor(parsed);
        }

        if (Number.isNaN(parsed)) {
            throw new Error("Invalid number");
        }
        if (!Number.isFinite(parsed)) {
            throw new Error("Number is not finite");
        }
        if (options.min != null && parsed < options.min) {
            throw new Error(`Minimum value is ${options.min} but got ${parsed}`);
        }
        if (options.max != null && parsed > options.max) {
            throw new Error(`Maximum value is ${options.max} but got ${parsed}`);
        }

        return {
            isValid: true,
            error: "",
            note: literal ? "" : `${parsed}`,
            normalizedValue: `${parsed}`,
        };
    } catch (err) {
        const message = typeof err === "object" && err !== null && "message" in err
            ? `${err.message}`
            : "Invalid number";
        return {
            isValid: false,
            error: message,
            note: "",
            normalizedValue: "",
        };
    }
}
