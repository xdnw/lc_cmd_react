import { describe, expect, it } from "vitest";
import { channelMention, parseDefenseChannels } from "./defenseChannelChoices";

describe("defense channel choice", () => {
    it("preserves exact string snowflakes and distinguishes eligible, denied and unknown", () => {
        const rows = parseDefenseChannels({ cells: [[], ["<#900000000000000301>", "alerts", true, "https://discord.com/channels/900000000000000000/900000000000000301"], ["<#900000000000000302>", "staff", false], ["<#900000000000000303>", "other", null]], errors: [{row:2,col:2,msg:"Missing role"}] });
        expect(rows.map(row => [row.name, row.canBotTalk])).toEqual([["#alerts", true], ["#staff", false], ["#other", undefined]]);
        expect(channelMention("900000000000000301")).toBe(rows[0].mention);
        expect(rows[0].jumpUrl).toContain("/900000000000000301");
    });
    it("does not accept a permission bit from a denied column", () => {
        expect(parseDefenseChannels({ cells: [[], ["<#900000000000000301>", "alerts", true]], errors: [{col:2,msg:"Missing role"}] })[0].canBotTalk).toBeUndefined();
    });
});
