import { describe, expect, it } from "vitest";
import { decodeNation, NATION_COLUMNS, nationTableArgs, parseNationId } from "./nationModel";

const row = [92001, "Alder Reach", "Mira", 91001, "Copper Coast", 2, 15, 120, 0, 2468.12,
    false, 1, 5, 2, 3, 90000, 4500, 675, 30];

describe("nation destination", () => {
    it("accepts only a single nation ID or game nation link", () => {
        for (const value of ["92001", "nation:92001", "https://politicsandwar.com/nation/id=92001", "nation/id=92001"])
            expect(parseNationId(value)).toBe(92001);
        for (const value of ["", "0", "-1", "2147483648", "*", "AA:92001", "92001,92002", "https://evil.example/nation/id=92001",
            "https://politicsandwar.com/alliance/id=92001", "https://politicsandwar.com/nation/id=92001?x=1"])
            expect(parseNationId(value)).toBeNull();
        expect(nationTableArgs(92001)).toEqual({ type: "DBNation", selection_str: "https://politicsandwar.com/nation/id=92001", columns: NATION_COLUMNS });
    });

    it("decodes only the requested identity and public facts", () => {
        expect(decodeNation({ cells: [NATION_COLUMNS, row] }, 92001)).toMatchObject({
            name: "Alder Reach", allianceId: 91001, score: 2468.12, offensiveWars: 1, offensiveCap: 5,
            defensiveWars: 2, defensiveCap: 3, beige: false, soldiers: 90000,
        });
        expect(() => decodeNation({ cells: [NATION_COLUMNS, row] }, 92002)).toThrow();
        expect(() => decodeNation({ cells: [NATION_COLUMNS, row, row] }, 92001)).toThrow();
        expect(() => decodeNation({ cells: [["getid"], row] }, 92001)).toThrow();
        expect(decodeNation({ cells: [NATION_COLUMNS] }, 92001)).toBeNull();
    });

    it("keeps missing values unknown and preserves zero and protection", () => {
        const partial = [...row];
        partial[3] = 0; partial[4] = "AA:0"; partial[8] = 12; partial[10] = true;
        partial[11] = null as never; partial[15] = 0; partial[17] = null as never;
        expect(decodeNation({ cells: [NATION_COLUMNS, partial], errors: [{ col: 17, msg: "Unavailable" }] }, 92001)).toMatchObject({
            allianceId: 0, alliance: null, rank: 0, vacationTurns: 12, beige: true,
            offensiveWars: null, soldiers: 0, aircraft: null, partial: true,
        });
    });
});
