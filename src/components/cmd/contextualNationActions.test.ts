import { describe, expect, it } from "vitest";
import { CM } from "@/utils/Command";
import { memberTransferDraftError, memberTransferReviewBlock } from "./memberTransferContext";
import type { CommandActionResult } from "./useCommandExecution";
import { getNationActionCandidates, nationActionInitialValues, searchNationActions, contextualWriteDraftError, contextualWriteReviewBlock, alliancePositionChoices, subjectActionDraftError, actionCandidateLabel } from "./contextualNationActions";

const nation = { kind: "nation", id: 92102, name: "Low Lantern" } as const;
const selected = { kind: "selected", ids: [92101, 92102] } as const;
const commands = CM.getCommands();
function find(path: string) {
    const command = commands.find(candidate => candidate.getPathString() === path);
    if (!command) throw new Error(`Missing generated command /${path}`);
    return command;
}

describe("nation contextual actions", () => {
    it("discovers compatible actual commands and ranks verified reads without concealing other roles", () => {
        const candidates = getNationActionCandidates("nation");
        expect(candidates[0].command.getPathString()).toBe("who");
        const unit = searchNationActions(candidates, "/unit history")[0];
        expect(unit.bound).toBe(true);
        expect(nationActionInitialValues(unit.command, nation)).toEqual({ nation: "nation:92102" });
        expect(unit.command.getArguments().some(arg => arg.name === "unit" && !arg.arg.optional)).toBe(true);
        const counter = searchNationActions(candidates, "/war counter nation")[0];
        expect(counter.command.getPathString()).toBe("war counter nation");
        expect(counter.bound).toBe(true);
        expect(nationActionInitialValues(counter.command, nation)).toEqual({ target: "nation:92102" });
        const blockade = searchNationActions(candidates, "/war blockade find")[0];
        expect(blockade.bound).toBe(true);
        expect(nationActionInitialValues(blockade.command, nation)).toEqual({ allies: "nation:92102" });
        expect(counter.command.getArguments().some(arg => arg.name === "counterWith")).toBe(true);
        const other = candidates.find(candidate => !candidate.bound && candidate.command.getArguments().some(arg => arg.arg.type === "DBNation"))!;
        expect(other).toBeDefined();
        expect(nationActionInitialValues(other.command, nation)).toEqual({});
        // The same compatible argument type has a different semantic role.
        expect(nationActionInitialValues(find("nation departures"), nation)).toEqual({ nationOrAlliance: "nation:92102" });
    });
    it("binds a single actual transfer receiver, never an account or checked group", () => {
        const transfer = find("transfer resources");
        expect(getNationActionCandidates("nation").find(candidate => candidate.command === transfer)?.bound).toBe(true);
        expect(nationActionInitialValues(transfer, nation)).toEqual({ receiver: "nation:92102" });
        expect(nationActionInitialValues(transfer, selected)).toBeNull();
        expect(getNationActionCandidates("selected").some(candidate => candidate.command === transfer)).toBe(false);
    });
    it("requires explicit funding and note, fences pasted force and implicit deposit debit", () => {
        const draft = { receiver: "nation:92102", transfer: "{money=500}", bank_note: "DEPOSIT" };
        expect(memberTransferDraftError(draft, nation)).toMatch(/account/);
        expect(memberTransferDraftError({ ...draft, offshore_account: "410" }, nation)).toMatch(/nation account/);
        expect(memberTransferDraftError({ ...draft, nation_account: "92102" }, nation)).toBeUndefined();
        expect(memberTransferDraftError({ ...draft, offshore_account: "410", bank_note: "IGNORE" }, nation)).toBeUndefined();
        expect(memberTransferDraftError({ ...draft, nation_account: "92102", force: "true" }, nation)).toBeDefined();
        expect(memberTransferDraftError({ ...draft, receiver: "nation:92101", nation_account: "92102" }, nation)).toBeDefined();
    });
    it("blocks a server warning that would bypass the detailed confirmation", () => {
        const frame = { buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": "transfer resources", force: "true", bypass_checks: "true" }) }] };
        const result: CommandActionResult = { status: "action", raw: frame, messages: [frame] };
        expect(memberTransferReviewBlock(result, {})).toMatch(/Bypass checks/);
        expect(memberTransferReviewBlock(result, { bypass_checks: "true" })).toBeUndefined();
        const normal = { buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": "transfer resources", force: "true" }) }] };
        expect(memberTransferReviewBlock({ ...result, raw: normal, messages: [normal] }, {})).toBeUndefined();
    });
    it("binds only verified collection operations to the explicit checked set", () => {
        const candidates = getNationActionCandidates("selected");
        expect(candidates.map(candidate => candidate.command.getPathString())).toEqual(["who", "deposits add", "bank deposit", "mail send", "audit hasnotboughtspies", "grant city", "grant infra", "grant land", "grant project", "grant research", "grant build", "grant unit", "grant mmr", "grant consumption", "grant warchest"]);
        expect(nationActionInitialValues(find("who"), selected)).toEqual({ nationOrAlliances: "nation:92101,nation:92102" });
        expect(nationActionInitialValues(find("who"), nation)).toEqual({ nationOrAlliances: "nation:92102" });
        const audit = searchNationActions(candidates, "spies")[0];
        expect(searchNationActions(candidates, "spy")[0]).toBe(audit);
        expect(audit.command.getPathString()).toBe("audit hasnotboughtspies");
        expect(nationActionInitialValues(audit.command, selected)).toEqual({ nations: "nation:92101,nation:92102" });
        expect(nationActionInitialValues(audit.command, { kind: "selected", ids: [92102, 92101, 92102] })).toEqual({ nations: "nation:92102,nation:92101" });
        expect(nationActionInitialValues(audit.command, nation)).toEqual({ nations: "nation:92102" });
        expect(nationActionInitialValues(find("audit run"), selected)).toBeNull();
        expect(nationActionInitialValues(find("audit sheet"), selected)).toBeNull();
        expect(nationActionInitialValues(find("unit history"), selected)).toBeNull();
        expect(nationActionInitialValues(find("war counter nation"), selected)).toBeNull();
        expect(nationActionInitialValues(find("who"), { kind: "selected", ids: [] })).toBeNull();
        expect(nationActionInitialValues(find("who"), { kind: "selected", ids: [0, 92102] })).toBeNull();
    });
});

describe("exact contextual writes", () => {
    it("binds complete checked mail sets and only individual rank", () => {
        expect(nationActionInitialValues(find("mail send"), selected)).toEqual({ nations: "nation:92101,nation:92102" });
        expect(nationActionInitialValues(find("mail send"), nation)).toEqual({ nations: "nation:92102" });
        expect(nationActionInitialValues(find("nation set rank"), selected)).toBeNull();
        expect(nationActionInitialValues(find("nation set rank"), nation)).toEqual({ nation: "nation:92102" });
        const values = { nations: "nation:92101,nation:92102", subject: "Update", message: "Welcome!" };
        expect(contextualWriteDraftError("mail send", selected, values)).toBeUndefined();
        expect(contextualWriteDraftError("mail send", selected, { ...values, nations: "nation:92101" })).toBeDefined();
        expect(contextualWriteDraftError("mail send", selected, { ...values, force: "true" })).toBeDefined();
        expect(contextualWriteDraftError("mail send", selected, { ...values, apiKey: "fixture-only" })).toBeDefined();
        expect(contextualWriteDraftError("nation set rank", nation, { nation: "nation:92101" })).toBeDefined();
    });

    it("permits the original confirmation only", () => {
        const path = "mail send";
        const values = { nations: "nation:92101,nation:92102", subject: "Update", message: "Welcome!", sendFromGuildAccount: "true" };
        const review = (args: Record<string, string>, command = path): CommandActionResult => {
            const frame = { buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": command, ...args, force: "true" }) }] };
            return { status: "action", raw: frame, messages: [frame] };
        };
        expect(contextualWriteReviewBlock(path, selected, review(values), values)).toBeUndefined();
        expect(contextualWriteReviewBlock(path, selected, review({ ...values, nations: "nation:92101" }), values)).toBeDefined();
        expect(contextualWriteReviewBlock(path, selected, review({ ...values, message: "changed" }), values)).toBeDefined();
        expect(contextualWriteReviewBlock(path, selected, review({ ...values, sendFromGuildAccount: "false" }), values)).toBeDefined();
        expect(contextualWriteReviewBlock(path, selected, review({ ...values, apiKey: "fixture-only" }), values)).toBeDefined();
        const rank = { nation: "nation:92102", position: "91001:91", doNotUpdateDiscord: "true" };
        expect(contextualWriteReviewBlock("nation set rank", nation, review(rank, "nation set rank"), rank)).toBeUndefined();
        expect(contextualWriteReviewBlock("nation set rank", nation, review({ ...rank, position: "91002:91" }, "nation set rank"), rank)).toBeDefined();
        expect(contextualWriteReviewBlock("nation set rank", nation, review({ ...rank, doNotUpdateDiscord: "false" }, "nation set rank"), rank)).toBeDefined();
    });

    it("qualifies real position IDs and excludes other alliances", () => {
        const single = { size: 2, key_numeric: [91, 92], text: ["Member", "Veteran"] };
        expect(alliancePositionChoices(single, 91001, [91001])).toEqual([
            { value: "91001:91", label: "Member" }, { value: "91001:92", label: "Veteran" },
        ]);
        const multi = { size: 3, key_numeric: [91, 91, 92], text: ["91001:Member", "91002:Member", "Veteran"] };
        expect(alliancePositionChoices(multi, 91002, [91001, 91002])).toEqual([{ value: "91002:91", label: "Member" }]);
        expect(alliancePositionChoices(single, 91002, [91001])).toEqual([]);
        expect(alliancePositionChoices(single, 91001, [91001, 91002])).toEqual([]);
    });
});

describe("checked finance actions", () => {
    const accounts = "nation:92101,nation:92102";
    const adjustment = { accounts, amount: "{MONEY=-100,FOOD=25}", note: "DEPOSIT" };
    const collection = { nations: accounts, amount: "{MONEY=500}", mailResults: "true" };
    const check = (path: string, args: Record<string, string>, expected: Record<string, string>) => {
        const frame = { buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": path, ...args, force: "true" }) }] };
        const result: CommandActionResult = { status: "action", raw: frame, messages: [frame] };
        return contextualWriteReviewBlock(path, selected, result, expected);
    };
    it("finds real commands by intent and locks one or all checked accounts", () => {
        expect(searchNationActions(getNationActionCandidates("selected"), "correct recorded deposits")[0].command.getPathString()).toBe("deposits add");
        expect(searchNationActions(getNationActionCandidates("selected"), "collect resources")[0].command.getPathString()).toBe("bank deposit");
        expect(nationActionInitialValues(find("deposits add"), nation)).toEqual({ accounts: "nation:92102" });
        expect(nationActionInitialValues(find("deposits add"), selected)).toEqual({ accounts });
        expect(nationActionInitialValues(find("bank deposit"), selected)).toEqual({ nations: accounts });
        expect(contextualWriteDraftError("deposits add", selected, adjustment)).toBeUndefined();
        expect(contextualWriteDraftError("deposits add", selected, { ...adjustment, accounts: "nation:92101" })).toBeDefined();
        expect(contextualWriteDraftError("deposits add", selected, { ...adjustment, amount: "{}" })).toBeDefined();
        expect(check("deposits add", adjustment, adjustment)).toBeUndefined();
        expect(check("deposits add", { ...adjustment, amount: "{MONEY=100}" }, adjustment)).toBeDefined();
    });
    it("keeps selection, reserve, amount and delivery choices exact through confirmation", () => {
        expect(contextualWriteDraftError("bank deposit", selected, collection)).toBeUndefined();
        const rejected: Record<string, string>[] = [{ sheetAmounts: "sheet:fixture" }, { force: "true" }, { useApi: "true", nations: "nation:92101" },
            { keepWarchestFactor: "1" }, { amount: "{MONEY=-10}" }, { mailResults: "false", customMessage: "Pay" }];
        for (const extra of rejected) {
            expect(contextualWriteDraftError("bank deposit", selected, { ...collection, ...extra })).toBeDefined();
        }
        const reserve = { nations: accounts, keepTotal: "{FOOD=500}", keepWarchestFactor: "0.5", dm: "true", customMessage: "Please deposit" };
        expect(contextualWriteDraftError("bank deposit", selected, reserve)).toBeUndefined();
        expect(check("bank deposit", collection, collection)).toBeUndefined();
        expect(check("bank deposit", reserve, reserve)).toBeUndefined();
        expect(check("bank deposit", { ...collection, useApi: "true" }, collection)).toBeDefined();
        expect(check("bank deposit", { ...collection, nations: "nation:92101" }, collection)).toBeDefined();
        expect(check("bank deposit", { ...collection, sheetAmounts: "sheet:fixture" }, collection)).toBeDefined();
    });
});

describe("checked one-off grants", () => {
    const receivers = "nation:92101,nation:92102";
    const path = "grant city";
    const draft = { receivers, amount: "20", upTo: "True", offshore_account: "91001" };
    const key = "54cd98c9-5920-4363-8837-3a9ff57aaf52";
    const sheet = "https://docs.google.com/spreadsheets/d/fixture_grant/edit#gid=123";
    const response = (cmd: string, args: Record<string, string>): CommandActionResult => {
        const frame = { embeds: [{ title: "Transfer ~$1,000 to (2 nations)", description: "Total: `{money=1000}`\nNote: `#grant`" }], buttons: [{ label: "Confirm", cmd: JSON.stringify({ "": cmd, ...args }) }] };
        return { status: "action", raw: frame, messages: [frame] };
    };
    it("binds all real set-taking goals, not template sends or cost sheets", () => {
        for (const name of ["build", "city", "consumption", "infra", "land", "mmr", "project", "research", "unit", "warchest"]) {
            const command = find("grant " + name);
            expect(getNationActionCandidates("selected").find(candidate => candidate.command === command)?.bound).toBe(true);
            expect(nationActionInitialValues(command, selected)).toEqual({ receivers });
            expect(nationActionInitialValues(command, { kind: "selected", ids: [92102, 92101, 92102] })).toEqual({ receivers: "nation:92102,nation:92101" });
        }
        expect(nationActionInitialValues(find("grant cost"), selected)).toBeNull();
        expect(nationActionInitialValues(find("grant city"), nation)).toEqual({});
        expect(searchNationActions(getNationActionCandidates("selected"), "fund infrastructure")[0].command.getPathString()).toBe("grant infra");
    });
    it("accepts the actual required goal for each set grant without making force a goal option", () => {
        const goals: Record<string, Record<string, string>> = {
            "grant city": { amount: "20" },
            "grant infra": { infra_level: "1800" },
            "grant land": { to_land: "1800" },
            "grant project": { project: "IRON_WORKS" },
            "grant research": { research: "{GROUND_COST=3}" },
            "grant build": { build: '{"infra_needed":1800,"imp_total":36}', is_new_city: "False" },
            "grant unit": { units: "{SOLDIER=500}", scale_per_city: "False", only_missing_units: "True" },
            "grant mmr": { mmr: "5553" },
            "grant consumption": { soldier_attacks: "0", tank_attacks: "0", airstrikes: "3", naval_attacks: "0" },
            "grant warchest": { ratio: "1" },
        };
        for (const [goal, arguments_] of Object.entries(goals)) {
            expect(contextualWriteDraftError(goal, selected, { receivers, ...arguments_ })).toBeUndefined();
            expect(contextualWriteDraftError(goal, selected, { receivers })).toBeDefined();
        }
    });
    it("fences stale recipients and unsupported options while retaining actual funding choices", () => {
        expect(contextualWriteDraftError(path, selected, draft)).toBeUndefined();
        expect(contextualWriteDraftError(path, selected, { ...draft, receivers: "nation:92101" })).toBeDefined();
        const rejected: Record<string, string>[] = [{ force: "true" }, { sheet: "sheet:other" }, { ping_when_sent: "True" }, { ping_role: "ECON" }, { tax_account: "17", use_receiver_tax_account: "True" }];
        for (const extra of rejected) {
            expect(contextualWriteDraftError(path, selected, { ...draft, ...extra })).toBeDefined();
        }
        expect(contextualWriteDraftError("grant land", selected, { receivers, to_land: "1800", single_new_city: "True" })).toBeDefined();
        expect(contextualWriteDraftError("grant mmr", selected, { receivers, mmr: "5553", multiplier: "3" })).toBeDefined();
        expect(contextualWriteDraftError("grant unit", selected, { receivers, units: "{SOLDIER=500}", scale_per_city: "False", only_missing_units: "True" })).toBeUndefined();
    });
    it("uses the server’s keyed bulk transfer rather than force-rerunning the grant", () => {
        const transfer = { sheet, key, force: "true", bank_note: "#grant", offshore_account: "AA:91001" };
        expect(contextualWriteReviewBlock(path, selected, response("transfer bulk", transfer), draft)).toBeUndefined();
        const rejected: Record<string, string>[] = [{ key: "" }, { sheet: "https://example.test/grants" }, { offshore_account: "AA:91002" }, { bypass_checks: "true" }, { tax_account: "tax_id:17" }, { bank_note: "#ignore" }];
        for (const extra of rejected) {
            expect(contextualWriteReviewBlock(path, selected, response("transfer bulk", { ...transfer, ...extra }), draft)).toBeDefined();
        }
        expect(contextualWriteReviewBlock(path, selected, response(path, { ...draft, force: "true" }), draft)).toBeDefined();
    });
    it("retains the generated one-nation transfer preview and originating goal", () => {
        const one = { kind: "selected", ids: [92101] } as const;
        const singleDraft = { ...draft, receivers: "nation:92101" };
        const transfer = { receiver: "https://politicsandwar.com/nation/id=92101", transfer: "{money=5000}", bank_note: "#grant", offshore_account: "AA:91001", calling_command: JSON.stringify({ "": path, ...singleDraft }) };
        expect(contextualWriteReviewBlock(path, one, response("transfer resources", transfer), singleDraft)).toBeUndefined();
        expect(contextualWriteReviewBlock(path, one, response("transfer resources", { ...transfer, receiver: "nation:92102" }), singleDraft)).toBeDefined();
        expect(contextualWriteReviewBlock(path, one, response("transfer resources", { ...transfer, force: "true" }), singleDraft)).toBeDefined();
        expect(contextualWriteReviewBlock(path, one, response("transfer resources", { ...transfer, calling_command: JSON.stringify({ "": path, ...singleDraft, amount: "25" }) }), singleDraft)).toBeDefined();
    });
});

describe("alliance and known-war contextual reach", () => {
    const alliance = { kind: "alliance", id: 91002, name: "Harbor Council" } as const;
    const alliances = { kind: "alliances", ids: [91002, 91003, 91002], names: ["Harbor Council", "Silver Meridian"] } as const;
    const war = { kind: "war", id: 93002, name: "War #93002" } as const;
    it("binds the source roles and never treats inspected alliances as actors", () => {
        const expected = {
            "who": "nationOrAlliances", "alliance treaty list": "alliances",
            "alliance treaty send": "receivers", "alliance treaty approve": "senders",
            "alliance treaty cancel": "senders", "coalition add": "alliances", "coalition create": "alliances",
            "coalition remove": "alliances", "stats_war warscost": "coalition1",
        };
        for (const [path, arg] of Object.entries(expected)) {
            expect(getNationActionCandidates("alliance").find(c => c.command === find(path))?.bound).toBe(true);
            expect(nationActionInitialValues(find(path), alliance)).toEqual({ [arg]: "AA:91002" });
            expect(nationActionInitialValues(find(path), alliances)).toEqual({ [arg]: "AA:91002,AA:91003" });
        }
        expect(nationActionInitialValues(find("war counter stats"), alliances)).toBeNull();
        expect(nationActionInitialValues(find("war counter stats"), alliance)).toEqual({ alliance: "AA:91002" });
        expect(nationActionInitialValues(find("treaty send"), alliance)).toEqual({});
        const offer = searchNationActions(getNationActionCandidates("alliance"), "offer treaty", "alliance")[0];
        expect(actionCandidateLabel(offer, "alliance")).toBe("Offer treaty");
    });
    it("requires a single registered actor other than the fixed counterparties", () => {
        const path = "alliance treaty send";
        const draft = { receivers: "AA:91002,AA:91003", actingAlliance: "AA:91001", type: "MDP", days: "3" };
        expect(subjectActionDraftError(path, alliances, draft, [91001, 91002])).toBeUndefined();
        for (const extra of [{ actingAlliance: "" }, { actingAlliance: "AA:91002" }, { actingAlliance: "AA:999" }, { receivers: "AA:91002" }, { force: "true" }] as Record<string, string>[])
            expect(subjectActionDraftError(path, alliances, {...draft, ...extra}, [91001, 91002])).toBeDefined();
        expect(subjectActionDraftError("coalition add", alliances, {alliances: "AA:91002,AA:91003", coalitionName: "enemies"}, [91001])).toBeUndefined();
        const tooMany = { kind: "alliances", ids: Array.from({length: 101}, (_, i) => 92000 + i) } as const;
        expect(subjectActionDraftError(path, tooMany, {...draft, receivers: tooMany.ids.map(id => `AA:${id}`).join(",")}, [91001])).toMatch(/at most 100/);
        const maximum = { kind: "alliances", ids: tooMany.ids.slice(0, 100) } as const;
        expect(subjectActionDraftError(path, maximum, {...draft, receivers: maximum.ids.map(id => `AA:${id}`).join(",")}, [91001])).toBeUndefined();
    });
    it("uses only exact war IDs and leaves reversal, opponent and reimbursement choices independent", () => {
        for (const [path, arg] of [["stats_war warcost", "war"], ["war counter url", "war"], ["war card", "warId"]]) {
            expect(getNationActionCandidates("war").find(c => c.command === find(path))?.bound).toBe(true);
            expect(nationActionInitialValues(find(path), war)).toEqual({ [arg]: "93002" });
        }
        expect(nationActionInitialValues(find("war counter nation"), war)).toBeNull();
        expect(subjectActionDraftError("stats_war warcost", war, {war: "93002"}, [])).toBeUndefined();
        expect(subjectActionDraftError("stats_war warcost", war, {war: "93003"}, [])).toBeDefined();
        expect(subjectActionDraftError("stats_war warcost", war, {war: "93002", reimburse: "True"}, [])).toBeDefined();
        expect(nationActionInitialValues(find("war room list"), nation)).toEqual({nation: "nation:92102"});
    });
});
