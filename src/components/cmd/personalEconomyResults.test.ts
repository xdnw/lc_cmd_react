import { describe, expect, it } from "vitest";
import { grantDefaultValue, grantHasCost, grantTemplateAccess, grantReviewBlock, returnedGrantInfo, returnedGrantTemplates, returnedStockpile, returnedFailedTransferAmount } from "./personalEconomyResults";

import { managementList, templateDefinition, templateDetail, templateEditDraft, templateGoal, templateIdentity, templateStatus, templatePolicy } from "./grantTemplateManagementModel";
const stockpileBody = " ```Resource   | Amount\n-----------+--------\nMONEY      | 1,234\n```\n**Total**: worth ~$1,234\n```{MONEY=1,234, GASOLINE=10}```";
const stockpileFrame = (description: string) => [{ embeds: [{ title: "Alder Reach stockpile", description }] }];
describe("own economy source result", () => {
    it("reads exact maps independently rather than the fancy value or deposit balance", () => {
        expect(returnedStockpile(stockpileFrame(stockpileBody + "\nMissing Warchest:\n```{MUNITIONS=2,500.25}```\nExcess Warchest:\n```{MONEY=1,000}```"))).toEqual({
            title: "Alder Reach stockpile", worth: "worth ~$1,234", stockpile: { money: 1234, gasoline: 10 },
            missing: { munitions: 2500.25 }, excess: { money: 1000 },
        });
    });
    it("discloses only a complete matching stockpile table and preserves extra frames", () => {
        const matching = stockpileBody.replace("-----------+--------", "-----------+-----------------+").replace("MONEY      | 1,234", "MONEY      | 1,234\nGASOLINE   | 10");
        expect(returnedStockpile(stockpileFrame(matching))?.originalMatches).toBe(true);
        expect(returnedStockpile(stockpileFrame(stockpileBody))?.originalMatches).toBeUndefined();
        expect(returnedStockpile(stockpileFrame(matching.replace("GASOLINE   | 10", "GASOLINE   | 11")))?.originalMatches).toBeUndefined();
        expect(returnedStockpile([...stockpileFrame(matching), { content: "Additional conditions" }])?.originalMatches).toBeUndefined();
    });
    it("keeps absent comparison unknown and one-sided comparison zero for the other direction", () => {
        expect(returnedStockpile(stockpileFrame(stockpileBody))?.missing).toBeUndefined();
        expect(returnedStockpile(stockpileFrame(stockpileBody + "\nMissing Warchest:\n```{FOOD=4}```"))?.excess).toEqual({});
    });
    it("does not treat a denied or malformed stockpile as holdings", () => {
        expect(returnedStockpile([{ content: "No stockpile found for Alder Reach" }])).toBeUndefined();
        expect(returnedStockpile(stockpileFrame(stockpileBody.replace("GASOLINE=10", "GASOLINE=unknown")))).toBeUndefined();
    });
    it("retains role groups, terms and the backend's unusual tax_id delimiter", () => {
        expect(returnedGrantTemplates([{ content: "### Grant Others:\n- STAFF | PROJECT | MANIFEST_DESTINY\n### Grant Self:\n- NEXTCITY | CITYtax_id=10 | c1-20\n### No Access:\n- OTHER | LAND\n" }])).toEqual([
            { name: "STAFF", type: "PROJECT", access: "Grant Others", terms: "| MANIFEST_DESTINY".replace(/^\|\s*/, "") },
            { name: "NEXTCITY", type: "CITY", access: "Grant Self", terms: "tax_id=10 | c1-20" },
            { name: "OTHER", type: "LAND", access: "No Access", terms: "" },
        ]);
        expect(returnedGrantTemplates([{ content: "No templates found" }])).toBeUndefined();
    });
    it("uses actual receiver info with separate cost and blocking requirements", () => {
        const frames = [{ embeds: [{ title: "NEXTCITY", description:
            "Name: `NEXTCITY`\nType: `CITY`\nAllowed: `*`\nCost: `{MONEY=42,000,000}`\nErrors:\n- Cannot buy a city\nWarnings:\n- Review policy\nInstructions:\n>>> Buy your next city\n" }] }];
        expect(returnedGrantInfo(frames, "NEXTCITY", "CITY")).toEqual({
            cost: { money: 42000000 }, errors: "- Cannot buy a city", warnings: "- Review policy", instructions: ">>> Buy your next city",
        });
        expect(returnedGrantInfo(frames, "SOMEOTHERGRANT", "CITY")).toBeUndefined();
    });
    it("only offers a Warchest template with the corrected direct-delivery info contract", () => {
        const base = "Name: \x60WAR_RESERVE\x60\nType: \x60WARCHEST\x60\nAllowance per city: \x60{GASOLINE=100, MUNITIONS=150}\x60\nRequested per city: \x60{GASOLINE=100, MUNITIONS=150}\x60\n";
        const markers = "Track days: 7\nTransfer mode: direct (no escrow)\n";
        const frame = (body: string) => [{ embeds: [{ title: "WAR_RESERVE", description: body }] }];
        const info = returnedGrantInfo(frame(base + markers + "Cost: \x60{GASOLINE=2,000, MUNITIONS=3,000}\x60\n"), "WAR_RESERVE", "WARCHEST");
        expect(info?.requestedPerCity).toEqual({ gasoline: 100, munitions: 150 });
        expect(info?.cost).toEqual({ gasoline: 2000, munitions: 3000 });
        expect(returnedGrantInfo(frame(base + markers + "Cost: \x60{}\x60\n"), "WAR_RESERVE", "WARCHEST")?.cost).toEqual({});
        expect(returnedGrantInfo(frame(base + markers + "Cost: \x60{GASOLINE=2,000}\x60\nErrors:\n- Blockaded\n"), "WAR_RESERVE", "WARCHEST")?.errors).toBe("- Blockaded");
        expect(returnedGrantInfo(frame(base + "Cost: \x60{GASOLINE=2,000}\x60\n"), "WAR_RESERVE", "WARCHEST")).toBeUndefined();
        expect(returnedGrantInfo(frame(base + markers + "Cost: \x60{GASOLINE=not-a-number}\x60\n"), "WAR_RESERVE", "WARCHEST")).toBeUndefined();
    });
    it("accepts the exact server-bound Warchest default, not additional or changed funding scope", () => {
        const row = { name: "WAR_RESERVE", type: "WARCHEST", access: "Grant Self" as const, terms: "" };
        const values = { template: row.name, receiver: "42" };
        const description = "Name: \x60WAR_RESERVE\x60\nType: \x60WARCHEST\x60\nAllowance per city: \x60{GASOLINE=100, MUNITIONS=150}\x60\nRequested per city: \x60{GASOLINE=100, MUNITIONS=150}\x60\nTransfer mode: direct (no escrow)\nCost: \x60{GASOLINE=2,000, MUNITIONS=3,000}\x60\n";
        const review = (fields: Record<string, string>) => {
            const raw = { embeds: [{ title: "Send grant: WAR_RESERVE", description }],
                buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": "grant_template send", ...values, force: "true", ...fields }) }] };
            return { status: "action" as const, raw, messages: [raw] };
        };
        expect(grantReviewBlock(row, review({ customValue: "{GASOLINE=100,MUNITIONS=150}" }), values)).toBeUndefined();
        expect(grantReviewBlock(row, review({ customValue: "{GASOLINE=101,MUNITIONS=150}" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({ customValue: "{GASOLINE=100,MUNITIONS=150}", receiver: "43" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({ customValue: "{GASOLINE=100,MUNITIONS=150}", escrowMode: "ALWAYS" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({}), values)).toBeTruthy();
    });
});


describe("personal and selected-member growth grants", () => {
    const row = { name: "UPGRADE", type: "INFRA", access: "Grant Others" as const, terms: "#cities>10,tax_id=receiver | @2,250 | new_cities=true" };
    it("uses the configured numeric goal, not a filter or a player calculator", () => {
        expect(grantDefaultValue(row)).toBe("2250");
        expect(grantDefaultValue({ ...row, type: "LAND", terms: "@1,900" })).toBe("1900");
        expect(grantDefaultValue({ ...row, type: "RAWS", terms: "tax_id=4 | 7d" })).toBe("7");
        expect(grantDefaultValue({ ...row, type: "PROJECT", terms: "SPACE_PROGRAM" })).toBe("");
        expect(grantDefaultValue({ ...row, type: "BUILD", terms: "MMR=5553" })).toBe("");
    });
    it("can use other-role templates for own goals but not self-role templates for other recipients", () => {
        expect(grantTemplateAccess(row, true)).toBe(true);
        expect(grantTemplateAccess(row, false)).toBe(true);
        expect(grantTemplateAccess({ ...row, access: "Grant Self" }, true)).toBe(true);
        expect(grantTemplateAccess({ ...row, access: "Grant Self" }, false)).toBe(false);
        for (const access of ["Disabled", "No Access"] as const) expect(grantTemplateAccess({ ...row, access }, true)).toBe(false);
    });
    const frame = (type: string, terms: string, cost: string) => [{
        embeds: [{ title: row.name, description: "Name: `UPGRADE`\nType: `" + type + "`\n" + terms + "Cost: `" + cost + "`\n" }],
    }];
    it("reads fixed and partial grants including the backend's missing line breaks", () => {
        expect(returnedGrantInfo(frame("PROJECT", "Project: `SPACE_PROGRAM`", "{MONEY=1,000, STEEL=20}"), row.name, "PROJECT")?.cost).toEqual({ money: 1000, steel: 20 });
        const research = returnedGrantInfo(frame("RESEARCH", "Research: `{GROUND_CAPACITY=5}` (from zero)", "{MONEY=200}"), row.name, "RESEARCH");
        expect(research?.cost).toEqual({ money: 200 });
        expect(research?.fixedGoal).toBe("{GROUND_CAPACITY=5} (from zero)");
        expect(returnedGrantInfo(frame("INFRA", "Tax account: `receiver`\nAmount: `2100.0`", "{MONEY=500}"), row.name, "INFRA")?.taxAccount).toBe("receiver");
        expect(returnedGrantInfo(frame("LAND", "Amount granted: `1900`", "{}"), row.name, "LAND")?.cost).toEqual({});
        expect(grantHasCost(returnedGrantInfo(frame("LAND", "", "{}"), row.name, "LAND"))).toBe(false);
        expect(returnedGrantInfo(frame("BUILD", "", "{MONEY=100, STEEL=-20}"), row.name, "BUILD")?.cost).toEqual({ money: 100 });
    });
    it("rejects a changed receiver, target, hard requirement or zero grant in the actual confirmation", () => {
        const values = { template: row.name, receiver: "nation:92003", customValue: "2100", expire: "30d" };
        const review = (fields: Record<string, string>, cost = "{MONEY=500}", extra = "") => {
            const raw = { embeds: [{ title: "Send grant: UPGRADE", description: "Name: `UPGRADE`\nType: `INFRA`\nCost: `" + cost + "`\n" + extra }],
                buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": "grant_template send", ...values, force: "true", ...fields }) }] };
            return { status: "action" as const, raw, messages: [raw] };
        };
        expect(grantReviewBlock(row, review({}), values)).toBeUndefined();
        expect(grantReviewBlock(row, review({ receiver: "nation:92002" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({ customValue: "2250" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({ expire: "1d" }), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({}, "{}"), values)).toBeTruthy();
        expect(grantReviewBlock(row, review({}, "{MONEY=500}", "Errors:\n- Already granted\n"), values)).toBeTruthy();
    });
});

describe("grant template management source contracts", () => {
    const row = { name: "NEXTCITY", type: "CITY", access: "No Access" as const, terms: "#cities>5,tax_id=receiver | c6-20" };
    it("distinguishes unknown inaccessible status from enabled and disabled lists", () => {
        expect(templateStatus(row)).toBe("Unknown");
        expect(templateStatus(row, new Set([templateIdentity(row)]))).toBe("Enabled");
        expect(templateStatus(row, new Set())).toBe("Disabled");
        expect(templateStatus({...row, access: "Grant Self"})).toBe("Enabled");
        expect(templateGoal(row)).toEqual({ goal: "Cities 6–20", restrictions: "#cities>5 · Receiver tax account" });
        expect(managementList({status: "output", raw: {}, messages: [{ embeds: [{title: "No Templates Found", description: "No templates found for all categories"}]}]})).toEqual([]);
        expect(managementList({status: "output", raw: {}, messages: [{ content: "Permission denied" }]})).toBeUndefined();
    });
    it("reads only matching detail and the actual double-backtick definition", () => {
        const detail = "Disabled: enable with /grant_template enable\nName: `NEXTCITY`\nType: `CITY`\nAllowed: `*`\n";
        expect(templateDetail([{ embeds: [{ title: "NEXTCITY", description: detail }] }], row)).toBe(detail);
        expect(templateDetail([{ embeds: [{ title: "OTHER", description: detail }] }], row)).toBeUndefined();
        const literal = "/grant_template create city name: NEXTCITY allowedrecipients: https://politicsandwar.com/alliance/id=1 mincity: 6 maxcity: 20";
        expect(templateDefinition([{ content: "### Edit Command\n``" + literal + "``" }])).toBe(literal);
        expect(templateEditDraft(literal, row)?.values).toMatchObject({ name: "NEXTCITY", allowedRecipients: "https://politicsandwar.com/alliance/id=1", minCity: "6", maxCity: "20" });
        expect(templateEditDraft(literal + " force: true", row)).toBeUndefined();
        expect(templateEditDraft(literal.replace("NEXTCITY", "OTHER"), row)).toBeUndefined();
        expect(templateEditDraft(literal + " unknown: value", row)).toBeUndefined();
    });
    it("presents source-shaped type targets and terms without inventing absent restrictions", () => {
        expect(templateGoal({...row, type: "INFRA", terms: "#cities>=15,tax_id=receiver #expire=7d | @2,250 | new_cities=true"}))
            .toEqual({goal: "Infrastructure ≤ 2,250", restrictions: "#cities>=15 · Receiver tax account · Expiry 7d · New cities only"});
        expect(templateGoal({...row, type: "PROJECT", terms: "SPACE_PROGRAM"}).goal).toBe("Project · Space program");
        expect(templateGoal({...row, type: "WARCHEST", terms: "city={GASOLINE=1,000, MUNITIONS=250}"}).goal).toBe("Warchest/city · Gas 1,000 · Munitions 250");
    });
    it("keeps use counts and the personal grant example separate from configured policy", () => {
        const detail = "Name: `NEXTCITY`\nType: `CITY`\nAllowed: `#cities>=6`\nTotal: `2/10`\nDaily(Granter): `1/3`\nMin City: `6`\nMax City: `20`\nCost: `{MONEY=500}`\nErrors:\n- Already granted";
        const policy = templatePolicy(detail, row);
        expect(policy.groups).toEqual([
            {label:"Grant",fields:[{label:"City range",value:"6–20"}]},
            {label:"Recipients & roles", fields:[{label:"Recipient filter",value:"#cities>=6"}]},
            {label:"Grant limits", fields:[{label:"Total used",value:"2/10"},{label:"Your daily used",value:"1/3"}]},
        ]);
        expect(policy.example).toContain("Cost: `{MONEY=500}`");
    });
    it("rejects missing roles and policy disagreement rather than importing changed defaults", () => {
        const detail = "Name: `NEXTCITY`\nType: `CITY`\nAllowed: `*`\nGranter Other: <@&123>\nGrant Self: <@&456>\nMin City: `6`\nMax City: `20`\n";
        const command = "/grant_template create city name: NEXTCITY allowedrecipients: * mincity: 6 maxcity: 20 econrole: <@&123> selfrole: <@&456>";
        expect(templateEditDraft(command, row, detail)?.values.selfRole).toBe("<@&456>");
        expect(templateEditDraft(command.replace(" selfrole: <@&456>",""), row, detail)).toBeUndefined();
        expect(templateEditDraft(command.replace("maxcity: 20","maxcity: 21"), row, detail)).toBeUndefined();
        expect(templateEditDraft(command.replace("allowedrecipients: *", "allowedrecipients: #cities>10"), row, detail)).toBeUndefined();
    });
    it("does not load a rounded or unverifiable fixed warchest allowance", () => {
        const warchest = {...row, name:"WC", type:"WARCHEST", terms:"city={GASOLINE=100.12}"};
        const detail = "Name: `WC`\nType: `WARCHEST`\nAllowed: `*`\nGranter Other: <@&123>\nGrant Self: <@&456>\nRequested per city: `{GASOLINE=100.123}`\n";
        const command = "/grant_template create warchest name: WC allowedrecipients: * allowancepercity: {GASOLINE=100.12} econrole: <@&123> selfrole: <@&456>";
        expect(templateEditDraft(command, warchest, detail)).toBeUndefined();
        expect(templateEditDraft(command, warchest, detail.split("Requested")[0])).toBeUndefined();
        expect(templateEditDraft(command, warchest, detail.replace("100.123", "100.12"))?.values.allowancePerCity).toBe("{GASOLINE=100.12}");
    });
    it("does not import a known invalid infrastructure count or omitted raw overdraw", () => {
        expect(templateEditDraft("/grant_template create infra name: I allowedrecipients: * level: 2000 requirenoffensives: true",
            { ...row, name:"I", type: "INFRA" })).toBeUndefined();
        expect(templateEditDraft("/grant_template create raws name: R allowedrecipients: * days: 5",
            { ...row, name:"R", type: "RAWS" }, "Overdraw Percentage: `0`")).toBeUndefined();
    });
});

describe("failed direct transfer continuation", () => {
    const frame = (status: string, receiver = 92001) => ({ embed: {
        title: `Failed to transfer to nation:Alder Reach (${status})`,
        description: `**Status:** \`${status}\`\n**To:** [Alder Reach](<https://politicsandwar.com/nation/id=${receiver}>) | [Copper Coast](<https://politicsandwar.com/alliance/id=100>)\n**Amount:** \`{MONEY=1,200.50, GASOLINE=10}\`\n - worth: \`$2,300\`\n**Note:** \`#grant\``,
    } });
    it("carries only the actual failed resource vector for the exact linked nation", () => {
        expect(returnedFailedTransferAmount([frame("INSUFFICIENT_FUNDS")], 92001)).toEqual({ money: 1200.5, gasoline: 10 });
        expect(returnedFailedTransferAmount([frame("GRANT_REQUIREMENT")], 92001)).toEqual({ money: 1200.5, gasoline: 10 });
        expect(returnedFailedTransferAmount([frame("AUTHORIZATION", 92002)], 92001)).toBeUndefined();
        expect(returnedFailedTransferAmount([frame("CONFIRMATION")], 92001)).toBeUndefined();
        expect(returnedFailedTransferAmount([frame("SUCCESS")], 92001)).toBeUndefined();
        expect(returnedFailedTransferAmount([frame("INSUFFICIENT_FUNDS"), frame("INSUFFICIENT_FUNDS")], 92001)).toBeUndefined();
    });
});
