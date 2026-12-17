import { describe, expect, it } from "vitest";
import { confirmedBeigeRemoval, listedBeigeReminders } from "./beigeReminderResult";
import { normalizeCommandActionResult } from "@/components/cmd/useCommandExecution";

const fence = "```";
const nation = (id: number, name: string, alliance = "None") =>
    `<https://politicsandwar.com/nation/id=${id}> | ${name.padStart(16)} | ${alliance.padStart(16)}\n${fence}  125 ns | 10m 🕒 | 12 🏙${fence}`;
const head = `**Me**${nation(1, "Me")}\n**Reminders**\n`;
const first = nation(2, "Target", "Allies beige:2h");
const second = nation(3, "Other");
const read = (content: string) => listedBeigeReminders(normalizeCommandActionResult({ content, success: true }), 1);

describe("own beige reminder command result", () => {
    it("reads only the exact rows after the caller header", () => {
        expect(read(head + first + "\n" + second + "\n")).toEqual([
            { id: 2, url: "https://politicsandwar.com/nation/id=2", name: "Target", details: "Allies beige:2h" },
            { id: 3, url: "https://politicsandwar.com/nation/id=3", name: "Other", details: "None" },
        ]);
    });
    it("names removal only for the exact returned target", () => {
        const target = read(head + first)![0];
        const result = (content: string, success = true) => normalizeCommandActionResult({ content, success });
        expect(confirmedBeigeRemoval(result("Removed reminder for <" + target.url + ">\n"), target)).toBe(true);
        expect(confirmedBeigeRemoval(result("Removed reminder for <https://politicsandwar.com/nation/id=3>"), target)).toBe(false);
        expect(confirmedBeigeRemoval(result("No nations selected for removal."), target)).toBe(false);
        expect(confirmedBeigeRemoval(result("Removed reminder for <" + target.url + ">", false), target)).toBe(false);
    });
    it("distinguishes empty list from an error, unrelated URL, wrong owner or incomplete report", () => {
        expect(read("You have no beige reminders set.")).toEqual([]);
        expect(read("No permission.")).toBeUndefined();
        expect(read(first)).toBeUndefined();
        expect(read(head + first + "\n<https://politicsandwar.com/nation/id=4>")).toBeUndefined();
        expect(read(head.replace("id=1", "id=6") + first)).toBeUndefined();
        expect(read(head + nation(1, "Me"))).toBeUndefined();
        expect(read(head + first + "\n" + first)).toBeUndefined();
        expect(listedBeigeReminders(normalizeCommandActionResult({ content: head + first, success: false }), 1)).toBeUndefined();
    });
});
